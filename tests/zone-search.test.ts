import { afterEach, expect, test } from "bun:test";
import {
  openingOptions,
  optionId,
  searchZones,
  timezoneOptions,
} from "../web/src/engine/zone-search";
import { resolveZone } from "../web/src/engine/zones";
import {
  loadPreferences,
  localDateOrder,
  savePreferences,
  withChanges,
} from "../web/src/platform/preferences";

const labels = (query: string) => searchZones(query).map(({ label }) => label);

test("every option can be chosen, saved and read again", () => {
  const ids = timezoneOptions.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) {
    expect([id, optionId(id)]).toEqual([id, id]);
    expect([id, !!resolveZone(id, "")]).toEqual([id, true]);
  }
});

for (const [typed, zone] of [
  // Fixed all year, as in a message.
  ["PST", "-08:00"],
  ["pdt", "-07:00"],
  ["EDT", "-04:00"],
  ["AEST", "+10:00"],
  ["JST", "+09:00"],
  ["SGT", "+08:00"],
  ["Pacific Standard Time", "-08:00"],
  ["China Standard Time", "+08:00"],
  // Following the clocks of a region.
  ["PT", "America/Los_Angeles"],
  ["Pacific Time", "America/Los_Angeles"],
  ["US Eastern Time", "America/New_York"],
  ["California", "America/Los_Angeles"],
  ["Queensland", "Australia/Brisbane"],
  ["Georgia, US", "America/New_York"],
  ["Florida (Central Time)", "America/Chicago"],
  // Saved settings keep their meaning.
  ["Pacific", "America/Los_Angeles"],
  ["EST", "EST"],
  ["CET", "CET"],
] as const)
  test(`a timezone field reads ${typed}`, () => {
    expect(resolveZone(typed, "")).toBe(zone);
  });

test("a name with several meanings is not guessed", () => {
  for (const name of ["CST", "IST", "Florida", "Georgia", "Washington"])
    expect([name, resolveZone(name, "")]).toEqual([name, undefined]);
  expect(labels("CST")).toEqual(["UTC-06:00", "UTC+08:00", "Central Time"]);
  expect(labels("Florida")).toEqual([
    "Florida (Eastern Time)",
    "Florida (Central Time)",
  ]);
  expect(labels("Georgia").slice(0, 2)).toEqual(["Georgia, US", "Tbilisi"]);
});

test("the best match comes first and unrelated ones are left out", () => {
  expect(labels("PST")).toEqual(["PST", "Pacific Time"]);
  expect(labels("EST")).toEqual(["EST", "Eastern Time", "Estonia"]);
  expect(labels("Lon")).toEqual(["London", "Longyearbyen"]);
  expect(labels("Pacific Time")).toEqual(["Pacific Time"]);
  expect(labels("NY")[0]).toBe("New York");
  expect(labels("california")).toEqual(["California"]);
  expect(labels("Canada")).toContain("Toronto");
  expect(labels("Asia/Tokyo")[0]).toBe("Tokyo");
  expect(labels("Asia/Tokyo")).toContain("Osaka");
  // Letters inside a word help only when nothing else does.
  expect(labels("tanbul")).toEqual(["Istanbul"]);
  expect(labels("nowhere at all")).toEqual([]);
});

test("the list opens with UTC, well-known timezones and the one in use", () => {
  const ids = (used?: string) => openingOptions(used).map(({ id }) => id);
  expect(ids()).toEqual(searchZones(" ").map(({ id }) => id));
  expect(ids().slice(0, 2)).toEqual(["UTC", "Pacific"]);
  expect(ids()).toContain("Europe/London");
  expect(ids().length).toBeLessThan(200);
  expect(new Set(ids("Pacific/Chatham")).size).toBe(ids().length + 1);
  expect(ids("Pacific/Chatham")).toContain("Pacific/Chatham");
  expect(ids("Europe/London")).toEqual(ids());
});

const globals = globalThis as unknown as { localStorage?: unknown };
const nativeLanguage = Object.getOwnPropertyDescriptor(navigator, "language");
function browser(language: string, saved?: object) {
  const store = new Map<string, string>();
  const key = "chronoshift.preferences.v1";
  if (saved) store.set(key, JSON.stringify(saved));
  globals.localStorage = {
    getItem: (name: string) => store.get(name) ?? null,
    setItem: (name: string, value: string) => store.set(name, value),
    removeItem: (name: string) => store.delete(name),
  };
  Object.defineProperty(navigator, "language", {
    configurable: true,
    value: language,
  });
  return () => JSON.parse(store.get(key) ?? "null");
}
afterEach(() => {
  delete globals.localStorage;
  if (nativeLanguage)
    Object.defineProperty(navigator, "language", nativeLanguage);
  else delete (navigator as { language?: string }).language;
});

test("the date order starts as the browser's region writes dates", () => {
  for (const [locale, order] of [
    ["en-GB", "dmy"],
    ["en-AU", "dmy"],
    ["de-DE", "dmy"],
    ["en-US", "mdy"],
    ["ja-JP", "mdy"],
  ] as const)
    expect([locale, localDateOrder(locale)]).toEqual([locale, order]);
  browser("en-GB");
  expect(loadPreferences().dateOrder).toBe("dmy");
});

test("a saved date order counts once it was chosen", () => {
  // Saved beside another setting while month first was everyone's default.
  browser("en-GB", { target: "UTC", dateOrder: "mdy" });
  expect(loadPreferences()).toMatchObject({ target: "UTC", dateOrder: "dmy" });
  browser("en-US", { dateOrder: "dmy" });
  expect(loadPreferences().dateOrder).toBe("dmy");
  browser("en-GB");
  savePreferences({ ...loadPreferences(), dateOrder: "mdy" });
  expect(loadPreferences().dateOrder).toBe("mdy");
});

test("saving keeps what another tab has changed meanwhile", () => {
  const stored = browser("en-AU");
  const opened = loadPreferences();
  savePreferences(withChanges(opened, { ...opened, pickFrom: "Tokyo" }));
  savePreferences(withChanges(opened, { ...opened, pickTo: "Paris" }));
  expect(stored()).toMatchObject({ pickFrom: "Tokyo", pickTo: "Paris" });
});

test("Victoria is not guessed, as the city in Canada has another clock", () => {
  expect(resolveZone("Victoria", "")).toBeUndefined();
  expect(resolveZone("Victoria, Australia", "")).toBe("Australia/Melbourne");
  expect(searchZones("Victoria")[0].id).toBe("Victoria, Australia");
});

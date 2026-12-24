import { expect, test } from "bun:test";
import { SHARED, SINGLE } from "../web/src/engine/abbreviations";
import { temporal as Temporal } from "../web/src/engine/temporal";
import { convert } from "../web/src/engine/convert";
import {
  COUNTRIES,
  COUNTRY_ZONES,
  FORMER_ZONES,
  PLACES,
  STATES,
} from "../web/src/engine/gazetteer";
import { zoneIdentity } from "../web/src/engine/zone-aliases";
import {
  normalizeName,
  placeNames,
  resolveZone,
  validZone,
  zoneIds,
  zoneName,
} from "../web/src/engine/zones";

const read = (text: string) => {
  const { results, warnings } = convert(text, {
    now: "2026-04-06T12:00:00Z",
    sourceZone: "Pacific/Chatham",
    targetZone: "UTC",
    dateOrder: "mdy",
  });
  return { zones: results.map((result) => result.sourceZone), warnings };
};

test("every place the app can offer or show is read with its date", () => {
  const wrong = placeNames.filter(({ name, zone }) => {
    const text = `6am in ${name} on 2 Jan 2027`;
    const { results } = convert(text, {
      now: "2026-04-06T12:00:00Z",
      sourceZone: "Pacific/Chatham",
      targetZone: "UTC",
      dateOrder: "mdy",
    });
    const local =
      results.length === 1 &&
      Temporal.Instant.from(results[0].instant!)
        .toZonedDateTimeISO(zone)
        .toPlainDateTime()
        .toString();
    return (
      local !== "2027-01-02T06:00:00" ||
      zoneIdentity(resolveZone(name, "")!) !== zoneIdentity(zone)
    );
  });
  expect(wrong).toEqual([]);
});

test("every timezone is read by the name it is shown with", () => {
  // San Juan is read as Puerto Rico's, the one shown for AST.
  const names = zoneIds
    .filter(
      (zone) =>
        /^(?:Africa|America|Asia|Australia|Europe)\//.test(zone) &&
        !zone.endsWith("/San_Juan"),
    )
    .map((zone) => [zoneName(zone), zone]);
  const wrong = names.filter(
    ([name, zone]) =>
      !read(`6am in ${name} on 2 Jan 2027`).zones.includes(zone),
  );
  expect(wrong).toEqual([]);
});

test("places beside an abbreviation are in the gazetteer", () => {
  const known = new Set(placeNames.map(({ name }) => normalizeName(name)));
  const zoneCities = new Set(
    zoneIds.map((zone) => normalizeName(zoneName(zone))),
  );
  const places = [
    ...Object.values(SINGLE),
    ...Object.values(SHARED).flatMap((meanings) => Object.values(meanings)),
  ].flatMap((meaning) => meaning.places ?? []);
  expect(
    places.filter(
      (name) =>
        !known.has(normalizeName(name)) && !zoneCities.has(normalizeName(name)),
    ),
  ).toEqual([]);
});

test("no place is listed twice, and every listed timezone exists", () => {
  const keys = PLACES.flatMap(([, ...names]) => names.map(normalizeName));
  expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
  const zones = [
    ...PLACES.map(([zone]) => zone),
    ...Object.values(COUNTRY_ZONES).flat(),
    ...STATES.flatMap(([, , ...own]) => own),
    ...Object.values(FORMER_ZONES),
  ];
  expect(zones.filter((zone) => !validZone(zone))).toEqual([]);
});

test("every country with one clock is read", () => {
  const wrong = Object.entries(COUNTRIES).filter(([name, zone]) => {
    const written = name.replace(/(?<![a-z.])[a-z]/g, (c) => c.toUpperCase());
    return read(`6am in ${written} on 2 Jan 2027`).zones[0] !== zone;
  });
  expect(wrong).toEqual([]);
});

test("a browser's former timezone names show the present place", () => {
  expect(zoneName("Asia/Saigon")).toBe("Ho Chi Minh City");
  expect(zoneName("Asia/Calcutta")).toBe("Kolkata");
  expect(zoneName("Europe/Kiev")).toBe("Kyiv");
  expect(zoneIds.filter((zone) => zone in FORMER_ZONES)).toEqual([]);
});

test("the timezone field reads what a message can say", () => {
  for (const [text, zone] of [
    ["Vietnam", "Asia/Ho_Chi_Minh"],
    ["uk", "Europe/London"],
    ["Denver, CO", "America/Denver"],
    ["Portland, ME", "America/New_York"],
    ["Berlin, DE", "Europe/Berlin"],
    ["Paris, TX", "America/Chicago"],
    ["denver, co", "America/Denver"],
    ["Washington, D.C.", "America/New_York"],
    ["Eilat, IL", undefined],
    ["Georgia", undefined],
    ["London, Germany", undefined],
  ] as const)
    expect([text, resolveZone(text, "")]).toEqual([text, zone]);
});

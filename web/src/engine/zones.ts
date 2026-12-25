import {
  NAMED_OFFSETS,
  REGIONAL,
  SHARED,
  SINGLE,
  US_REGIONS,
} from "./abbreviations";
import {
  AUSTRALIAN_STATES,
  COUNTRIES,
  COUNTRY_CODES,
  COUNTRY_ZONES,
  EVERYDAY_NAMES,
  FORMER_ZONES,
  NAMESAKES,
  PLACES,
  STATES,
} from "./gazetteer";
import { temporal as Temporal } from "./temporal";

/** "Pacific|Eastern|…", without a group. */
export const usRegions = Object.keys(US_REGIONS)
  .map((region) => region[0].toUpperCase() + region.slice(1))
  .join("|");

const signed = (minutes: number) => `UTC${offsetZone(minutes)}`;
/** Abbreviations with one meaning, in minutes ahead of UTC. */
export const FIXED: Record<string, number> = Object.fromEntries(
  Object.entries(SINGLE).map(([name, { offset }]) => [name, offset]),
);
/** Abbreviations with several, each with its label. */
export const AMBIGUOUS: Record<string, [number, string][]> = Object.fromEntries(
  Object.entries(SHARED).map(([name, meanings]) => [
    name,
    Object.entries(meanings).map(([label, { offset }]) => [offset, label]),
  ]),
);
const SEASONAL: Record<string, [region: string, other: string]> = {
  EST: ["America/New_York", "EDT"],
  EDT: ["America/New_York", "EST"],
  CST: ["America/Chicago", "CDT"],
  CDT: ["America/Chicago", "CST"],
  MST: ["America/Denver", "MDT"],
  MDT: ["America/Denver", "MST"],
  PST: ["America/Los_Angeles", "PDT"],
  PDT: ["America/Los_Angeles", "PST"],
};
/** "3pm EST" in July is read as written, though New York is on EDT then. */
export function seasonNote(
  choice: { zone: string; label: string },
  instant: string,
): string | undefined {
  const abbreviation = choice.label.split(" ")[0];
  const [region, other] = SEASONAL[abbreviation] ?? [];
  if (!region || /^CST .*China/.test(choice.label)) return;
  const difference =
    offsetMinutes(region, instant) - offsetMinutes(choice.zone, instant);
  return Math.abs(difference) === 60
    ? `${zoneName(region)} is on ${other} on this date, an hour ${difference > 0 ? "ahead of" : "behind"} ${abbreviation}`
    : undefined;
}
/**
 * Full names of fixed zones, as the token that means the same. A name settles
 * what a shared abbreviation cannot, so India Standard Time is not "IST".
 */
export const ZONE_NAMES: Record<string, string> = Object.fromEntries([
  ...Object.entries(SINGLE).flatMap(([token, { names = [] }]) =>
    names.map((name) => [name, token]),
  ),
  ...Object.values(SHARED)
    .flatMap((meanings) => Object.values(meanings))
    .flatMap(({ offset, names = [] }) =>
      names.map((name) => [name, signed(offset)]),
    ),
  ...Object.entries(NAMED_OFFSETS),
]);
/**
 * Windows, Outlook and Teams print "(UTC-05:00) Eastern Time (US & Canada)"
 * with the winter offset all year. These are its labels for regions that move
 * their clocks, where the name must decide; elsewhere the offset is right.
 */
export const WINDOWS_LABELS: Record<string, string> = {
  "-10:00 Aleutian Islands": "America/Adak",
  "-09:00 Alaska": "America/Anchorage",
  "-08:00 Baja California": "America/Tijuana",
  "-08:00 Pacific Time": "PT",
  "-07:00 Mountain Time": "MT",
  "-06:00 Central Time": "CT",
  "-05:00 Eastern Time": "ET",
  "-05:00 Haiti": "America/Port-au-Prince",
  "-05:00 Havana": "America/Havana",
  "-05:00 Indiana (East)": "America/Indiana/Indianapolis",
  "-04:00 Atlantic Time (Canada)": "America/Halifax",
  "-04:00 Santiago": "America/Santiago",
  "-03:30 Newfoundland": "America/St_Johns",
  "-03:00 Saint Pierre and Miquelon": "America/Miquelon",
  "-02:00 Greenland": "America/Nuuk",
  "-01:00 Azores": "Atlantic/Azores",
  "+00:00 Dublin, Edinburgh, Lisbon, London": "Europe/London",
  "+01:00 Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna": "Europe/Berlin",
  "+01:00 Belgrade, Bratislava, Budapest, Ljubljana, Prague": "Europe/Budapest",
  "+01:00 Brussels, Copenhagen, Madrid, Paris": "Europe/Paris",
  "+01:00 Sarajevo, Skopje, Warsaw, Zagreb": "Europe/Warsaw",
  "+02:00 Athens, Bucharest": "Europe/Athens",
  "+02:00 Beirut": "Asia/Beirut",
  "+02:00 Chisinau": "Europe/Chisinau",
  "+02:00 Gaza, Hebron": "Asia/Gaza",
  "+02:00 Helsinki, Kiev, Riga, Sofia, Tallinn, Vilnius": "Europe/Helsinki",
  "+02:00 Cairo": "Africa/Cairo",
  "+02:00 Helsinki, Kyiv, Riga, Sofia, Tallinn, Vilnius": "Europe/Helsinki",
  "+02:00 Jerusalem": "Asia/Jerusalem",
  "+09:30 Adelaide": "Australia/Adelaide",
  "+10:00 Canberra, Melbourne, Sydney": "Australia/Sydney",
  "+10:00 Hobart": "Australia/Hobart",
  "+12:00 Auckland, Wellington": "Pacific/Auckland",
};
/** The form in which names are compared: "São Paulo", "St. John’s", "D.C.". */
export const normalizeName = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\p{Diacritic}.’']/gu, "")
    .replaceAll("ł", "l")
    .replaceAll("_", " ")
    .toLowerCase()
    .trim();
const lastPart = (zone: string) => zone.split("/").at(-1)!.replaceAll("_", " ");
/** Every timezone that the picker offers, each under its present name. */
export const zoneIds = [
  ...new Set([
    "UTC",
    ...Intl.supportedValuesOf("timeZone").map((zone) =>
      validZone(FORMER_ZONES[zone] ?? "-") ? FORMER_ZONES[zone] : zone,
    ),
    ...PLACES.map(([zone]) => zone),
  ]),
].sort();
const shownNames = new Map(PLACES.map(([zone, shown]) => [zone, shown]));
const cities = new Map<string, Set<string>>();
for (const zone of zoneIds) {
  if (!zone.includes("/")) continue;
  const name = normalizeName(lastPart(zone));
  cities.set(name, new Set([...(cities.get(name) || []), zone]));
}
/** Places that the picker offers beside the timezones themselves. */
export const placeNames: { name: string; zone: string }[] = [
  ...PLACES.flatMap(([zone, ...names]) =>
    names.map((name) => ({ name, zone })),
  ),
  ...Object.entries(US_REGIONS).map(([region, token]) => ({
    name: region[0].toUpperCase() + region.slice(1),
    zone: REGIONAL[token],
  })),
];
/** Countries with one clock, as the picker shows them. */
export const countryNames = Object.entries(COUNTRIES).map(([name, zone]) => ({
  name: /^(?:uk|uae)$/.test(name)
    ? name.toUpperCase()
    : name.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase()),
  zone,
}));
for (const { name, zone } of placeNames)
  cities.set(normalizeName(name), new Set([zone]));

const titled = (name: string) =>
  name.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
/** "Pacific Time", for the zone behind it. */
const REGION_TIMES = new Map(
  Object.entries({ ...US_REGIONS, atlantic: "AT" }).map(([region, token]) => [
    REGIONAL[token],
    `${titled(region)} Time`,
  ]),
);
/** Names of clocks that change with the season, by abbreviation. */
export const REGIONAL_NAMES: Record<string, string> = Object.fromEntries(
  Object.entries(REGIONAL).map(([token, zone]) => [
    token,
    token === "AET"
      ? "Australian Eastern Time"
      : token === "NZT"
        ? "New Zealand Time"
        : REGION_TIMES.get(zone)!,
  ]),
);
/**
 * States and provinces for a timezone field. One with two clocks is listed once
 * for each. In a message they are read only after a city.
 */
export const stateNames: {
  name: string;
  state: string;
  code: string;
  zone: string;
}[] = [...STATES, ...AUSTRALIAN_STATES]
  // A place already goes by this name: the city of New York is in the state.
  .filter(([name]) => !cities.has(normalizeName(name)))
  .flatMap(([state, code, ...zones]) => {
    const shown =
      {
        Washington: "Washington State",
        Georgia: "Georgia, US",
        // The city in Canada is on another clock.
        Victoria: "Victoria, Australia",
      }[state] ?? state;
    return zones.map((zone) => ({
      name:
        zones.length === 1
          ? shown
          : `${shown} (${REGION_TIMES.get(zone) ?? zoneName(zone)})`,
      state,
      code,
      zone,
    }));
  });
/** Abbreviations that are IANA names too, read as those in a timezone field:
 * settings saved as "CET" rely on its clocks changing. */
const IANA_ABBREVIATION = /^(?:UTC|GMT|ZULU|EST|MST|HST|CET|EET|WET)$/;
const abbreviationZone = (token: string) =>
  IANA_ABBREVIATION.test(token) ? token : offsetZone(FIXED[token]);
/** Names that only a timezone field reads, as messages use them more loosely. */
const fieldNames = new Map<string, string>([
  ...Object.entries(REGIONAL).flatMap(([token, zone]): [string, string][] => [
    [token.toLowerCase(), zone],
    [REGIONAL_NAMES[token].toLowerCase(), zone],
    [`us ${REGIONAL_NAMES[token].toLowerCase()}`, zone],
  ]),
  ...Object.entries(ZONE_NAMES).map(([name, token]): [string, string] => [
    name,
    // The rest are offsets, "UTC+08:00".
    Object.hasOwn(FIXED, token) ? abbreviationZone(token) : token.slice(3),
  ]),
  ...stateNames.map(({ name, zone }): [string, string] => [
    normalizeName(name),
    zone,
  ]),
]);

export function validZone(zone: string): boolean {
  try {
    Temporal.Instant.from("2026-01-01T00:00:00Z").toZonedDateTimeISO(zone);
    return true;
  } catch {
    return false;
  }
}
export function offsetZone(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const value = Math.abs(minutes);
  return `${sign}${Math.floor(value / 60)
    .toString()
    .padStart(2, "0")}:${(value % 60).toString().padStart(2, "0")}`;
}
export function zoneName(zone: string): string {
  if (zone === "UTC") return "UTC";
  if (/^[+-]/.test(zone)) return `UTC${zone}`;
  return shownNames.get(FORMER_ZONES[zone] ?? zone) ?? lastPart(zone);
}
export function offsetMinutes(zone: string, now: string): number {
  return (
    Temporal.Instant.from(now).toZonedDateTimeISO(zone).offsetNanoseconds / 60e9
  );
}
const offsetCache = new Map<string, [number, number]>();
/** A zone's offsets in January and July; a fixed zone repeats one. */
function offsetsOf(zone: string): [number, number] {
  let offsets = offsetCache.get(zone);
  if (!offsets) {
    offsets = [
      offsetMinutes(zone, "2026-01-15T00:00:00Z"),
      offsetMinutes(zone, "2026-07-15T00:00:00Z"),
    ];
    offsetCache.set(zone, offsets);
  }
  return offsets;
}
export const isFixed = (zone: string) => zone === "UTC" || /^[+-]/.test(zone);
/** Two regions must always agree; a fixed offset may be one season of either. */
export function agree(a: string, b: string): boolean {
  const [left, right] = [offsetsOf(a), offsetsOf(b)];
  return isFixed(a) || isFixed(b)
    ? left.some((minutes) => right.includes(minutes))
    : left[0] === right[0] && left[1] === right[1];
}

export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        next[j - 1] + 1,
        row[j] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length];
}
/**
 * Zones of an exactly named city, without the spelling correction below. An
 * everyday word or name counts only where the text places it, as "in" does.
 */
export const cityZones = (name: string, placed = false): string[] =>
  !placed && EVERYDAY_NAMES.test(name.trim())
    ? []
    : [...(cities.get(normalizeName(name)) ?? [])];
/** What a state, country or its code can mean, states of the US first. */
const regionMeanings = new Map<string, { key: string; zones: string[] }[]>();
const addRegion = (written: string, key: string, zones: string[]) =>
  regionMeanings.set(written, [
    ...(regionMeanings.get(written) ?? []),
    { key, zones },
  ]);
for (const [name, code, ...zones] of [...STATES, ...AUSTRALIAN_STATES]) {
  addRegion(name.toLowerCase(), code.toLowerCase(), zones);
  addRegion(code, code.toLowerCase(), zones);
}
for (const [name, zones] of Object.entries(COUNTRY_ZONES))
  addRegion(name, name, zones);
for (const [code, name] of Object.entries(COUNTRY_CODES))
  addRegion(code, name, COUNTRY_ZONES[name]);
export const regionNames = [...regionMeanings.keys()];

/**
 * The zone of "Denver, CO", "Cambridge, UK" or "Portland, ME". A city that is
 * known stays where it is unless the region holds a listed namesake. A region
 * that disagrees with it otherwise gives nothing, as does one with two clocks.
 */
export function placeInRegion(
  city: string,
  region: string,
): string | undefined {
  const meanings =
    regionMeanings.get(region) ??
    (/^\p{Lu}/u.test(region) || region === region.toLowerCase()
      ? regionMeanings.get(region.toLowerCase())
      : undefined);
  if (!meanings) return;
  const name = normalizeName(city);
  const namesake = meanings.find(({ key }) =>
    Object.hasOwn(NAMESAKES, `${name}, ${key}`),
  );
  if (namesake) return NAMESAKES[`${name}, ${namesake.key}`];
  const own = cityZones(city, true);
  const zones = meanings.flatMap((meaning) => meaning.zones);
  if (own.length)
    return (
      own.find((zone) => zones.includes(zone)) ??
      own.find((zone) => zones.some((other) => agree(zone, other)))
    );
  // "Eilat, IL" and "Batumi, Georgia" may each be in two countries.
  return meanings.length === 1 && zones.length === 1 ? zones[0] : undefined;
}
/** The US state that a known city is written with but does not lie in. */
export function contradictingState(
  city: string,
  region: string,
): string | undefined {
  const meanings =
    regionMeanings.get(region) ?? regionMeanings.get(region.toLowerCase());
  const state = STATES.find(
    ([, code]) => code.toLowerCase() === meanings?.[0].key,
  );
  // "in London, New York" and "in London, NY" may be lists, and "in Chicago,
  // CT" names its timezone.
  if (meanings?.length !== 1 || !state || /^(?:NY|WA)$/.test(state[1])) return;
  const own = cityZones(city, true);
  if (
    !own.length ||
    (REGIONAL[region] && own.some((zone) => agree(zone, REGIONAL[region])))
  )
    return;
  return placeInRegion(city, region) ? undefined : state[0];
}
export function resolveCity(query: string): {
  zones: string[];
  corrected?: string;
} {
  const q = normalizeName(query);
  const exact = cities.get(q);
  if (exact) return { zones: [...exact] };
  // Short names and prefix guesses are too easy to misinterpret.
  if (q.length < 5) return { zones: [] };
  const scored = [...cities.keys()]
    .map((name) => ({ name, distance: editDistance(q, name) }))
    .filter((x) => x.distance <= 1);
  if (scored.length !== 1) return { zones: [] };
  return { zones: [...cities.get(scored[0].name)!], corrected: scored[0].name };
}
/** One zone for text in a timezone field, or the fallback when it is empty. */
export function resolveZone(
  value: string,
  fallback: string,
): string | undefined {
  if (!value.trim()) return fallback;
  // Read first: as a timezone ID, "GMT+8" has the opposite sign.
  if (/^\s*(?:UTC|GMT)\s*[+\-−]/i.test(value)) {
    const offset = value.replace("−", "-").trim();
    // More text could name another timezone, so it must be the offset alone.
    return /^(?:UTC|GMT)\s*[+-]\d{1,2}(?::?\d{2})?$/i.test(offset)
      ? explicitZones(offset)?.[0]?.zone
      : undefined;
  }
  // Read before zone IDs, as some browsers have a "PST" that moves its clocks.
  const abbreviation = value.trim().toUpperCase();
  if (Object.hasOwn(FIXED, abbreviation)) return abbreviationZone(abbreviation);
  if (validZone(value.trim())) return value.trim();
  const named = fieldNames.get(normalizeName(value));
  if (named) return named;
  const country = COUNTRIES[value.trim().toLowerCase()];
  if (country) return country;
  const [, city, region] = value.match(/^\s*([^,]+),\s*([^,]+?)\s*$/) ?? [];
  if (city) {
    // "denver, co" and "Washington, D.C."
    const code = region.replaceAll(".", "").toUpperCase();
    return placeInRegion(city, code.length <= 3 ? code : region);
  }
  const { zones } = resolveCity(value);
  return zones.length === 1 ? zones[0] : undefined;
}

export interface ZoneChoice {
  zone: string;
  label: string;
  interpretation?: string;
  assumption?: string;
}
export const IANA_TOKEN = /\b(?:[A-Z][A-Za-z0-9_+-]*\/)+[A-Za-z0-9_+-]+\b/;
export const OFFSET_TOKEN =
  /\b(?:UTC|GMT)\s*[+\-−][A-Za-z0-9+\-−:]*(?:\.\d+)?[A-Za-z0-9+\-−:]*/gi;
export function explicitZones(text: string): ZoneChoice[] | undefined {
  const iana = text.match(IANA_TOKEN);
  if (iana && validZone(iana[0]))
    return [{ zone: iana[0], label: zoneName(iana[0]) }];
  const token = text.match(OFFSET_TOKEN)?.[0];
  const numeric = token?.match(
    /^(?:UTC|GMT)\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i,
  );
  if (token && !numeric) return [];
  if (numeric) {
    const minute = +(numeric[3] || 0),
      value = +numeric[2] * 60 + minute;
    if (minute < 60 && value <= 840) {
      const zone = offsetZone((numeric[1] === "-" ? -1 : 1) * value);
      return [{ zone, label: zoneName(zone) }];
    }
    return [];
  }
  for (const match of text.matchAll(/\b[A-Za-z]{2,5}\b/g)) {
    const abbr = match[0].toUpperCase();
    if (AMBIGUOUS[abbr])
      return AMBIGUOUS[abbr].map(([offset, interpretation]) => ({
        zone: offsetZone(offset),
        label: `${abbr} · ${interpretation}`,
        interpretation,
      }));
    if (FIXED[abbr] !== undefined)
      return [{ zone: offsetZone(FIXED[abbr]), label: abbr }];
    if (match[0] === abbr && REGIONAL[abbr])
      return [{ zone: REGIONAL[abbr], label: zoneName(REGIONAL[abbr]) }];
  }
  const region = text.match(
    new RegExp(`\\b(?:US\\s+)?(${usRegions})(?:\\s+Time)?\\b`, "i"),
  );
  if (region) {
    const zone = REGIONAL[US_REGIONS[region[1].toLowerCase()]];
    return [{ zone, label: zoneName(zone) }];
  }
  return undefined;
}

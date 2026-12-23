import { temporal as Temporal } from "./temporal";

export const FIXED: Record<string, number> = {
  UTC: 0,
  GMT: 0,
  ZULU: 0,
  EST: -300,
  EDT: -240,
  CDT: -300,
  MST: -420,
  MDT: -360,
  PST: -480,
  PDT: -420,
  AKST: -540,
  AKDT: -480,
  HST: -600,
  NST: -210,
  NDT: -150,
  WET: 0,
  WEST: 60,
  CET: 60,
  CEST: 120,
  EET: 120,
  EEST: 180,
  MSK: 180,
  JST: 540,
  KST: 540,
  HKT: 480,
  SGT: 480,
  PHT: 480,
  ICT: 420,
  WIB: 420,
  PKT: 300,
  NPT: 345,
  AEST: 600,
  AEDT: 660,
  ACST: 570,
  ACDT: 630,
  AWST: 480,
  NZST: 720,
  NZDT: 780,
  WAT: 60,
  CAT: 120,
  EAT: 180,
  SAST: 120,
  BRT: -180,
  ART: -180,
  TRT: 180,
  // Chrono's built-in offsets for these predate changes in the IANA rules.
  VET: -240,
  PYT: -180,
  ALMT: 300,
  YEKT: 300,
  OMST: 360,
  NOVT: 420,
  KRAT: 420,
  IRKT: 480,
  YAKT: 540,
  VLAT: 600,
  MAGT: 660,
};
export const AMBIGUOUS: Record<string, [number, string][]> = {
  CST: [
    [-360, "US Central Standard"],
    [480, "China Standard"],
  ],
  IST: [
    [330, "India Standard"],
    [60, "Irish Standard"],
  ],
  BST: [
    [60, "British Summer"],
    [360, "Bangladesh Standard"],
  ],
  AST: [
    [-240, "Atlantic Standard"],
    [180, "Arabia Standard"],
  ],
};
export const REGIONAL: Record<string, string> = {
  PT: "America/Los_Angeles",
  ET: "America/New_York",
  CT: "America/Chicago",
  MT: "America/Denver",
  AT: "America/Halifax",
  AET: "Australia/Sydney",
  NZT: "Pacific/Auckland",
};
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
export const ZONE_NAMES: Record<string, string> = {
  "coordinated universal time": "UTC",
  "greenwich mean time": "GMT",
  "eastern standard time": "EST",
  "eastern daylight time": "EDT",
  "central standard time": "UTC-06:00",
  "central daylight time": "CDT",
  "mountain standard time": "MST",
  "mountain daylight time": "MDT",
  "pacific standard time": "PST",
  "pacific daylight time": "PDT",
  "alaska standard time": "AKST",
  "alaska daylight time": "AKDT",
  "hawaii standard time": "HST",
  "hawaii-aleutian standard time": "HST",
  "atlantic standard time": "UTC-04:00",
  "atlantic daylight time": "UTC-03:00",
  "newfoundland standard time": "NST",
  "newfoundland daylight time": "NDT",
  "western european time": "WET",
  "western european summer time": "WEST",
  "central european time": "CET",
  "central european standard time": "CET",
  "central european summer time": "CEST",
  "eastern european time": "EET",
  "eastern european standard time": "EET",
  "eastern european summer time": "EEST",
  "british summer time": "UTC+01:00",
  "irish standard time": "UTC+01:00",
  "moscow standard time": "MSK",
  "arabia standard time": "UTC+03:00",
  "arabian standard time": "UTC+03:00",
  "gulf standard time": "UTC+04:00",
  "pakistan standard time": "PKT",
  "india standard time": "UTC+05:30",
  "indian standard time": "UTC+05:30",
  "nepal time": "NPT",
  "bangladesh standard time": "UTC+06:00",
  "indochina time": "ICT",
  "western indonesia time": "WIB",
  "china standard time": "UTC+08:00",
  "hong kong time": "HKT",
  "singapore time": "SGT",
  "singapore standard time": "SGT",
  "philippine time": "PHT",
  "philippine standard time": "PHT",
  "japan standard time": "JST",
  "korea standard time": "KST",
  "korean standard time": "KST",
  "australian western standard time": "AWST",
  "australian central standard time": "ACST",
  "australian central daylight time": "ACDT",
  "australian eastern standard time": "AEST",
  "australian eastern daylight time": "AEDT",
  "new zealand standard time": "NZST",
  "new zealand daylight time": "NZDT",
  "west africa time": "WAT",
  "west africa standard time": "WAT",
  "central africa time": "CAT",
  "east africa time": "EAT",
  "south africa standard time": "SAST",
  "south african standard time": "SAST",
  "brasilia time": "BRT",
  "brasília time": "BRT",
  "argentina time": "ART",
};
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
/** Countries that keep one clock, so naming the country names the zone. */
export const COUNTRIES: Record<string, string> = {
  uk: "Europe/London",
  "u.k.": "Europe/London",
  "united kingdom": "Europe/London",
  britain: "Europe/London",
  england: "Europe/London",
  scotland: "Europe/London",
  wales: "Europe/London",
  ireland: "Europe/Dublin",
  france: "Europe/Paris",
  germany: "Europe/Berlin",
  italy: "Europe/Rome",
  netherlands: "Europe/Amsterdam",
  belgium: "Europe/Brussels",
  switzerland: "Europe/Zurich",
  austria: "Europe/Vienna",
  poland: "Europe/Warsaw",
  sweden: "Europe/Stockholm",
  norway: "Europe/Oslo",
  denmark: "Europe/Copenhagen",
  finland: "Europe/Helsinki",
  greece: "Europe/Athens",
  turkey: "Europe/Istanbul",
  israel: "Asia/Jerusalem",
  egypt: "Africa/Cairo",
  nigeria: "Africa/Lagos",
  kenya: "Africa/Nairobi",
  "south africa": "Africa/Johannesburg",
  uae: "Asia/Dubai",
  "saudi arabia": "Asia/Riyadh",
  india: "Asia/Kolkata",
  pakistan: "Asia/Karachi",
  bangladesh: "Asia/Dhaka",
  thailand: "Asia/Bangkok",
  vietnam: "Asia/Ho_Chi_Minh",
  malaysia: "Asia/Kuala_Lumpur",
  philippines: "Asia/Manila",
  china: "Asia/Shanghai",
  taiwan: "Asia/Taipei",
  japan: "Asia/Tokyo",
  korea: "Asia/Seoul",
  "south korea": "Asia/Seoul",
};
const aliases: Record<string, string> = {
  nyc: "America/New_York",
  "new york": "America/New_York",
  dc: "America/New_York",
  la: "America/Los_Angeles",
  sf: "America/Los_Angeles",
  "san francisco": "America/Los_Angeles",
  "san diego": "America/Los_Angeles",
  seattle: "America/Los_Angeles",
  portland: "America/Los_Angeles",
  "las vegas": "America/Los_Angeles",
  boston: "America/New_York",
  miami: "America/New_York",
  atlanta: "America/New_York",
  philadelphia: "America/New_York",
  dallas: "America/Chicago",
  houston: "America/Chicago",
  austin: "America/Chicago",
  minneapolis: "America/Chicago",
  "salt lake city": "America/Denver",
  mumbai: "Asia/Kolkata",
  delhi: "Asia/Kolkata",
  bangalore: "Asia/Kolkata",
  beijing: "Asia/Shanghai",
  osaka: "Asia/Tokyo",
  "cape town": "Africa/Johannesburg",
  rio: "America/Sao_Paulo",
  melbourne: "Australia/Melbourne",
  brisbane: "Australia/Brisbane",
  "abu dhabi": "Asia/Dubai",
  barcelona: "Europe/Madrid",
  milan: "Europe/Rome",
  munich: "Europe/Berlin",
  "washington dc": "America/New_York",
  ottawa: "America/Toronto",
  montreal: "America/Toronto",
  "rio de janeiro": "America/Sao_Paulo",
  brasilia: "America/Sao_Paulo",
  edinburgh: "Europe/London",
  geneva: "Europe/Zurich",
  bern: "Europe/Zurich",
  frankfurt: "Europe/Berlin",
  kiev: "Europe/Kyiv",
  "tel aviv": "Asia/Jerusalem",
  chennai: "Asia/Kolkata",
  bengaluru: "Asia/Kolkata",
  pune: "Asia/Kolkata",
  shenzhen: "Asia/Shanghai",
  hanoi: "Asia/Ho_Chi_Minh",
  canberra: "Australia/Sydney",
  wellington: "Pacific/Auckland",
  hawaii: "Pacific/Honolulu",
  pacific: "America/Los_Angeles",
  eastern: "America/New_York",
  central: "America/Chicago",
  mountain: "America/Denver",
};
export const cityAliases = Object.keys(aliases);
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
export const zoneIds = [
  ...new Set([
    "UTC",
    ...Intl.supportedValuesOf("timeZone"),
    ...Object.values(aliases),
  ]),
].sort();
const cities = new Map<string, Set<string>>();
for (const zone of zoneIds) {
  if (!zone.includes("/")) continue;
  const name = norm(zone.split("/").at(-1)!.replaceAll("_", " "));
  cities.set(name, new Set([...(cities.get(name) || []), zone]));
}
for (const [city, zone] of Object.entries(aliases))
  cities.set(city, new Set([zone]));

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
  return zone.split("/").at(-1)!.replaceAll("_", " ");
}
export function offsetMinutes(zone: string, now: string): number {
  return (
    Temporal.Instant.from(now).toZonedDateTimeISO(zone).offsetNanoseconds / 60e9
  );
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
/** Zones of an exactly named city, without the spelling correction below. */
export const cityZones = (name: string): string[] => [
  ...(cities.get(norm(name)) ?? []),
];
export function resolveCity(query: string): {
  zones: string[];
  corrected?: string;
} {
  const q = norm(query);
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
  if (validZone(value.trim())) return value.trim();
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
    /\b(?:US\s+)?(Pacific|Eastern|Central|Mountain)(?:\s+Time)?\b/i,
  );
  if (region) {
    const zone = aliases[region[1].toLowerCase()];
    return [{ zone, label: zoneName(zone) }];
  }
  return undefined;
}

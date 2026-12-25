import {
  AMBIGUOUS,
  FIXED,
  REGIONAL_NAMES,
  ZONE_NAMES,
  countryNames,
  isFixed,
  normalizeName,
  offsetZone,
  placeNames,
  stateNames,
  zoneIds,
  zoneName,
} from "./zones";
import { REGIONAL } from "./abbreviations";
import {
  AUSTRALIAN_STATES,
  COUNTRY_ZONES,
  FORMER_ZONES,
  PLACES,
  STATES,
} from "./gazetteer";

export interface ZoneOption {
  /** What the field holds once this is chosen. */
  id: string;
  label: string;
  description?: string;
}
interface Entry extends ZoneOption {
  /** Other names that find it, none of which is a place on the same clock. */
  names?: string[];
  /** A zone that only the browser lists, after places people know. */
  obscure?: boolean;
}

const titled = (name: string) =>
  name.replace(/(^|[ -])\p{L}/gu, (letter) => letter.toUpperCase());

/** "UTC-08:00". A timezone field reads three as IANA names, whose clocks move. */
function clockOf(token: string): string {
  const clock = `UTC${offsetZone(FIXED[token])}`;
  return /^(?:CET|EET|WET)$/.test(token)
    ? `${clock}, UTC${offsetZone(FIXED[token] + 60)} in summer`
    : clock;
}

const abbreviationNames = new Map<string, string>();
for (const [name, token] of Object.entries(ZONE_NAMES))
  if (!abbreviationNames.has(token)) abbreviationNames.set(token, titled(name));

/** "PST", "PDT" and "US Pacific" find Pacific Time too. */
const REGION_ALIASES: Record<string, string[]> = {
  PT: ["PST", "PDT"],
  ET: ["EST", "EDT"],
  CT: ["CST", "CDT"],
  MT: ["MST", "MDT"],
  AT: ["AST", "ADT"],
  AET: ["AEST", "AEDT"],
  NZT: ["NZST", "NZDT"],
};

function build(): Entry[] {
  const entries: Entry[] = [
    { id: "UTC", label: "UTC", names: ["Coordinated Universal Time"] },
  ];
  // Abbreviations denote fixed offsets; a regional city in their place would
  // silently change their meaning in summer. The region follows as a choice.
  for (const token of Object.keys(FIXED)) {
    if (/^(?:UTC|ZULU)$/.test(token)) continue;
    const name = abbreviationNames.get(token);
    entries.push({
      id: token,
      label: token,
      description: [name, clockOf(token)].filter(Boolean).join(" · "),
      names: Object.entries(ZONE_NAMES)
        .filter(([, meant]) => meant === token)
        .map(([written]) => written),
    });
  }
  const offsets = new Map<string, Entry>();
  for (const [abbreviation, meanings] of Object.entries(AMBIGUOUS))
    for (const [minutes, meaning] of meanings) {
      const id = offsetZone(minutes);
      const said = `${abbreviation}: ${meaning}`;
      const names = [abbreviation, `${meaning} Time`];
      const existing = offsets.get(id);
      if (existing) {
        existing.description += ` · ${said}`;
        existing.names!.push(...names);
      } else
        offsets.set(id, { id, label: `UTC${id}`, description: said, names });
    }
  entries.push(...offsets.values());
  // "Pacific" is what earlier versions saved.
  const regions = new Set(["Pacific", "Eastern", "Central", "Mountain"]);
  for (const [token, zone] of Object.entries(REGIONAL)) {
    const label = REGIONAL_NAMES[token];
    const short = label.replace(/ Time$/, "");
    entries.push({
      id: regions.has(short) ? short : token,
      label,
      description: zone,
      names: [token, `US ${label}`, ...REGION_ALIASES[token]],
    });
  }
  const countriesOf = (zone: string) =>
    Object.entries(COUNTRY_ZONES)
      // A country with one clock has an option of its own, below.
      .filter(
        ([name, zones]) =>
          zones.includes(zone) && (zones.length > 1 || !oneClock.has(name)),
      )
      .map(([name]) => name);
  const oneClock = new Set(countryNames.map(({ name }) => name.toLowerCase()));
  const known = new Set(PLACES.map(([zone]) => zone));
  entries.push(
    ...zoneIds
      .filter((zone) => zone.includes("/"))
      .map((zone) => ({
        id: zone,
        label: zoneName(zone),
        description: zone,
        names: [zone, zone.split("/").at(-1)!, ...countriesOf(zone)],
        obscure: !known.has(zone),
      })),
  );
  const listed = new Set(entries.map(({ id }) => id));
  for (const { name, zone } of [...placeNames, ...countryNames]) {
    // The timezone itself is already listed under its own name.
    if (
      listed.has(name) ||
      normalizeName(name) === normalizeName(zoneName(zone))
    )
      continue;
    listed.add(name);
    entries.push({ id: name, label: name, description: zone });
  }
  for (const { name, state, code, zone } of stateNames)
    if (!listed.has(name))
      entries.push({
        id: name,
        label: name,
        description: zone,
        names: [state, code],
      });
  // "NY" and "HI", whose states go by the name of a place above.
  for (const [state, code] of [...STATES, ...AUSTRALIAN_STATES]) {
    const place = entries.find(({ label }) => label === state);
    if (place && !place.names?.includes(code))
      place.names = [...(place.names ?? []), code];
  }
  return entries;
}

const entries = build();
export const timezoneOptions: readonly ZoneOption[] = entries;

const regionTimes = new Set(Object.values(REGIONAL_NAMES));
/** What a list opens with before anything is typed: UTC, then well-known
 * timezones. All of them together are too many to look through, and slow to
 * open. */
const commonOptions: readonly Entry[] = [
  entries[0],
  ...entries.filter(({ label }) => regionTimes.has(label)),
  ...entries
    .filter(({ id, obscure }) => id.includes("/") && !obscure)
    .sort((a, b) => a.label.localeCompare(b.label, "en")),
];
/** The opening list, with the timezone in use wherever that comes from. */
export function openingOptions(id: string | undefined): readonly ZoneOption[] {
  const used = entries.find((entry) => entry.id === id);
  return !used || commonOptions.includes(used)
    ? commonOptions
    : [commonOptions[0], used, ...commonOptions.slice(1)];
}

const ids = new Set(entries.map(({ id }) => id));
const idByName = new Map(entries.map(({ id }) => [normalizeName(id), id]));
/** The option of a value saved under an earlier spelling or timezone name. */
export const optionId = (value: string): string | undefined =>
  [
    value,
    FORMER_ZONES[value],
    value === value.toLowerCase()
      ? idByName.get(normalizeName(value))
      : undefined,
  ].find((id) => id !== undefined && ids.has(id));

/** Names of states carry their clock in brackets, which is no name for them. */
const searched = entries.map((option) => {
  const label = normalizeName(option.label.replace(/ \(.*\)$/, ""));
  return {
    option,
    label,
    names: (option.names ?? []).map(normalizeName),
    path: normalizeName(
      `${option.id} ${option.label} ${option.description ?? ""}`,
    ),
  };
});
const startsWord = (text: string, query: string) =>
  [" ", "/", "-"].some((gap) => text.includes(gap + query));

/**
 * Options for typed text: an exact name first, then names that start with it,
 * then those with a word that does. Text inside a word counts only when nothing
 * better matches, so "EST" does not offer Bucharest.
 */
export function searchZones(query: string): readonly ZoneOption[] {
  const typed = normalizeName(query);
  if (!typed) return commonOptions;
  // "America/New_York" also finds every place on its clock.
  const path = typed.includes("/");
  const ranked: Entry[][] = [[], [], [], [], [], []];
  const inside: Entry[] = [];
  for (const { option, label, names, path: whole } of searched) {
    const rank =
      label === typed || normalizeName(option.id) === typed
        ? 0
        : names.includes(typed)
          ? 1
          : label.startsWith(typed)
            ? 2
            : startsWord(label, typed)
              ? 3
              : names.some((name) => name.startsWith(typed))
                ? 4
                : names.some((name) => startsWord(name, typed))
                  ? 5
                  : -1;
    if (rank >= 0) ranked[rank].push(option);
    else if (
      path
        ? whole.includes(typed)
        : [label, ...names].some((name) => name.includes(typed))
    )
      inside.push(option);
  }
  const found = ranked.flatMap((options) => [
    ...options.filter(({ obscure }) => !obscure),
    ...options.filter(({ obscure }) => obscure),
  ]);
  return path || !found.length ? [...found, ...inside] : found;
}

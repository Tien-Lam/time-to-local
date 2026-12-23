import {
  AMBIGUOUS,
  COUNTRIES,
  WINDOWS_LABELS,
  ZONE_NAMES,
  cityZones,
  explicitZones,
  offsetMinutes,
  validZone,
} from "./zones";
import { CHARACTERS, CLOCKS, LABELS, OFFSETS } from "./wording-clocks";
import { DATES, NEXT_DAY } from "./wording-dates";
import { DEADLINES, PAIRS } from "./wording-pairs";
import { zoneNotes } from "./wording-notes";
import type { ZoneNote } from "./wording-notes";
import { repeatingDays } from "./wording-repeats";
import type { Repeat } from "./wording-repeats";
import {
  Rewriter,
  abbreviations,
  alternatives,
  calendarWord,
  clockEnd,
  clockOrDateEnd,
  countries,
  gap,
  isAbbreviation,
  names,
  offset,
  rule,
} from "./wording-patterns";
import type { Rule, Wording } from "./wording-patterns";

/**
 * Real messages spell a timezone in many ways that mean the same as a token the
 * converter already reads: "(UTC+8)", "Central European Time", "UK time". Each
 * rule below replaces one such spelling with that token before parsing. Every
 * character remembers the written span it came from, so results still quote the
 * message as written. Text that matches no rule is parsed exactly as before.
 *
 * Rules run on pasted text of up to 10,000 characters, so whitespace in them is
 * always bounded: V8 takes seconds over a long run of spaces otherwise.
 */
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
const isFixed = (zone: string) => zone === "UTC" || /^[+-]/.test(zone);
/** Two regions must always agree; a fixed offset may be one season of either. */
function agree(a: string, b: string): boolean {
  const [left, right] = [offsetsOf(a), offsetsOf(b)];
  return isFixed(a) || isFixed(b)
    ? left.some((minutes) => right.includes(minutes))
    : left[0] === right[0] && left[1] === right[1];
}

interface Phrase {
  token: string;
  zones: string[];
}
// Places in the timezone database that are ordinary words or names in English.
const WORDS =
  /^(?:casey|center|christmas|davis|easter|knox|midway|reunion|troll|wake)$/i;
function phraseZone(written: string): Phrase | undefined {
  const known = (token: string): Phrase | undefined => {
    const zones = explicitZones(token)?.map((choice) => choice.zone);
    return zones?.length ? { token, zones } : undefined;
  };
  const phrase = written
    .trim()
    .replace(/^(?:in|local|local time)\s/i, "")
    .replace(/^U\.?S\.?\s(?=Pacific|Eastern|Central|Mountain)/i, "")
    .trim();
  const numeric = phrase.match(/^(?:UTC|GMT)?\s?([+-])(\d{1,2}):?([0-5]\d)?$/i);
  // A bare "(+1)" is as likely a next-day mark or a guest as an offset.
  if (numeric && (/^[UG]/i.test(phrase) || /\d\d:?\d\d$/.test(phrase)))
    return known(
      `UTC${numeric[1]}${numeric[2].padStart(2, "0")}:${numeric[3] ?? "00"}`,
    );
  if (isAbbreviation.test(phrase)) return known(phrase);
  const region = phrase.match(
    /^(Pacific|Eastern|Central|Mountain)(?:\sTime)?$/i,
  );
  if (region) return known(`${region[1][0].toUpperCase()}T`);
  if (/^(?:[A-Z][\w+-]*\/)+[\w+-]+$/.test(phrase) && validZone(phrase))
    return known(phrase);
  const place = phrase.replace(/\s(?:local\s)?time$/i, "");
  const country = COUNTRIES[place.toLowerCase()];
  if (country) return known(country);
  if (!/^\p{Lu}/u.test(place) || (place === phrase && WORDS.test(place)))
    return;
  const zones = cityZones(place);
  return zones.length === 1 ? known(zones[0]) : undefined;
}
/** One zone for everything a bracket says, or nothing if any part is unclear. */
function bracketZone(written: string): Phrase | undefined {
  const whole = phraseZone(written);
  if (whole) return whole;
  // Try each part whole before its slashes: "CET / UTC+1", "Europe/Paris, CET".
  const parts = written
    .split(/[,|=–—]|\s-\s/)
    .filter((part) => part.trim())
    .flatMap((part) => {
      const phrase = phraseZone(part);
      return phrase ? [phrase] : part.split("/").map(phraseZone);
    });
  if (!parts.length || parts.some((part) => !part)) return;
  const phrases = parts as Phrase[];
  // Each part must allow the others. A shared abbreviation keeps only the
  // meanings that the rest of the bracket allows: "(CST, UTC+8)" is China's.
  const allowed = phrases.map((phrase) => ({
    ...phrase,
    zones: phrase.zones.filter((zone) =>
      phrases.every((other) => other.zones.some((own) => agree(zone, own))),
    ),
  }));
  if (allowed.some((phrase) => !phrase.zones.length)) return;
  const fixed = allowed.find(
    (phrase) => /^[A-Z]+$/.test(phrase.token) && isFixed(phrase.zones[0]),
  );
  if (fixed)
    return fixed.zones.length === 1 && AMBIGUOUS[fixed.token]
      ? phraseZone(`UTC${fixed.zones[0]}`)
      : fixed;
  // A written offset is more exact than the place beside it.
  return allowed.find((phrase) => isFixed(phrase.zones[0])) ?? allowed[0];
}

const windowsLabels = new Map(
  Object.entries(WINDOWS_LABELS).map(([label, token]) => [
    label.toLowerCase(),
    token,
  ]),
);
const ZONES: Rule[] = [
  // Word processors and PDFs replace the ASCII sign inside an offset. An en or
  // em dash may also join a range ("3pm UTC–5pm"), so it needs a lone hour.
  [/(?<keep>\b(?:UTC|GMT)[ \t]?)[\u2010\u2011](?=\d)/gi, () => "-"],
  [/(?<keep>\b(?:UTC|GMT)[ \t]?)[\uFF0B\uFE62](?=\d)/gi, () => "+"],
  [
    /(?<keep>\d[ \t]?(?:[ap]\.?m\.?[ \t]?)?(?:UTC|GMT))[–—](?=(?:0?\d|1[0-2])(?:$|[\n,;|)]|\.(?!\d)))/gim,
    () => "-",
  ],
  [/(?<keep>\b(?:UTC|GMT)) plus (?=\d)/gi, () => "+"],
  [
    rule(
      `\\((?:UTC|GMT)([+-]\\d\\d:\\d\\d)\\)[ \\t]{1,3}(${alternatives(
        Object.keys(WINDOWS_LABELS).map((label) => label.slice(7)),
      )})(?!\\w)(?:[ \\t]?\\(US (?:&|and) Canada\\))?`,
    ),
    (match) => windowsLabels.get(`${match[1]} ${match[2]}`.toLowerCase()),
  ],
  // The country note of "Eastern Time (US & Canada)" separates it from a clock.
  [
    /(?<keep>\b(?:Pacific|Eastern|Central|Mountain) Time|\b[PECM]T)[ \t]?(?:\(US (?:&|and) Canada\)|[-–—,][ \t]?US (?:&|and) Canada\b)/gi,
    () => " ",
  ],
  [/\bU\.S\.[ \t](?=(?:Pacific|Eastern|Central|Mountain)\b)/gi, () => "US "],
  // "PST (Philippine Standard Time)": the writer spells the abbreviation out.
  [
    rule(`\\b([A-Z]{2,5})[ \\t]?\\((${names})\\)`),
    ([, abbreviation, name]) =>
      name
        .split(/[\s-]+/)
        .map((word) => word[0])
        .join("")
        .toUpperCase() === abbreviation
        ? ZONE_NAMES[name.toLowerCase()]
        : undefined,
  ],
  [
    rule(
      `(?:\\bUS[ \\t])?\\b(${names})\\b(?:[ \\t]?\\((${abbreviations})\\))?`,
    ),
    (match) => {
      const token = ZONE_NAMES[match[1].toLowerCase()];
      // "India Standard Time (IST)" repeats itself.
      return !match[2] || bracketZone(`${token}, ${match[2].toUpperCase()}`)
        ? token
        : `${token} (${match[2]})`;
    },
  ],
  [
    rule(
      `\\b(${countries})[ \\t](?:local[ \\t])?time\\b(?![ \\t](?:frame|limit|off|out|slot|trial)s?\\b)`,
    ),
    (match) =>
      /^(?:\p{Lu}|uae|uk)/u.test(match[1]) &&
      // New England and New South Wales are other places.
      !/\b(?:New|North|South|East|West|Northern|Southern)[ \t]$/.test(
        match.input!.slice(Math.max(0, match.index! - 10), match.index),
      )
        ? COUNTRIES[match[1].toLowerCase()]
        : undefined,
  ],
  [
    rule(
      `(?<keep>${clockEnd}${gap}),?[ \\t]?\\bin[ \\t](?:the[ \\t])?(?<country>${countries})\\b(?=(?<next>[ \\t]\\w+)?)`,
    ),
    ({ groups }) => {
      const { country, next = "" } = groups!;
      // "Turkey Creek" and "China Grove" are towns.
      return /^\p{Lu}/u.test(country) &&
        (!/^\s\p{Lu}/u.test(next) || rule(`^\\s${calendarWord}`).test(next))
        ? ` ${COUNTRIES[country.toLowerCase()]}`
        : undefined;
    },
  ],
  // "AoE" is also a game term, so it counts only beside a clock.
  (() => {
    const earth = "(?:AoE|anywhere[ \\t-]on[ \\t-](?:the[ \\t])?earth)\\b";
    return [
      rule(
        `(?<keep>${clockEnd}${gap},?[ \\t]?)\\(?${earth}(?:[ \\t]?[–—,=-]?[ \\t]?\\(?(?:${earth}|UTC[ \\t]?-[ \\t]?12(?::?00)?)\\)?){0,3}\\)?`,
      ),
      (match) =>
        ` UTC-12:00${match[0].split(")").length > match[0].split("(").length ? ")" : ""}`,
    ];
  })(),
  // "4:00 AM (UTC+8)", "2:30 p.m. (Eastern)", "18:00 local time (CST)".
  [
    rule(
      `(?<keep>${clockOrDateEnd})(?<local>${gap},?[ \\t]?(?:(?:your[ \\t])?(?:local(?:[ \\t]time)?|server[ \\t]time)[ \\t]?)?)(?:\\((?<round>[^()\\n]{1,60})\\)|\\[(?<square>[^\\[\\]\\n]{1,60})\\])`,
    ),
    ({ groups }) => {
      const { local, round, square } = groups!;
      // The parser already reads a plain "(CET)" straight after the clock.
      if (!local.trim() && isAbbreviation.test(round ?? "")) return;
      const zone = bracketZone(round ?? square);
      return zone && ` ${zone.token}`;
    },
  ],
  // "3pm server time UTC", "3pm local time, Paris", "Paris: 3pm local time".
  [
    rule(
      `(?<keep>${clockEnd}${gap},?[ \\t]?)(?:local|server)[ \\t]time,?[ \\t]{1,3}(?=(?<zone>${offset}|(?:${abbreviations})\\b|\\p{L}[\\p{L}.'-]*(?:[ \\t]\\p{Lu}[\\p{L}.'-]*){0,2}(?=[ \\t]{0,3}(?:$|[\\n.;!?)]|on[ \\t]))))`,
      "giu",
    ),
    ({ groups }) => {
      const { zone } = groups!;
      if (!/^\p{Lu}/u.test(zone) || !phraseZone(zone)) return;
      return isAbbreviation.test(zone) || /\d/.test(zone) ? "" : "in ";
    },
  ],
  [
    rule(
      `(?<keep>(?:^|[\\n,;|])[ \\t]{0,3}(?<city>\\p{Lu}[\\p{L}.' -]{1,30}):[ \\t]{0,3}\\d[^\\n]{0,20}?(?<=${clockEnd}))[ \\t]{0,3}local[ \\t]time\\b`,
      "gu",
    ),
    ({ groups }) => (phraseZone(groups!.city) ? "" : undefined),
  ],
  // "3pm CST (UTC+8)": the bracket says which meaning of CST it is.
  [
    rule(
      `\\b(?<zone>${Object.keys(AMBIGUOUS).join("|")})[ \\t]?\\((?<note>[^()\\n]{2,60})\\)`,
      "g",
    ),
    ({ groups }) => bracketZone(`${groups!.zone}, ${groups!.note}`)?.token,
  ],
  // "12:00 AM (Midnight) PHT": the note repeats the clock and hides its zone.
  [
    /(?<keep>\b12(?::00)?[ \t]?(?<half>[ap])\.?m\.?)[ \t]?\((?<word>midnight|noon)\)/gi,
    ({ groups }) =>
      (groups!.half.toLowerCase() === "a") ===
      (groups!.word.toLowerCase() === "midnight")
        ? ""
        : undefined,
  ],
  // "3pm, UTC+8" and "6:00 pm | EDT |".
  [
    rule(
      `(?<keep>${clockEnd})${gap},[ \\t]?(?=${offset}(?![\\d:])(?![ \\t]{1,3}(?:at[ \\t])?(?:\\d|noon\\b|midnight\\b|${calendarWord})))`,
    ),
    () => " ",
  ],
  [
    rule(
      `(?<keep>${clockEnd})${gap}\\|${gap}(?=(?:${abbreviations}|${offset})${gap}(?:\\([^()\\n]{1,60}\\)${gap})?(?:$|[\\n|]))`,
      "gim",
    ),
    () => " ",
  ],
  // "(UTC+8) 15:00" and "UTC+8: 15:00". A bracket after a clock was read above.
  [
    rule(
      `\\((${offset})\\)(?=[ \\t]{1,3}(?:at[ \\t])?(?:\\d|${calendarWord}))`,
    ),
    (match) => match[1],
  ],
  [rule(`(?<keep>\\b${offset}):(?=[ \\t])`), () => ""],
  // "14:02 UTC - Investigating": a spaced hyphen after UTC is punctuation. It
  // stays refused where it could be a spaced offset ("3pm UTC - 8").
  [
    rule(
      `(?<keep>\\b(?:UTC|GMT)[ \\t]{1,3})-(?=[ \\t]{1,3}(?!${calendarWord})(?:[a-z]|\\d{1,2}(?::\\d\\d)?[ \\t]?(?:[ap]\\.?m\\b|(?:${abbreviations})\\b)))`,
    ),
    () => "–",
  ],
];

export function reword(text: string): Wording & {
  notes: ZoneNote[];
  repeats: Repeat[];
} {
  const message = new Rewriter(text);
  for (const [pattern, change] of [
    ...CHARACTERS,
    ...CLOCKS,
    ...PAIRS,
    ...OFFSETS,
    ...ZONES,
    ...LABELS,
    ...DATES,
    ...DEADLINES,
  ])
    message.replace(pattern, change);
  message.mark(NEXT_DAY);
  const notes = zoneNotes(message, phraseZone);
  const repeats = repeatingDays(message);
  return {
    text: message.text,
    nextDays: message.nextDays,
    notes,
    repeats,
    written: (start, end) => message.written(start, end),
  };
}

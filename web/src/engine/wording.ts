import {
  AMBIGUOUS,
  WINDOWS_LABELS,
  ZONE_NAMES,
  agree,
  cityZones,
  explicitZones,
  isFixed,
  usRegions,
  validZone,
} from "./zones";
import { US_REGIONS } from "./abbreviations";
import { COUNTRIES, EVERYDAY_NAMES } from "./gazetteer";
import { CHARACTERS, CLOCKS, LABELS, OFFSETS } from "./wording-clocks";
import { DATES, NEXT_DAY } from "./wording-dates";
import { PLACE_NAMES } from "./wording-places";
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
interface Phrase {
  token: string;
  zones: string[];
}
const US_BEFORE_REGION = rule(`^U\\.?S\\.?\\s(?=${usRegions})`, "i");
const US_REGION = rule(`^(${usRegions})(?:\\sTime)?$`, "i");
function phraseZone(written: string): Phrase | undefined {
  const known = (token: string): Phrase | undefined => {
    const zones = explicitZones(token)?.map((choice) => choice.zone);
    return zones?.length ? { token, zones } : undefined;
  };
  const phrase = written
    .trim()
    .replace(/^(?:in|local|local time)\s/i, "")
    .replace(US_BEFORE_REGION, "")
    .trim();
  const numeric = phrase.match(/^(?:UTC|GMT)?\s?([+-])(\d{1,2}):?([0-5]\d)?$/i);
  // A bare "(+1)" is as likely a next-day mark or a guest as an offset.
  if (numeric && (/^[UG]/i.test(phrase) || /\d\d:?\d\d$/.test(phrase)))
    return known(
      `UTC${numeric[1]}${numeric[2].padStart(2, "0")}:${numeric[3] ?? "00"}`,
    );
  if (isAbbreviation.test(phrase)) return known(phrase);
  const region = phrase.match(US_REGION);
  if (region) return known(US_REGIONS[region[1].toLowerCase()]);
  if (/^(?:[A-Z][\w+-]*\/)+[\w+-]+$/.test(phrase) && validZone(phrase))
    return known(phrase);
  const place = phrase.replace(/\s(?:local\s)?time$/i, "");
  const country = COUNTRIES[place.toLowerCase()];
  if (country) return known(country);
  if (
    !/^\p{Lu}/u.test(place) ||
    (place === phrase && EVERYDAY_NAMES.test(place))
  )
    return;
  const zones = cityZones(place, true);
  return zones.length === 1 ? known(zones[0]) : undefined;
}
/** Whether the words that give a time already name a timezone at their end. */
export function endsWithZone(text: string): boolean {
  const words = text.replace(/[)\]]$/, "").split(/[ \t([]+/);
  return [1, 2, 3, 4].some((count) => {
    const last = words.slice(-count).join(" ");
    return count <= words.length && !/^\d/.test(last) && !!phraseZone(last);
  });
}
/** The length of a timezone or place named straight after a time, if it is this
 * one: " Tokyo", ", London time", " (Paris)". */
export function zoneAfter(text: string, zone: string): number {
  const words = text.match(
    /^,?[ \t]?(\(?)((?:[\p{L}][\p{L}.'/+-]*[ \t]?){1,4})/u,
  );
  if (!words) return 0;
  const start = words[0].length - words[2].length;
  let phrase = words[2].trimEnd();
  while (phrase) {
    const bare = phrase.replace(/\.$/, "");
    // Its zone is known already, so "4pm tokyo" needs no capital.
    if (
      (phraseZone(bare)?.zones ?? cityZones(bare)).some((own) => own === zone)
    ) {
      const end = start + bare.length;
      if (!words[1]) return end;
      return text[end] === ")" ? end + 1 : 0;
    }
    phrase = phrase.replace(/(?:^|[ \t])[^ \t]+$/, "");
  }
  return 0;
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
  // Word processors, PDFs and web pages replace the ASCII sign inside an offset,
  // such as with the minus sign of "UTC−5". An en or
  // em dash may also join a range ("3pm UTC–5pm"), so it needs a lone hour.
  [/(?<keep>\b(?:UTC|GMT)[ \t]?)[\u2010\u2011\u2212](?=\d)/gi, () => "-"],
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
    rule(
      `(?<keep>\\b(?:${usRegions}) Time|\\b[PECM]T)[ \\t]?(?:\\(US (?:&|and) Canada\\)|[-–—,][ \\t]?US (?:&|and) Canada\\b)`,
    ),
    () => " ",
  ],
  [rule(`\\bU\\.S\\.[ \\t](?=(?:${usRegions})\\b)`), () => "US "],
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
      `(?<keep>${clockEnd}${gap},?[ \\t]?)(?:local|server)[ \\t]time,?[ \\t]{1,3}(?=(?<zone>${offset}|(?:${abbreviations})\\b|\\p{L}[\\p{L}.'-]*(?:[ \\t]\\p{Lu}[\\p{L}.'-]*){0,3}(?=[ \\t]{0,3}(?:$|[\\n.;!?)]|on[ \\t]))))`,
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
    ...PLACE_NAMES,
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

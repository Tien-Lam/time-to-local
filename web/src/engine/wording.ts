import {
  AMBIGUOUS,
  COUNTRIES,
  FIXED,
  REGIONAL,
  ZONE_NAMES,
  explicitZones,
  offsetMinutes,
  offsetZone,
  resolveCity,
  validZone,
} from "./zones";

/**
 * Real messages spell a timezone in many ways that mean the same as a token the
 * converter already reads: "(UTC+8)", "Central European Time", "UK time". Each
 * rule below replaces one such spelling with that token before parsing. Every
 * character remembers the written span it came from, so results still quote the
 * message as written. Text that matches no rule is parsed exactly as before.
 */
export interface Wording {
  text: string;
  /** The written span behind a span of the reworded text. */
  written(start: number, end: number): { index: number; text: string };
}

class Rewriter {
  private spans: [number, number][];
  constructor(
    readonly source: string,
    public text = source,
  ) {
    this.spans = Array.from({ length: source.length }, (_, i) => [i, i + 1]);
  }
  replace(
    pattern: RegExp,
    reword: (match: RegExpMatchArray) => string | undefined,
  ): void {
    let text = "",
      from = 0;
    const spans: [number, number][] = [];
    for (const match of this.text.matchAll(pattern)) {
      const replacement = reword(match);
      if (replacement === undefined || !match[0]) continue;
      const end = match.index! + match[0].length;
      const written: [number, number] = [
        this.spans[match.index!][0],
        this.spans[end - 1][1],
      ];
      text += this.text.slice(from, match.index) + replacement;
      for (let i = from; i < match.index!; i++) spans.push(this.spans[i]);
      for (let i = 0; i < replacement.length; i++) spans.push(written);
      from = end;
    }
    if (!from) return;
    for (let i = from; i < this.text.length; i++) spans.push(this.spans[i]);
    this.text = text + this.text.slice(from);
    this.spans = spans;
  }
  written(start: number, end: number) {
    const index = this.spans[start]?.[0] ?? this.source.length;
    return {
      index,
      text: this.source.slice(index, this.spans[end - 1]?.[1] ?? index),
    };
  }
}

const escape = (words: string) => words.replace(/[.]/g, "\\.");
// Longest first, so "Central European Summer Time" wins over a shorter name.
const alternatives = (words: string[]) =>
  words
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join("|");
const countries = alternatives(Object.keys(COUNTRIES));
const abbreviations = alternatives(
  Object.keys({ ...FIXED, ...AMBIGUOUS, ...REGIONAL }),
);
const calendarWord =
  "(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\b";
// The end of a written clock, for lookbehind.
const clockEnd =
  "(?:\\d[ \\t]?[ap]\\.?m\\.?|\\d[:.]\\d\\d|\\b\\d{4}[ \\t]+hours|\\bnoon|\\bmidnight)";
// Also the end of a date that itself follows a clock: "12pm - April 22, 2026".
const clockOrDateEnd = `(?:${clockEnd}|${clockEnd}[^\\n;()\\[\\]]{1,40}\\b\\d{4})`;
// A new clock or date straight after a zone makes that zone its prefix.
const temporalNext = `[ \\t]*(?:at[ \\t]+)?(?:\\d|noon\\b|midnight\\b|${calendarWord})`;
const offset = "(?:UTC|GMT)?[ \\t]?[+-](?:0?\\d|1[0-4])(?::?[0-5]\\d)?|UTC|GMT";

const january = "2026-01-15T00:00:00Z",
  july = "2026-07-15T00:00:00Z";
const offsetsOf = (zone: string) =>
  [january, july].map((now) => offsetMinutes(zone, now));
const standardOffset = (zone: string) => Math.min(...offsetsOf(zone));
const agree = (a: string, b: string) =>
  offsetsOf(a).some((minutes) => offsetsOf(b).includes(minutes));

interface Phrase {
  token: string;
  zones: string[];
}
function phraseZone(written: string): Phrase | undefined {
  const phrase = written
    .trim()
    .replace(/^(?:in|local|local time)\s+/i, "")
    .replace(/^U\.?S\.?\s+(?=Pacific|Eastern|Central|Mountain)/i, "");
  const known = (token: string): Phrase | undefined => {
    const zones = explicitZones(token)?.map((choice) => choice.zone);
    return zones?.length ? { token, zones } : undefined;
  };
  const numeric = phrase.match(/^(?:UTC|GMT)?\s?([+-])(\d{1,2}):?([0-5]\d)?$/i);
  // A bare "(+1)" is as likely a next-day mark or a guest as an offset.
  if (numeric && (/^[UG]/i.test(phrase) || /\d\d:?\d\d$/.test(phrase)))
    return known(
      `UTC${numeric[1]}${numeric[2].padStart(2, "0")}:${numeric[3] ?? "00"}`,
    );
  if (new RegExp(`^(?:${abbreviations})$`).test(phrase)) return known(phrase);
  const region = phrase.match(
    /^(Pacific|Eastern|Central|Mountain)(?:\s+Time)?$/i,
  );
  if (region) return known(`${region[1][0].toUpperCase()}T`);
  if (/^(?:[A-Z][\w+-]*\/)+[\w+-]+$/.test(phrase) && validZone(phrase))
    return known(phrase);
  const place = phrase.replace(/\s+(?:local\s+)?time$/i, "");
  const country = COUNTRIES[place.toLowerCase()];
  if (country) return known(country);
  if (!/^\p{Lu}/u.test(place)) return;
  const city = resolveCity(place);
  // Antarctic stations share their names with people ("Casey", "Davis").
  if (city.corrected || city.zones.length !== 1) return;
  return city.zones[0].startsWith("Antarctica/")
    ? undefined
    : known(city.zones[0]);
}
/** One zone for everything a bracket says, or nothing if any part is unclear. */
function bracketZone(written: string): Phrase | undefined {
  const whole = phraseZone(written);
  if (whole) return whole;
  const parts = written
    .replace(/\s*(?:[-–—,]\s*)?\(?U\.?S\.?A?\.?(?: (?:&|and) Canada)\)?/gi, "")
    .split(/\s*[,/|=–—]\s*|\s+-\s+/)
    .filter((part) => part.trim())
    .map(phraseZone);
  const [first] = parts;
  if (
    !first ||
    !parts.every((part) =>
      part?.zones.some((zone) => first.zones.some((own) => agree(zone, own))),
    )
  )
    return;
  // "(London, UTC+1)" states a summer offset; "(London, GMT)" is only a label.
  return (
    parts.find(
      (part) =>
        /^UTC[+-]/.test(part!.token) &&
        !/^[+-]/.test(first.zones[0]) &&
        offsetsOf(part!.zones[0])[0] !== standardOffset(first.zones[0]),
    ) ?? first
  );
}

function rewordZones(message: Rewriter): void {
  // Word processors and PDFs replace the ASCII sign inside an offset. An en or
  // em dash may also join a range ("3pm UTC–5pm"), so it needs a lone hour.
  message.replace(/(?<=\b(?:UTC|GMT)[ \t]?)[\u2010\u2011](?=\d)/gi, () => "-");
  message.replace(/(?<=\b(?:UTC|GMT)[ \t]?)[\uFF0B\uFE62](?=\d)/gi, () => "+");
  message.replace(
    /(?<=\d[ \t]*(?:[ap]\.?m\.?[ \t]*)?(?:UTC|GMT))[–—](?=(?:0?\d|1[0-2])(?![\d:.h]|[ \t]*(?:[ap]\.?m|[A-Z]{2,5}\b)))/gi,
    () => "-",
  );
  message.replace(/(?<=\b(?:UTC|GMT)) plus (?=\d)/gi, () => "+");

  // "(UTC-05:00) Eastern Time (US & Canada)" is how Windows, Outlook and Teams
  // name a region. The offset is its winter one all year, so the name decides.
  message.replace(
    /\((?:UTC|GMT)(?:([+-]\d\d):(\d\d))?\)[ \t]+((?:\p{Lu}[\p{L}.'’-]*)(?:[ \t]+(?:of[ \t]+)?\p{Lu}[\p{L}.'’-]*){0,3}(?:,[ \t]+\p{Lu}[\p{L}.'’-]*(?:[ \t]+\p{Lu}[\p{L}.'’-]*){0,2}){0,6})([ \t]*\(US (?:&|and) Canada\))?(?=[ \t]*(?:$|[\n.;|)]))/gmu,
    (match) => {
      const standard = match[1]
        ? +`${match[1][0]}1` * (+match[1].slice(1) * 60 + +match[2])
        : 0;
      const names = match[3].replace(/[.]$/, "").split(/,[ \t]+/);
      if (names.some((name) => new RegExp(`^${calendarWord}`, "i").test(name)))
        return;
      for (const name of names) {
        const zone = phraseZone(name);
        if (
          zone?.zones.length === 1 &&
          standardOffset(zone.zones[0]) === standard
        )
          return zone.token + (/\.$/.test(match[3]) ? "." : "");
      }
      return;
    },
  );
  message.replace(
    /(?<=\b(?:Pacific|Eastern|Central|Mountain)(?:[ \t]+(?:Standard|Daylight))?[ \t]+Time)[ \t]*(?:[-–—,][ \t]*)?\(?\bUS (?:&|and) Canada\)?/gi,
    // Keep the closing bracket of "(Eastern Time - US & Canada)".
    (match) => (/\)$/.test(match[0]) && !match[0].includes("(") ? ")" : " "),
  );
  message.replace(
    /\bU\.S\.[ \t]+(?=(?:Pacific|Eastern|Central|Mountain)\b)/gi,
    () => "US ",
  );

  // A full name may repeat itself in brackets: "Eastern European Time (EET)".
  message.replace(
    new RegExp(
      `\\b(${alternatives(Object.keys(ZONE_NAMES))})\\b(?:[ \\t]*\\(([^()\\n]{2,60})\\))?`,
      "gi",
    ),
    (match) => {
      const token = ZONE_NAMES[match[1].toLowerCase().replace(/\s+/g, " ")];
      if (!match[2]) return token;
      const same = bracketZone(`${token}, ${match[2]}`);
      return same ? token : `${token} (${match[2]})`;
    },
  );
  message.replace(
    new RegExp(
      `\\b(${countries})[ \\t]+(?:local[ \\t]+)?time\\b(?![ \\t]+(?:frame|limit|off|out|slot|trial)s?\\b)`,
      "gi",
    ),
    (match) =>
      /^(?:\p{Lu}|uae)/u.test(match[1])
        ? COUNTRIES[match[1].toLowerCase()]
        : undefined,
  );
  message.replace(
    new RegExp(
      `(?<=${clockEnd}[ \\t]*,?[ \\t]*\\bin[ \\t]+)(?:the[ \\t]+)?(${countries})\\b`,
      "gi",
    ),
    (match) =>
      /^\p{Lu}/u.test(match[1]) ? COUNTRIES[match[1].toLowerCase()] : undefined,
  );
  // "AoE" is also a game term, so it counts only beside a clock.
  const earth =
    "(?:A[oO]E|[Aa]nywhere[ \\t-]+[Oo]n[ \\t-]+(?:[Tt]he[ \\t]+)?[Ee]arth)";
  message.replace(
    new RegExp(
      `(?<=${clockEnd}[ \\t]*,?[ \\t]*)\\(?${earth}\\b(?:[ \\t]*[–—,=-]?[ \\t]*\\(?(?:${earth}|UTC[ \\t]?-[ \\t]?12(?::?00)?)\\)?)*`,
      "g",
    ),
    (match) => {
      const open = match[0].split("(").length,
        close = match[0].split(")").length;
      return ` UTC-12:00${close > open ? ")" : ""}`;
    },
  );

  // "4:00 AM (UTC+8)", "2:30 p.m. (Eastern)", "18:00 local time (CST)".
  message.replace(
    new RegExp(
      `(?<=${clockOrDateEnd})([ \\t]*(?:,[ \\t]*)?(?:(?:your[ \\t]+)?local(?:[ \\t]+time)?[ \\t]*)?)(?:\\(([^()\\n]{1,60})\\)|\\[([^\\[\\]\\n]{1,60})\\])`,
      "gi",
    ),
    (match) => {
      // The parser already reads a plain "(CET)" straight after the clock.
      if (/^[ \t]*$/.test(match[1]) && /^[A-Z]{2,5}$/.test(match[2] ?? ""))
        return;
      const zone = bracketZone(match[2] ?? match[3]);
      return zone && ` ${zone.token}`;
    },
  );
  // "12:00 AM (Midnight) PHT": the note repeats the clock and hides its zone.
  message.replace(
    /(?<=\b12(?::00)?[ \t]?([ap])\.?m\.?)[ \t]*\((midnight|noon)\)/gi,
    (match) =>
      (match[1].toLowerCase() === "a") ===
      (match[2].toLowerCase() === "midnight")
        ? ""
        : undefined,
  );
  // "3pm, UTC+8" and "6:00 pm | EDT |".
  message.replace(
    new RegExp(
      `(?<=${clockEnd})[ \\t]*(?:,[ \\t]*(?=(?:UTC|GMT)[ \\t]?[+-]\\d)|\\|[ \\t]*(?=(?:${abbreviations}|(?:UTC|GMT)[ \\t]?[+-][\\d:]+)[ \\t]*(?:$|[\\n|])))(?!(?:UTC|GMT)[ \\t]?[+-][\\d:]+${temporalNext})`,
      "gm",
    ),
    () => " ",
  );
  // "(UTC+8) 15:00" and "UTC+8: 15:00". A bracket after a clock was read above.
  message.replace(
    new RegExp(
      `\\(((?:UTC|GMT)[ \\t]?[+-]\\d{1,2}(?::?[0-5]\\d)?)\\)(?=[ \\t]+(?:at[ \\t]+)?(?:\\d|${calendarWord}))`,
      "gi",
    ),
    (match) => match[1],
  );
  message.replace(
    /(?<=\b(?:UTC|GMT)[ \t]?[+-]\d{1,2}(?::?[0-5]\d)?):(?=[ \t])/gi,
    () => "",
  );
  // "14:02 UTC - Investigating": a spaced hyphen after UTC is punctuation. It
  // stays refused where it could be a spaced offset ("3pm UTC - 8").
  message.replace(
    new RegExp(
      `(?<=\\b(?:UTC|GMT)[ \\t]+)-(?=[ \\t]+(?!${calendarWord})(?:\\p{L}|\\d{1,2}(?::\\d\\d)?[ \\t]*(?:[ap]\\.?m\\b|(?:${abbreviations})\\b)))`,
      "giu",
    ),
    () => "–",
  );
}

export function reword(text: string): Wording {
  const message = new Rewriter(text);
  rewordZones(message);
  return message;
}

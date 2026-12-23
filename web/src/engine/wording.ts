import {
  AMBIGUOUS,
  COUNTRIES,
  FIXED,
  REGIONAL,
  WINDOWS_LABELS,
  ZONE_NAMES,
  cityZones,
  explicitZones,
  offsetMinutes,
  validZone,
} from "./zones";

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
export interface Wording {
  text: string;
  /** The written span behind a span of the reworded text. */
  written(start: number, end: number): { index: number; text: string };
}

class Rewriter implements Wording {
  private spans: [number, number][];
  constructor(
    private readonly source: string,
    public text = source,
  ) {
    this.spans = Array.from({ length: source.length }, (_, i) => [i, i + 1]);
  }
  /**
   * Replace each match with what `reword` returns, or leave it if undefined. A
   * leading group named "keep" is context that the rule needs but must not own.
   */
  replace(
    pattern: RegExp,
    reword: (match: RegExpMatchArray) => string | undefined,
  ): void {
    let text = "",
      from = 0;
    const spans: [number, number][] = [];
    for (const match of this.text.matchAll(pattern)) {
      let replacement = reword(match);
      const start = match.index! + (match.groups?.keep?.length ?? 0);
      const end = match.index! + match[0].length;
      if (replacement === undefined || start === end) continue;
      // An offset or IANA name would absorb punctuation written against it.
      if (
        /[\d/][^ ]*$/.test(replacement) &&
        /[\w/+\-−:]/.test(this.text[end] ?? "")
      )
        replacement += " ";
      const written: [number, number] = [
        this.spans[start][0],
        this.spans[end - 1][1],
      ];
      text += this.text.slice(from, start) + replacement;
      for (let i = from; i < start; i++) spans.push(this.spans[i]);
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

// Longest first, so "Central European Summer Time" wins over a shorter name.
const alternatives = (words: string[]) =>
  words
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"))
    .join("|");
const names = alternatives(Object.keys(ZONE_NAMES));
const countries = alternatives(Object.keys(COUNTRIES));
const abbreviations = alternatives(
  Object.keys({ ...FIXED, ...AMBIGUOUS, ...REGIONAL }),
);
const isAbbreviation = new RegExp(`^(?:${abbreviations})$`);
const calendarWord =
  "(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|" +
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b";
const gap = "[ \\t]{0,3}";
const clockEnd =
  "(?:\\d[ \\t]?[ap]\\.?m\\b\\.?|\\d[:.]\\d\\d\\b|\\b\\d{4}[ \\t]hours|\\bnoon\\b|\\bmidnight\\b)";
// Also the end of a date that itself follows a clock: "12pm - April 22, 2026".
const clockOrDateEnd = `${clockEnd}(?:[^\\n;()\\[\\]]{1,40}\\b\\d{4}\\b)?`;
const offset = "(?:UTC|GMT)[ \\t]?[+-]\\d{1,2}(?::?[0-5]\\d)?";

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

const rule = (pattern: string, flags = "gi") => new RegExp(pattern, flags);
const windowsLabels = new Map(
  Object.entries(WINDOWS_LABELS).map(([label, token]) => [
    label.toLowerCase(),
    token,
  ]),
);
const RULES: [RegExp, (match: RegExpMatchArray) => string | undefined][] = [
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
      `(?<keep>${clockOrDateEnd})(?<local>${gap},?[ \\t]?(?:(?:your[ \\t])?local(?:[ \\t]time)?[ \\t]?)?)(?:\\((?<round>[^()\\n]{1,60})\\)|\\[(?<square>[^\\[\\]\\n]{1,60})\\])`,
    ),
    ({ groups }) => {
      const { local, round, square } = groups!;
      // The parser already reads a plain "(CET)" straight after the clock.
      if (!local.trim() && isAbbreviation.test(round ?? "")) return;
      const zone = bracketZone(round ?? square);
      return zone && ` ${zone.token}`;
    },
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

export function reword(text: string): Wording {
  const message = new Rewriter(text);
  for (const [pattern, change] of RULES) message.replace(pattern, change);
  return message;
}

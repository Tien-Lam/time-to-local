import { cityZones, explicitZones, offsetMinutes, validZone } from "./zones";
import {
  abbreviations,
  clockEnd,
  gap,
  iana,
  month,
  offset,
  rule,
  writtenDate,
} from "./wording-patterns";
import type { Rule } from "./wording-patterns";

const zoneNext = `(?=${gap}\\(?(?:(?:${abbreviations})\\b|${offset}|(?:Pacific|Eastern|Central|Mountain)\\b|${iana}))`;
const clock24 = "(?:[01]\\d|2[0-3]):?[0-5]\\d";
const shortMonth = "(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)";
const uppercase = (word: string) => word === word.toUpperCase();
const colon = (digits: string) => `${digits.slice(0, 2)}:${digits.slice(-2)}`;
const wholeClock =
  "(?:\\d{1,2}(?::\\d\\d)?[ \\t]?[AaPp]\\.?[Mm]\\b\\.?|\\d{1,2}:\\d\\d(?!\\d))";
const labelStart = "(?:^|[\\n|;•]|[ \\t][-*])[ \\t]{0,3}";

/** Characters that look like, or hide inside, the ones the parser reads. */
export const CHARACTERS: Rule[] = [
  [/[\u200B-\u200F\u2060\uFEFF]/g, () => ""],
  [/[\u00A0\u2009\u202F\u3000]/g, () => " "],
  // Full-width "１５：００（JST）".
  [
    /[\uFF01-\uFF5E]/g,
    ([character]) => String.fromCharCode(character.charCodeAt(0) - 0xfee0),
  ],
  [
    /(20\d\d)年[ \t]?(\d{1,2})月[ \t]?(\d{1,2})日/g,
    ([, year, monthNumber, day]) =>
      `${year}-${monthNumber.padStart(2, "0")}-${day.padStart(2, "0")}`,
  ],
];

/** Shorthand for clocks and ranges: "2000-2300 EST", "15h30", "7pmEST". */
export const CLOCKS: Rule[] = [
  // Calendar files: "DTSTART;TZID=America/Los_Angeles:20260407T080000".
  [
    /\bDT(?:START|END)(?:;VALUE=DATE-TIME)?(?:;TZID=(?<zone>[\w/+-]+))?:(?<year>\d{4})(?<month>\d\d)(?<day>\d\d)T(?<hour>\d\d)(?<minute>\d\d)\d\d(?<utc>Z)?\b/g,
    ({ groups }) => {
      const { zone, year, month, day, hour, minute, utc } = groups!;
      if (zone && !validZone(zone)) return;
      return `${year}-${month}-${day} ${hour}:${minute}${utc ? " UTC" : zone ? ` ${zone}` : ""}`;
    },
  ],
  // Military date-time groups: "051100Z APR 26", "09APR 1500Z".
  [
    rule(
      `(?<![\\w-])(?<day>[0-3]\\d)(?<clock>(?:[01]\\d|2[0-3])[0-5]\\d)Z[ \\t]?(?<month>${shortMonth})(?:[ \\t]?(?<year>\\d{4}|\\d\\d)\\b)?`,
      "g",
    ),
    ({ groups }) => {
      const { day, clock, month: name, year } = groups!;
      return `${+day} ${name}${year ? ` ${year.length === 2 ? `20${year}` : year}` : ""} ${colon(clock)} UTC`;
    },
  ],
  [
    rule(
      `(?<![\\w-])(?<day>\\d{1,2})(?<month>${shortMonth})(?=[ \\t]\\d)`,
      "g",
    ),
    ({ groups }) => `${groups!.day} ${groups!.month}`,
  ],
  // "Thu 09.04. 15:00": a full stop after both numbers is always day first.
  [
    /(?<![\d.])(\d{1,2})\.(\d{1,2})\.(?=[ \t]{1,3}\d{1,2}:\d\d)/g,
    ([, day, monthNumber]) => {
      const name = shortMonth.slice(3, -1).split("|")[+monthNumber - 1];
      return name && +day >= 1 && +day <= 31 ? `${+day} ${name}` : undefined;
    },
  ],
  // "15h30", and "20h UTC" but not "every 8h UTC".
  [
    rule(
      `(?<![\\w:.])(?<hour>[01]?\\d|2[0-3])(?:h(?<minute>[0-5]\\d)?|[ \\t]h)(?=(?:${gap}[-–—][ \\t]?(?:[01]?\\d|2[0-3])h(?:[0-5]\\d)?)?${gap}\\(?(?:${abbreviations}|${offset})\\b)`,
      "g",
    ),
    (match) =>
      /\b(?:every|in|for|after|last|past|next|within)[ \t]$/i.test(
        match.input!.slice(Math.max(0, match.index! - 8), match.index),
      )
        ? undefined
        : `${match.groups!.hour}:${match.groups!.minute ?? "00"}`,
  ],
  // "1500 hrs IST", "10:00-10:15 hrs (IST)".
  [
    rule(
      `(?<![\\d:.,/-]|[$£€])(?:(?<from>${clock24})${gap}[-–]${gap})?(?<to>${clock24})[ \\t]?(?:hrs?|hours)\\b\\.?`,
    ),
    (match) => {
      const { from, to } = match.groups!;
      if (/^\d{4}[ \t]hours$/i.test(match[0])) return;
      return `${from ? `${colon(from)} - ` : ""}${colon(to)}`;
    },
  ],
  // "2000-2300 EST".
  [
    rule(
      `(?<![\\d:.,/-]|[$£€])(?<from>(?:[01]\\d|2[0-3])[0-5]\\d)[ \\t]?[-–][ \\t]?(?<to>(?:[01]\\d|2[0-3])[0-5]\\d)${zoneNext}`,
    ),
    ({ groups }) => `${colon(groups!.from)} - ${colon(groups!.to)}`,
  ],
  // "15:00Z", "1500Z".
  [
    /(?<![\w:.+-])(?<clock>(?:[01]\d|2[0-3]):?[0-5]\d)Z\b/g,
    ({ groups }) => `${colon(groups!.clock)} UTC`,
  ],
  // "7pmEST", "20:45CET".
  [
    rule(
      `(?<keep>\\b\\d{1,2}(?:(?::\\d\\d)?[ \\t]?[AaPp][Mm]|:\\d\\d))(?<zone>${abbreviations})\\b`,
      "g",
    ),
    ({ groups }) => (groups!.zone === "Z" ? undefined : ` ${groups!.zone}`),
  ],
  // "8:30p EST", "7-9p ET".
  [
    rule(`(?<keep>\\b\\d{1,2}(?::\\d\\d)?)(?<half>[ap])\\b${zoneNext}`),
    ({ groups }) => `${groups!.half}m`,
  ],
  // "20:00h CET" and "20:00 Uhr".
  [/(?<keep>\b(?:[01]?\d|2[0-3]):[0-5]\d)[ \t]?(?:h|Uhr)\b/g, () => ""],
  // "22:00pm" says the half of the day twice.
  [/(?<keep>\b(?:1[3-9]|2[0-3]):[0-5]\d)[ \t]?pm\b/gi, () => ""],
  // "8pm-late EST", "8pm+ EST": an open end leaves the start.
  [
    rule(
      `(?<keep>${wholeClock})(?:[ \\t]?[-–][ \\t]?late\\b|[ \\t](?:til|till|until)[ \\t]late\\b|\\+)${zoneNext}`,
    ),
    () => "",
  ],
  // "8pm → 10pm", "9:00 AM — 10:30 AM", "15:00～16:00".
  [
    rule(
      `(?<keep>${clockEnd}(?:${gap}(?:${abbreviations})\\b)?)[ \\t]{0,3}(?:[\\u2010-\\u2012\\u2015→⇒➔~〜]|->|=>)[ \\t]{0,3}(?=\\d{1,2}(?::\\d\\d|[ \\t]?[ap]\\.?m)|\\d{4}[-/.]\\d{1,2}[-/.]\\d)`,
    ),
    () => " - ",
  ],
  [
    rule(
      `(?<keep>${clockEnd})[ \\t]{0,3}—[ \\t]{0,3}(?=${wholeClock}(?:${gap}\\(?(?:${abbreviations})\\b)?)`,
    ),
    () => " - ",
  ],
  // "April 27 (8 PM) to April 28 (11:59 PM) KST".
  [
    rule(`(?<keep>${writtenDate}[ \\t]?)\\((?<clock>${wholeClock})\\)`),
    ({ groups }) => `${/\s$/.test(groups!.keep) ? "" : " "}${groups!.clock}`,
  ],
  // "9pm EST/6 PST": the bare hour names the same moment.
  [
    rule(
      `(?<keep>\\b(?<hour>\\d{1,2})(?::(?<minute>\\d\\d))?[ \\t]?(?<half>[ap])m[ \\t]?(?<zone>${abbreviations})[ \\t]?/[ \\t]?)(?<other>\\d{1,2})(?=[ \\t]?(?<next>${abbreviations})\\b)`,
    ),
    ({ groups }) => {
      const { hour, minute, half, zone, other, next } = groups!;
      if (!uppercase(zone) || !uppercase(next) || +other < 1 || +other > 12)
        return;
      const offsets = [zone, next].map((name) => {
        const choices = explicitZones(name);
        return choices?.length === 1
          ? offsetMinutes(choices[0].zone, "2026-01-15T00:00:00Z")
          : undefined;
      });
      if (offsets.includes(undefined)) return;
      const start = (+hour % 12) + (half.toLowerCase() === "p" ? 12 : 0);
      const there =
        (((start * 60 + offsets[1]! - offsets[0]!) % 1440) + 1440) % 1440;
      if (Math.floor(there / 60) % 12 !== +other % 12) return;
      return `${other}${minute ? `:${minute}` : ""}${there < 720 ? "am" : "pm"}`;
    },
  ],
  // "30 minutes before 18:00 CET".
  [
    rule(
      `\\b(?<count>\\d{1,3})[ \\t](?:min(?:ute)?s?)[ \\t](?<way>before|after|past)[ \\t](?<hour>\\d{1,2})(?::(?<minute>\\d\\d))?(?:[ \\t]?(?<half>[ap])\\.?m\\b\\.?)?${zoneNext}`,
    ),
    ({ groups }) => {
      const { count, way, hour, minute = "0", half } = groups!;
      if (!half && !groups!.minute) return;
      if (half ? +hour < 1 || +hour > 12 : +hour > 23) return;
      const written =
        (half ? (+hour % 12) + (half.toLowerCase() === "p" ? 12 : 0) : +hour) *
          60 +
        +minute;
      const moved =
        written + (way.toLowerCase() === "before" ? -count : +count);
      // A shift across midnight would change the date as well.
      if (moved < 0 || moved >= 1440) return;
      return `${String(Math.floor(moved / 60)).padStart(2, "0")}:${String(moved % 60).padStart(2, "0")}`;
    },
  ],
];

/** Loose offsets: "UTC + 8", "UTC/GMT+8", "UTC+5h30", "UT". */
export const OFFSETS: Rule[] = [
  [/\bUTC\/GMT(?=[ \t]?[+-]\d)/g, () => "UTC"],
  [
    /(?<keep>\b(?:UTC|GMT))[ \t]\+[ \t](?=\d{1,2}[ \t]?(?:$|[\n,.;)]))/gm,
    () => "+",
  ],
  [/(?<keep>\b(?:UTC|GMT)[+-]\d{1,2})h(?=[0-5]\d\b)/g, () => ":"],
  [rule(`(?<keep>${clockEnd}${gap})UT\\b`), () => "UTC"],
  // "JST/KST" is one offset under two names.
  [
    rule(
      `(?<keep>${clockEnd}${gap}\\(?)(?<first>${abbreviations})/(?<second>${abbreviations})\\b(?!/)`,
    ),
    ({ groups }) => {
      const { first, second } = groups!;
      if (!uppercase(first + second)) return;
      const [a, b] = [first, second].map((name) => explicitZones(name));
      return a?.length === 1 &&
        b?.length === 1 &&
        /^[+-]|^UTC$/.test(a[0].zone) &&
        /^[+-]|^UTC$/.test(b[0].zone) &&
        offsetMinutes(a[0].zone, "2026-01-15T00:00:00Z") ===
          offsetMinutes(b[0].zone, "2026-01-15T00:00:00Z")
        ? first
        : undefined;
    },
  ],
];

const zoneToken = `(?:${abbreviations}|${offset}|${iana})`;
/** Labels in front of a time: "London: 4pm", "EMEA: 15:00 CEST". */
export const LABELS: Rule[] = [
  // "New York (EDT)\t10:00am" and "Paris\tCEST\t11:30 PM".
  [
    rule(
      `(?<keep>${labelStart})(?<city>\\p{Lu}[\\p{L}.' -]{1,30}?)(?:[ \\t]?\\((?<round>${abbreviations})\\)|\\t(?<cell>${abbreviations}))[ \\t]?[\\t:|–—-][ \\t]{0,3}(?=${wholeClock}(?!${gap}\\(?${zoneToken}))`,
      "gu",
    ),
    ({ groups }) =>
      cityZones(groups!.city.trim()).length
        ? `${groups!.round ?? groups!.cell}: `
        : undefined,
  ],
  // A label whose time writes its own zone adds nothing: "TIME: 3pm ET",
  // "UK: 5:01 am UTC", "US Pacific: 9:01 pm PDT".
  [
    rule(
      `(?<keep>${labelStart})(?<label>[A-Z]{2,6}|US (?:Pacific|Eastern|Central|Mountain)):[ \\t]{0,3}(?=${wholeClock}${gap}\\(?(?<zone>${zoneToken})\\b)`,
      "g",
    ),
    ({ groups }) => {
      const { label, zone } = groups!;
      const own = explicitZones(label.replace(/^US /, ""));
      if (!own?.length) return "";
      // "EST: 3pm PST" stays a conflict.
      const written = explicitZones(zone);
      const seasons = (name: string) =>
        ["2026-01-15T00:00:00Z", "2026-07-15T00:00:00Z"].map((instant) =>
          offsetMinutes(name, instant),
        );
      return label.startsWith("US ") &&
        written?.length === 1 &&
        seasons(written[0].zone).some((minutes) =>
          seasons(own[0].zone).includes(minutes),
        )
        ? ""
        : undefined;
    },
  ],
  // "London: 4pm".
  [
    rule(
      `(?<keep>${labelStart})(?<city>\\p{Lu}[\\p{L}.'-]*(?:[ \\t]\\p{Lu}[\\p{L}.'-]*){0,2}):[ \\t]{0,3}(?=${wholeClock}(?!${gap}\\(?${zoneToken}))`,
      "gu",
    ),
    ({ groups }) => {
      const zones = cityZones(groups!.city);
      return zones.length === 1 && !explicitZones(groups!.city)
        ? `${zones[0]}: `
        : undefined;
    },
  ],
];

import { dayStem, monthStart } from "./calendar-words";
import {
  cityZones,
  explicitZones,
  offsetMinutes,
  usRegions,
  validZone,
} from "./zones";
import {
  abbreviations,
  clockEnd,
  gap,
  iana,
  month,
  offset,
  rule,
  weekday,
  writtenDate,
} from "./wording-patterns";
import type { Rule } from "./wording-patterns";

const zoneNext = `(?=${gap}\\(?(?:(?:${abbreviations})\\b|${offset}|(?:${usRegions})\\b(?![ \\t](?!time)[a-z])|${iana}))`;
const clock24 = "(?:[01]\\d|2[0-3]):?[0-5]\\d";
const ZONE_AHEAD = rule(
  `^${gap}\\(?(?:${offset}|${iana}|(?:${abbreviations})\\b|\\w+)(?:[ \\t]time\\b)?\\)?`,
  "i",
);
const NOT_CLOCKS = rule(
  `\\b(?:${month}|weeks?|rooms?|sections?|pages?|items?|steps?|parts?|chapters?|levels?|questions?)[ \\t]{0,3}$`,
  "i",
);
const SCORE = rule(
  "\\b(?:(?<!sign[ \\t]|open[ \\t])(?:up|down|over)[ \\t]|final(?:[ \\t](?:score|was))*[ \\t:]{1,3}|(?:won|win|lead|leads|led|leading|trail|trails|trailing|lost|lose|beat|beats|defeated|finished|score|scored)\\b[^\\n.;]{0,30})$",
  "i",
);
const shortMonth = `(?:${monthStart.toUpperCase()})`;
const uppercase = (word: string) => word === word.toUpperCase();
const colon = (digits: string) => `${digits.slice(0, 2)}:${digits.slice(-2)}`;
const wholeClock =
  "(?:\\d{1,2}(?::\\d\\d)?[ \\t]?[AaPp]\\.?[Mm]\\b\\.?|\\d{1,2}:\\d\\d(?!\\d))";
const labelStart = "(?:^|[\\n|;,•]|(?:^|[ \\t\\n])[-*])[ \\t]{0,3}";

/** Minutes since midnight of "9", "9:30pm" or "21:30". */
function minutesOf(clock: string): number {
  const [, hour, minute = "0", half] = clock.match(
    /(\d{1,2})(?:[:.](\d\d))?[ \t]?([ap])?/i,
  )!;
  return (
    (half ? (+hour % 12) + (half.toLowerCase() === "p" ? 12 : 0) : +hour % 24) *
      60 +
    +minute
  );
}

const bareHour = (hour: string): string | undefined =>
  +hour > 23
    ? undefined
    : +hour && +hour < 13 && !hour.startsWith("0")
      ? `${+hour}:00:00`
      : `${hour.padStart(2, "0")}:00`;
/** "18-20" says which half of the day "8-11" leaves open. */
const bareRange = (clocks: string[]) =>
  (clocks.every((clock) => clock.length > 5)
    ? clocks
    : clocks.map((clock) => clock.replace(/^(\d):/, "0$1:").slice(0, 5))
  ).join(" - ");
/** "after 5 CT scans", "a 2-1 ET win": the letters are not a timezone. */
const COUNTED = new RegExp(
  `^[ \\t]{0,2}(?:(?:win|loss|victory|defeat|draw|scan|patient|score)\\b|(?!(?:is|was|this|as|us|thanks|always|unless|across|perhaps|sometimes|plus|works|starts|begins|ends|opens|closes|kicks|goes|runs|airs|lasts|means|hours|days|doors|gates|guys|folks|weekdays|weekends|(?:${dayStem})days?|tues|thurs|sundays)\\b)[a-z]+s\\b)`,
);
/** Whether numbers before a timezone are a date, a score or a count of things. */
function notHours(match: RegExpMatchArray): boolean {
  const { from, to } = match.groups!;
  const input = match.input!;
  const end = match.index! + match[0].length;
  const rest = input.slice(end, end + 60).replace(ZONE_AHEAD, "");
  const before = input.slice(Math.max(0, match.index! - 40), match.index);
  return (
    // "2-1 ET" is not a shift of eleven hours.
    (to !== undefined && ((+from < 6 && +to < +from) || SCORE.test(before))) ||
    COUNTED.test(rest) ||
    NOT_CLOCKS.test(before)
  );
}

/** Characters that look like, or hide inside, the ones the parser reads. */
export const CHARACTERS: Rule[] = [
  [/[\u200B-\u200F\u2060\uFEFF]/g, () => ""],
  [/[\u00A0\u2009\u202F\u3000]/g, () => " "],
  // The dash of a list item is not the dash of a range.
  [
    /(?<keep>^[ \t]{0,6})[-–—](?=[ \t])/gm,
    ({ index, input }) => {
      const next = input!.indexOf("\n", index) + 1 || index!;
      const last = input!.lastIndexOf("\n", index! - 2) + 1;
      return [last, next].some(
        (line) =>
          line !== index &&
          (line || last < index!) &&
          /^[ \t]{0,6}[-–—][ \t]/.test(input!.slice(line, line + 8)),
      )
        ? "•"
        : undefined;
    },
  ],
  // Discord writes italics as "_8pm EST_".
  [
    /(?<keep>^|[\s(*~])_{1,3}(?=\d)/g,
    ({ 0: marks }) => marks.replace(/_/g, " "),
  ],
  [
    /(?<keep>[\p{L}\d])_{1,3}(?=$|[\s.,;:!?)*~])/gu,
    ({ 0: marks }) => " ".repeat(marks.length),
  ],
  // Full-width "１５：００（JST）".
  [
    /[\uFF01-\uFF5E]/g,
    ([character]) => String.fromCharCode(character.charCodeAt(0) - 0xfee0),
  ],
  // "5月15日(金) 15:00" and "5월 15일", without a year.
  [
    /(?<![\d年년][ \t]?)(\d{1,2})[月월][ \t]?(\d{1,2})[日일](?:[ \t]?\([日月火水木金土일월화수목금토]\))?/g,
    ([, monthNumber, day]) => {
      const name = monthStart.split("|")[+monthNumber - 1];
      return name && +day >= 1 && +day <= 31 ? `${+day} ${name} ` : undefined;
    },
  ],
  [
    /(20\d\d)[年년][ \t]?(\d{1,2})[月월][ \t]?(\d{1,2})[日일](?:[ \t]?\([日月火水木金土일월화수목금토]\))?/g,
    ([, year, monthNumber, day]) =>
      `${year}-${monthNumber.padStart(2, "0")}-${day.padStart(2, "0")}`,
  ],
];

const isoTime = "[T ](?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d";
const cityAhead =
  "(?=[ \\t](?:in[ \\t])?(?<city>\\p{Lu}[\\p{L}.'-]*(?:[ \\t]\\p{Lu}[\\p{L}.'-]*){0,3}))";
/** Whether the words after a clock start with the name of a city. */
const namesCity = (phrase: string) => {
  const words = phrase.split(/[ \t]/);
  return words.some(
    (_, i) => cityZones(words.slice(0, i + 1).join(" "), true).length,
  );
};

/** Shorthand for clocks and ranges: "2000-2300 EST", "15h30", "7pmEST". */
export const CLOCKS: Rule[] = [
  // Logs write "2026-04-10T15:00:00.123456Z" and "2026-04-10 15:00:00.123Z". The
  // parser reads milliseconds, and a "Z" only where a "T" stands before the clock.
  [
    rule(
      `(?<![\\w-])(?<date>\\d{4}-\\d\\d-\\d\\d)(?<time>${isoTime})(?:[.,](?<fraction>\\d{1,12}))?(?<zone>Z|[+-]\\d\\d(?::?\\d\\d)?)?(?![\\w:])`,
    ),
    ({ 0: whole, groups }) => {
      const { date, time, fraction, zone = "" } = groups!;
      const milliseconds = fraction
        ? `.${fraction.slice(0, 3).padEnd(3, "0")}`
        : "";
      const stamp = `${date}${zone ? "T" : time[0]}${time.slice(1)}${milliseconds}${zone}`;
      return stamp === whole ? undefined : stamp;
    },
  ],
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
  // Without a weekday or a line of its own it may be a version or a section.
  [
    rule(
      `(?<keep>(?:\\b${weekday}\\.?,?|(?:^|\\n)(?=[ \\t]{0,3}\\d\\d\\.\\d\\d\\.))[ \\t]{0,3})(?<day>\\d{1,2})\\.(?<month>\\d{1,2})\\.(?=[ \\t]{1,3}\\d{1,2}:\\d\\d)`,
    ),
    ({ groups }) => {
      const name = shortMonth.slice(3, -1).split("|")[+groups!.month - 1];
      const day = +groups!.day;
      return name && day >= 1 && day <= 31 ? `${day} ${name}` : undefined;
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
  // "10:00-10:15 hrs (IST)", "1500 hrs IST". "1200 hrs" alone may be a duration.
  [/(?<keep>\b(?:[01]\d|2[0-3]):[0-5]\d)[ \t]?(?:hrs?|hours)\b\.?/gi, () => ""],
  [
    rule(
      `(?<![\\d:.,/-]|[$£€])(?<keep>\\b(?:at|from)[ \\t])?(?:(?<from>${clock24})${gap}[-–]${gap})?(?<to>${clock24})[ \\t]?hrs?\\b\\.?(?![ \\t](?:of|experience)\\b)(?<zone>${zoneNext})?`,
    ),
    ({ groups }) => {
      const { keep, from, to, zone } = groups!;
      if (keep === undefined && zone === undefined) return;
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
  // "0900Z-1100Z", "15:00Z", "at 1500Z". "Model 1500Z" is a product.
  [
    rule(
      `(?<![\\w:.+-])(?<from>${clock24})Z?[ \\t]?[-–][ \\t]?(?<to>${clock24})Z\\b`,
      "g",
    ),
    ({ groups }) => `${colon(groups!.from)} - ${colon(groups!.to)} UTC`,
  ],
  [
    /(?<keep>(?:^|[\n(|,;/]|\b(?:at|from|until|to|by|and|between|after|before|on)\b|\d|\b[A-Z]{3})[ \t]{0,3})(?<![\w:.+-])(?<clock>(?:[01]\d|2[0-3])[0-5]\d)Z\b/g,
    ({ groups }) => `${colon(groups!.clock)} UTC`,
  ],
  [
    /(?<![\w:.+-])(?<clock>(?:[01]\d|2[0-3]):[0-5]\d)Z\b/g,
    ({ groups }) => `${groups!.clock} UTC`,
  ],
  // "7pmEST", "20:45CET".
  [
    rule(
      `(?<keep>\\b\\d{1,2}(?:(?::\\d\\d)?[ \\t]?(?:[AaPp][Mm]|[AaPp]\\.[Mm]\\.)|:\\d\\d))(?<zone>${abbreviations})\\b`,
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
  [/(?<keep>(?<![\d:.])(?:[01]\d|2[0-3]):[0-5]\d)[ \t]?(?:h|Uhr)\b/g, () => ""],
  // "15h30 Paris" and "14.30 London". "1h30" alone is as likely a duration.
  [
    rule(
      `(?<![\\w:.,/$€£+-])(?<hour>[01]?\\d|2[0-3])(?:h|\\.)(?<minute>[0-5]\\d)${cityAhead}`,
      "gu",
    ),
    ({ groups, input, index }) =>
      namesCity(groups!.city) &&
      // "2h30 Paris to London" takes that long.
      !new RegExp(`^\\S+[ \\t]${groups!.city}[ \\t]to\\b`).test(
        input!.slice(index!, index! + 80),
      ) &&
      !/\b(?:room|costs?|gate|version)[ \t]$/i.test(
        input!.slice(Math.max(0, index! - 9), index),
      )
        ? `${groups!.hour}:${groups!.minute}`
        : undefined,
  ],
  // "Noon-1:00 ET" is a range, not an offset.
  [
    /(?<keep>\b(?:noon|midnight))[ \t]?[-–][ \t]?(?=(?:[1-9]|1[0-2])(?:(?::[0-5]\d)?[ \t]?[ap]\.?m\b|:[0-5]\d\b))/gi,
    () => " to ",
  ],
  // "13pm" too.
  [/(?<keep>(?<![\d:.,/$€£-])(?:1[3-9]|2[0-3]))[ \t]?pm\b/gi, () => ":00"],
  // "22:00pm" says the half of the day twice.
  [/(?<keep>(?<![\d:.])(?:1[3-9]|2[0-3]):[0-5]\d)[ \t]?pm\b/gi, () => ""],
  // "9 or 10am PT", "11 or 12:30pm": the first hour comes before the second.
  [
    rule(
      `(?<![\\w:.,/$€£+-]|\\d,[ \\t]|(?:${monthStart})[a-z]{0,6}[ \\t])(?<from>(?:1[0-2]|[1-9])(?::[0-5]\\d)?)(?=[ \\t]or[ \\t](?<to>(?:1[0-2]|[1-9])(?::[0-5]\\d)?[ \\t]?(?<half>[ap])\\.?m\\b))`,
    ),
    ({ groups, input, index }) => {
      const { from, to, half } = groups!;
      // "9 or 10am tomorrow PT" would give the first hour another timezone.
      if (DAY_THEN_ZONE.test(input!.slice(index!, index! + 60))) return;
      const same = minutesOf(from) % 720 < minutesOf(to) % 720;
      const first = half.toLowerCase();
      return `${from}${same ? first : first === "a" ? "p" : "a"}m`;
    },
  ],
  // "8pm-late EST", "8pm+ EST": an open end leaves the start.
  [
    rule(
      `(?<keep>${wholeClock})(?:[ \\t]?[-–][ \\t]?late\\b|[ \\t](?:til|till|until)[ \\t]late\\b|\\+)${zoneNext}`,
    ),
    () => "",
  ],
  // "8pm → 10pm", "9:00 AM — 10:30 AM", "15:00～16:00". An arrow or dash can
  // also convert ("3pm EST → 12pm PST") or move a time ("3pm → 2pm").
  [
    rule(
      `(?<keep>(?<![\\d:.+\\-−])(?<from>\\d{1,2}(?:[ \\t]?[ap]\\.?m\\b\\.?|[:.]\\d\\d(?:[ \\t]?[ap]\\.?m\\b\\.?)?))(?:${gap}(?<zone>${abbreviations})\\b)?)[ \\t]{0,3}(?:[\\u2010-\\u2012\\u2014\\u2015→⇒➔~〜]|->|=>)[ \\t]{0,3}(?=(?<to>${wholeClock})(?:${gap}\\(?(?<next>${abbreviations})\\b)?|\\d{4}[-/.]\\d{1,2}[-/.]\\d)`,
    ),
    ({ groups }) => {
      const { from, zone, to, next } = groups!;
      if (zone && zone !== next) return;
      // In "9:00 — 5:00 pm" the parser would give the start the same half.
      if (/[ap]\.?m/i.test(to ?? "") && !/[ap]\.?m/i.test(from))
        return minutesOf(from) % 720 < minutesOf(to) % 720 ? " - " : undefined;
      const overnight = to && /p\.?m/i.test(from) && /a\.?m/i.test(to);
      return !to || overnight || minutesOf(to) > minutesOf(from)
        ? " - "
        : undefined;
    },
  ],
  // "April 27 (8 PM) to April 28 (11:59 PM) KST".
  [
    rule(`(?<keep>${writtenDate}[ \\t]?)\\((?<clock>${wholeClock})\\)`),
    ({ groups }) => `${/\s$/.test(groups!.keep) ? "" : " "}${groups!.clock}`,
  ],
  // "9pm EST/6 PST": the bare hour names the same moment.
  [
    rule(
      `(?<keep>(?<![\\d:.])(?<hour>\\d{1,2})(?::(?<minute>\\d\\d))?[ \\t]?(?<half>[ap])m[ \\t]?(?<zone>${abbreviations})[ \\t]?/[ \\t]?)(?<other>\\d{1,2})(?=[ \\t]?(?<next>${abbreviations})\\b)`,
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
  // "9pm EST in the evening" says it twice.
  [
    rule(
      `(?<keep>\\d[ \\t]?[ap]\\.?m\\b\\.?(?:${gap}(?:${abbreviations})\\b)?)[ \\t]in[ \\t]the[ \\t](?:morning|afternoon|evening)\\b`,
    ),
    () => " ",
  ],
  // "8 EST to 11 EST" says one timezone twice.
  [
    rule(
      `(?<![\\w:.,/$€£+-])(?<from>\\d{1,2})[ \\t]?(?<zone>${abbreviations})[ \\t]?(?<to>(?:-|–|to|until|till)[ \\t]?\\d{1,2}(?::\\d\\d)?(?:[ \\t]?[ap]\\.?m\\b\\.?)?)(?=[ \\t]?\\k<zone>\\b)`,
      "g",
    ),
    ({ groups }) => `${groups!.from} ${groups!.to}`,
  ],
  // "8-11 EST", "at 8 EST", "18-20 CET". The seconds mark an hour that says
  // neither am nor pm, so that both are shown. "April 8-11 EST" is a date.
  [
    rule(
      `(?<![\\w:.,/$€£+-])(?:(?<keep>(?:[Ff]rom|[Bb]etween)[ \\t])?(?<from>\\d{1,2})[ \\t]?(?:-|–|to|until|till|and)[ \\t]?(?<to>\\d{1,2}))${zoneNext}`,
      "g",
    ),
    (match) => {
      const { keep, from, to } = match.groups!;
      const between = /between/i.test(keep ?? "");
      if (/\band\b/.test(match[0]) !== between) return;
      if (notHours(match)) return;
      const clocks = [from, to].map(bareHour);
      return clocks.includes(undefined)
        ? undefined
        : bareRange(clocks as string[]);
    },
  ],
  [
    rule(
      `(?<keep>\\b(?:[Aa]t|[Ff]rom|[Bb]y|[Uu]ntil|[Bb]efore|[Aa]fter|[Aa]round)[ \\t])(?<hour>\\d{1,2})${zoneNext}`,
      "g",
    ),
    (match) => (notHours(match) ? undefined : bareHour(match.groups!.hour)),
  ],
  // "9 EST in the evening" names no city, but it does say which half.
  [
    rule(
      `(?<keep>:00:00${gap}(?:${abbreviations})\\b[ \\t])in(?=[ \\t]the[ \\t](?:morning|afternoon|evening)\\b)`,
    ),
    () => " ",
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
const DAY_THEN_ZONE = rule(
  `^\\S+[ \\t]or[ \\t]\\S+(?:[ \\t][ap]\\.?m\\b\\.?)?,?[ \\t](?:on[ \\t])?(?:today|tomorrow|${weekday})[ \\t](?:\\(?${zoneToken}\\b|in[ \\t][a-z])`,
  "i",
);
/** Labels in front of a time: "London: 4pm", "EMEA: 15:00 CEST". */
export const LABELS: Rule[] = [
  // The hyphen of a list item would join the time above it into a range.
  [
    rule(
      `(?<keep>(?:^|\\n)[ \\t]{0,3})-(?=[ \\t]\\p{Lu}[^\\n:]{0,30}:[ \\t]{0,3}${wholeClock})`,
      "gu",
    ),
    () => "•",
  ],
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
      `(?<keep>${labelStart})(?<label>[A-Z]{2,6}|US (?:${usRegions})):[ \\t]{0,3}(?=${wholeClock}(?:${gap}(?:[-–]|to\\b)${gap}${wholeClock})?${gap}\\(?(?<zone>${zoneToken})\\b)`,
      "g",
    ),
    ({ groups }) => {
      const { label, zone } = groups!;
      // "SAT: 3pm EST" is a day.
      if (rule(`^${weekday}$`).test(label)) return `${label} `;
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
  // "London: 4pm" or "London 4pm", as an entry of its own. In "Austin: 4pm works for me" the
  // label may be a person, and "London: 4pm - 5pm EST" writes its zone.
  [
    rule(
      `(?<keep>${labelStart})(?<city>\\p{Lu}[\\p{L}.'-]*(?:[ \\t]\\p{Lu}[\\p{L}.'-]*){0,3})(?::[ \\t]{0,3}|[ \\t]{1,2}(?:[-–—][ \\t]{1,2})?)(?!${wholeClock}${gap}\\(?${zoneToken}\\b)(?=${wholeClock}(?:${gap}(?:[-–]|to\\b)${gap}${wholeClock}(?!${gap},${gap}(?:on[ \\t])?(?:${weekday}|today\\b|tomorrow\\b|${writtenDate}))|${gap}(?:on[ \\t])?(?:${weekday}|today\\b|tomorrow\\b|${writtenDate}))?[ \\t]{0,3}(?:$|[\\n|;.]|,(?!${gap}\\d{4}\\b|${gap}(?:on[ \\t])?(?:${weekday}|today\\b|tomorrow\\b|${writtenDate})${gap},?${gap}\\(?(?:${zoneToken}|(?:${usRegions}|my|your|our|local)\\b)|${gap}\\(?(?:(?:and|or|&)[ \\t])?(?:${wholeClock}|${zoneToken}|(?:${usRegions}|my|your|our|local)\\b))|[-–—][ \\t]\\p{L}))`,
      "giu",
    ),
    ({ groups }) => {
      if (!groups!.city.split(/[ \t]/).every((word) => /^\p{Lu}/u.test(word)))
        return;
      const zones = cityZones(groups!.city);
      return zones.length === 1 && !explicitZones(groups!.city)
        ? `${zones[0]}: `
        : undefined;
    },
  ],
];

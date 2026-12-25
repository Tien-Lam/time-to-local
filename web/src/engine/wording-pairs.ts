import { monthStart } from "./calendar-words";
import {
  abbreviations,
  calendarWord,
  clockEnd,
  gap,
  month,
  offset,
  rule,
  weekday,
  writtenDate,
} from "./wording-patterns";
import type { Rule } from "./wording-patterns";
import { usRegions } from "./zones";

/** A standard and a daylight abbreviation, as the region that uses both. */
const SEASONS: [string, string, string][] = [
  ["EST", "EDT", "ET"],
  ["CST", "CDT", "CT"],
  ["MST", "MDT", "MT"],
  ["PST", "PDT", "PT"],
  ["AKST", "AKDT", "America/Anchorage"],
  ["CET", "CEST", "Europe/Paris"],
  ["EET", "EEST", "Europe/Athens"],
  ["WET", "WEST", "Europe/Lisbon"],
  ["GMT", "BST", "Europe/London"],
  ["AEST", "AEDT", "AET"],
  ["NZST", "NZDT", "NZT"],
];
const seasonal = new Map(
  SEASONS.flatMap(([standard, daylight, region]) => [
    [`${standard} ${daylight}`, region],
    [`${daylight} ${standard}`, region],
  ]),
);
const seasons = [...new Set(SEASONS.flatMap((pair) => pair.slice(0, 2)))]
  .sort((a, b) => b.length - a.length)
  .join("|");

const american = "[ECMP][SD]?T";
const clock = "\\d{1,2}(?:[:.]\\d\\d(?::\\d\\d)?)?(?:[ \\t]?[ap]\\.?m\\b\\.?)?";

let clockIn: [text: string, found: boolean] = ["", false];
/** Whether a message writes any other clock, worked out once per message. */
const writesClock = (text: string) => {
  if (clockIn[0] !== text) clockIn = [text, rule(clockEnd, "i").test(text)];
  return clockIn[1];
};

const zoneAhead = `(?:${gap}(?:\\(?(?:${abbreviations})\\)?|${offset})(?![\\w/])|${gap}(?:${usRegions})(?:[ \\t]time)?\\b)?`;
const oneClock = `(?:${clock}[ \\t]?(?:-|–|to)[ \\t]?)?(?:${clock}|noon|midnight)(?<=${clockEnd})`;
const eitherDay = `(?<!(?:${weekday}|\\d(?:st|nd|rd|th)?),[ \\t])(?<one>${weekday}|today|tomorrow|${month}[ \\t]\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}(?:st|nd|rd|th)?(?:[ \\t]${month}|(?=[ \\t]or[ \\t]\\d{1,2}(?:st|nd|rd|th)?[ \\t]${month})))[ \\t]or[ \\t](?:on[ \\t])?(?<two>${weekday}|today|tomorrow|${month}[ \\t]\\d{1,2}(?:st|nd|rd|th)?\\b|\\d{1,2}(?:(?:st|nd|rd|th)\\b)?(?:[ \\t]${month})?(?![\\d:.]|[ \\t]?[ap]\\.?m))(?<year>,?[ \\t]\\d{4}(?![\\d:]))?`;
/** Both days of "Tue or Wed" and "Jan 5 or 6", each in full. */
function twoDays(
  groups: Record<string, string | undefined>,
): string[] | undefined {
  const [one, two, year = ""] = [groups.one!, groups.two!, groups.year];
  const days = bothDays(one, two);
  // A year after "Dec 31 or 1" could be either.
  const unclear = year && (!/\d/.test(one) || days?.[1].startsWith("jan "));
  return unclear ? undefined : days?.map((day) => day + year);
}
function bothDays(one: string, two: string): string[] | undefined {
  if (!/^\d+(?:st|nd|rd|th)?$/i.test(two))
    // "5 or 6 January"
    return /^\d+(?:st|nd|rd|th)?$/i.test(one)
      ? [`${one} ${two.replace(/^\S+[ \t]/, "")}`, two]
      : [one, two];
  const named = rule(`^(${month})[ \\t]\\d`, "i").exec(one)?.[1];
  if (!named) return;
  // "Dec 31 or 1" goes into the next month.
  const months = monthStart.split("|");
  const at = months.indexOf(named.slice(0, 3).toLowerCase());
  const next = parseInt(one.match(/\d+/)![0]) > 24 && parseInt(two) < 8;
  return [one, `${next ? months[(at + 1) % 12] : named} ${two}`];
}

/** Two timezones written for one time, and a TV schedule's "8/7c". */
export const PAIRS: Rule[] = [
  // "Tue or Wed 9am PT", "Jan 5 or 6, 9am PT", "9am PT Tue or Wed": two times.
  [
    rule(
      `(?<!\\bor[ \\t]|[\\w,&/-][ \\t]?(?:and|&)[ \\t])\\b${eitherDay},?[ \\t](?:at[ \\t])?(?<clock>${oneClock}${zoneAhead})`,
    ),
    ({ groups }) =>
      twoDays(groups!)
        ?.map((day) => `${day} ${groups!.clock}`)
        .join(" or "),
  ],
  [
    rule(
      `(?<![\\d:.])(?<clock>${oneClock}${zoneAhead}),?[ \\t](?:on[ \\t])?${eitherDay}(?!,?[ \\t](?:at[ \\t])?\\d)`,
    ),
    ({ groups }) =>
      twoDays(groups!)
        ?.map((day) => `${groups!.clock} ${day}`)
        .join(" or "),
  ],
  // "10am PST/PDT", "9am-6pm EST or EDT": whichever the date is in.
  [
    rule(
      `(?<![\\w/])(?<first>${seasons})(?:[ \\t]?/[ \\t]?|[ \\t]or[ \\t])(?<second>${seasons})\\b(?!/)`,
      "g",
    ),
    ({ groups }) => seasonal.get(`${groups!.first} ${groups!.second}`),
  ],
  // "10 p.m. ET/PT": it airs at ten in each.
  [
    rule(
      `(?<![\\d:.])(?<clock>(?:${clock}[ \\t]?(?:-|–|to)[ \\t]?)?(?:${clock}|noon|midnight))(?<=${clockEnd})[ \\t]?(?<open>\\(?)(?<first>${american})[ \\t]?(?<join>/|&|and)[ \\t]?(?<second>${american})\\b(?!/)(?<close>\\)?)(?=(?<next>${gap}(?:at[ \\t])?${clock}${gap}\\p{L}?)?)`,
      "giu",
    ),
    ({ groups }) => {
      const { clock, open, first, join, second, close, next } = groups!;
      if (
        !/^[A-Z]+$/.test(first + second) ||
        first[0] === second[0] ||
        !open !== !close ||
        // "8pm ET and CT 7pm": each zone has a clock.
        (join !== "/" && rule(clockEnd, "i").test(next ?? ""))
      )
        return;
      // Beside another American zone, CST is not China's.
      const [a, b] = [first, second].map((zone) =>
        zone === "CST" ? "UTC-06:00" : zone,
      );
      return `${clock} ${a} / ${clock} ${b}`;
    },
  ],
  // "Tuesday 8/7c", "9/8 Central": Eastern and Central, in the evening unless
  // it says otherwise. "9/8 Central Park" and "3pm 9/8 Central" are not.
  [
    rule(
      `(?<![\\d:./])(?<hour>1[0-2]|[1-9])(?<minute>:[0-5]\\d)?(?<half>[ \\t]?[ap]\\.?m\\.?)?(?:[ \\t]?E[SD]?T)?[ \\t]?/[ \\t]?(?<central>1[0-2]|[1-9])(?<same>:[0-5]\\d)?(?:[ \\t]?[ap]\\.?m\\.?)?(?:(?<short>c)\\b(?![/'])|[ \\t]C\\b|[ \\t]?Central(?:[ \\t]time)?\\b(?=[ \\t]{0,3}(?:$|[\\n.,;:!?)]|(?:tonight|tomorrow|today|on|and)\\b|${calendarWord})))`,
      "gim",
    ),
    (match) => {
      const { hour, minute = "", half, central, same, short } = match.groups!;
      const before = match.input!.slice(
        Math.max(0, match.index! - 12),
        match.index,
      );
      if (
        +central !== (+hour === 1 ? 12 : +hour - 1) ||
        (same ?? minute) !== minute ||
        // "12/11c" crosses noon or midnight.
        +hour === 12 ||
        rule(`${clockEnd}[ \\t,]{0,3}(?:on[ \\t])?$`, "i").test(before) ||
        // "Tuesday, 9/8 Central / 3pm standup" is a date.
        (!short &&
          !half &&
          !match[0].includes(":") &&
          writesClock(match.input!))
      )
        return;
      const written = /a/i.test(half ?? "") ? "am" : "pm";
      return `${hour}${minute}${written} ET / ${central}${minute}${written} CT`;
    },
  ],
];

const earth =
  "(?:AoE|anywhere[ \\t-]on[ \\t-](?:the[ \\t])?earth)\\b(?:[ \\t]time\\b)?";
/** The clock an "Anywhere on Earth" date without one is given. */
export const LAST_MINUTE = "23:59 UTC-12:00";
/** "April 9 AoE" ends when the date has ended everywhere. After the dates. */
export const DEADLINES: Rule[] = [
  [
    rule(
      `(?<keep>${writtenDate}|\\b\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b)(?:[ \\t]?[,–—-]?[ \\t]?(?:EOD|end[ \\t]of[ \\t](?:the[ \\t])?day)\\b)?,?[ \\t]{0,3}(?<open>[(\\[]?)${earth}(?<close>[)\\]]?)(?!${gap},?${gap}(?:at[ \\t])?\\d|[ \\t]{1,3}(?!(?:and|or|deadline|submissions?|cutoff|via|by|for|to|is|if|on)\\b)\\p{L})`,
      "giu",
    ),
    (match) => {
      const { open, close } = match.groups!;
      if (!open !== !close) return;
      const line = match.input!.slice(
        Math.max(0, match.index! - 40),
        match.index,
      );
      return rule(`${clockEnd}[^\\n.;]{0,20}$`, "i").test(line)
        ? " UTC-12:00"
        : ` ${LAST_MINUTE}`;
    },
  ],
];

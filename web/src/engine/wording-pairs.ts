import {
  calendarWord,
  clockEnd,
  gap,
  rule,
  writtenDate,
} from "./wording-patterns";
import type { Rule } from "./wording-patterns";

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
const clock = "\\d{1,2}(?:[:.]\\d\\d)?(?:[ \\t]?[ap]\\.?m\\b\\.?)?";

/** Two timezones written for one time, and a TV schedule's "8/7c". */
export const PAIRS: Rule[] = [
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
      `(?<![\\d:.])(?<clock>(?:${clock}[ \\t]?(?:-|–|to)[ \\t]?)?(?:${clock}|noon|midnight))(?<=${clockEnd})[ \\t]?(?<open>\\(?)(?<first>${american})[ \\t]?(?:/|&|and)[ \\t]?(?<second>${american})\\b(?!/)(?<close>\\)?)`,
    ),
    ({ groups }) => {
      const { clock, open, first, second, close } = groups!;
      if (
        !/^[A-Z]+$/.test(first + second) ||
        first[0] === second[0] ||
        !open !== !close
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
      `(?<![\\d:./])(?<hour>1[0-2]|[1-9])(?<minute>:[0-5]\\d)?(?<half>[ \\t]?[ap]\\.?m\\.?)?[ \\t]?/[ \\t]?(?<central>1[0-2]|[1-9])(?<same>:[0-5]\\d)?(?:[ \\t]?[ap]\\.?m\\.?)?(?:c\\b(?![/'])|[ \\t]C\\b|[ \\t]?Central(?:[ \\t]time)?\\b(?=[ \\t]{0,3}(?:$|[\\n.,;:!?)]|(?:tonight|tomorrow|today|on|and)\\b|${calendarWord})))`,
      "gim",
    ),
    (match) => {
      const { hour, minute = "", half, central, same } = match.groups!;
      const before = match.input!.slice(
        Math.max(0, match.index! - 12),
        match.index,
      );
      if (
        +central !== (+hour === 1 ? 12 : +hour - 1) ||
        (same ?? minute) !== minute ||
        // "12/11c" crosses noon or midnight.
        +hour === 12 ||
        rule(`${clockEnd}[ \\t,]{0,3}(?:on[ \\t])?$`, "i").test(before)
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
      `(?<keep>${writtenDate}|\\b\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b)(?:[ \\t]?[,–—-]?[ \\t]?(?:EOD|end[ \\t]of[ \\t](?:the[ \\t])?day)\\b)?,?[ \\t]{0,3}(?<open>[(\\[]?)${earth}(?<close>[)\\]]?)(?!${gap},?${gap}(?:at[ \\t])?\\d)`,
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

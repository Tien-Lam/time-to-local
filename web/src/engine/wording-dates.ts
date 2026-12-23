import { cityZones } from "./zones";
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

const zone = `(?:${abbreviations}|${offset}|${iana})\\b`;
const clockWithZone = `${clockEnd}(?:${gap}\\(?${zone}\\)?)?`;
const relativeDay = "(?:today|tonight|tomorrow)\\b";
const dayAfter = `(?=${gap},?${gap}(?:on[ \\t](?:the[ \\t])?)?(?:${weekday}|${relativeDay}|${writtenDate}|\\d{1,2}(?:st|nd|rd|th)\\b))`;
const lineBefore = (match: RegExpMatchArray) =>
  match.input!.slice(
    match.input!.lastIndexOf("\n", match.index! - 1) + 1,
    match.index!,
  );
const hasDate = rule(`\\b(?:${month}|${weekday}|\\d{4}-\\d\\d-\\d\\d)`, "i");
const flight = /\b(?:arr|arrive[sd]?|arrival|dep|departs?|departure)\b/i;
const hasClock = rule(clockEnd, "i");

/** Dates and weekdays written where the parser does not look for them. */
export const DATES: Rule[] = [
  // "Reds vs. Blues": a full stop that ends no sentence keeps the date heading.
  [/(?<keep>\b(?:vs?|dr|mrs?|ms|prof|mt|feat|ft)\b)\.(?=[ \t]\S)/gi, () => " "],
  [/(?<keep>\bno)\.(?=[ \t]?\d)/gi, () => " "],
  [
    /(?<keep>(?:^|[\n,;–—-][ \t]?|\bvs?[ .]{1,3})St)\.(?=[ \t]\p{Lu})/gu,
    () => " ",
  ],
  // "Dec 01 '26".
  [
    rule(
      `(?<keep>\\b(?:${month}[ \\t]\\d{1,2}|\\d{1,2}[ \\t]${month}),?[ \\t])['’](?<year>\\d\\d)\\b`,
    ),
    ({ groups }) => `20${groups!.year}`,
  ],
  // "Fridays | 9:00 PM", "Saturday @ 8pm", "Saturdays at 8pm".
  [/(?<keep>\b(?:mon|tues|wednes|thurs|fri|satur|sun)day)s\b/gi, () => ""],
  [rule(`(?<keep>\\b${weekday})${gap}\\|${gap}(?=\\d)`), () => " "],
  [rule(`(?<keep>\\b${weekday}${gap})@(?=${gap}\\d)`), () => "at"],
  // "[Sat][6-10pm][EST]".
  [
    rule(
      `\\[(?<day>${weekday})\\][ \\t]?\\[(?<clock>[^\\[\\]\\n]{1,20}[ap]m|[^\\[\\]\\n]{0,8}\\d:\\d\\d)\\](?:[ \\t]?\\[(?<zone>${abbreviations})\\])?`,
    ),
    ({ groups }) =>
      `${groups!.day} ${groups!.clock}${groups!.zone ? ` ${groups!.zone}` : ""}`,
  ],
  // "7 a.m. to 7 p.m. EST Monday" ranges read best without the full stops.
  [
    /(?<keep>\d[ \t]?)(?<half>[ap])\.m\.(?=[ \t]?(?:to|until|till|through|[-–])[ \t]?\d)/gi,
    ({ groups }) => `${groups!.half}m`,
  ],
  // "between approximately 4:39 PM and 5:19 PM PDT".
  [
    rule(
      `\\bbetween[ \\t](?:(?:about|approximately|approx\\.?|around|roughly)[ \\t])?(?<from>\\d{1,2}(?::\\d\\d)?[ \\t]?(?:[ap]\\.?m\\b\\.?)?(?:[ \\t]${zone})?)[ \\t]and[ \\t](?:(?:about|approximately|approx\\.?|around|roughly)[ \\t])?(?=\\d{1,2}(?::\\d\\d|[ \\t]?[ap]\\.?m))`,
    ),
    (match) =>
      /[:m]/i.test(match.groups!.from) &&
      // "PDT between 3pm and 4pm JST" names two separate times.
      !rule(`${zone}:?[ \\t]*$`, "i").test(lineBefore(match))
        ? `from ${match.groups!.from} to `
        : undefined,
  ],
  // A place or region before the date: "10am Pacific on 23 March",
  // "3pm in London on Friday".
  [
    rule(
      `(?<keep>${clockEnd}${gap})(?:US[ \\t])?(?<region>Pacific|Eastern|Central|Mountain)(?:[ \\t]Time)?\\b${dayAfter}`,
    ),
    ({ groups }) => `${groups!.region[0].toUpperCase()}T`,
  ],
  [
    rule(
      `(?<keep>${clockEnd}${gap})(?:in[ \\t])?(?<city>\\p{L}[\\p{L}.'-]+(?:[ \\t]\\p{L}[\\p{L}.'-]+){0,2}?)(?:[ \\t]time)?${dayAfter}`,
      "giu",
    ),
    ({ groups }) => {
      const zones = /^\p{Lu}/u.test(groups!.city)
        ? cityZones(groups!.city)
        : [];
      return zones.length === 1 ? zones[0] : undefined;
    },
  ],
  [
    rule(
      `(?<keep>${clockEnd}${gap})(?:your[ \\t])?local(?:[ \\t]time)?(?=[ \\t]on[ \\t]${writtenDate})`,
    ),
    () => "",
  ],
  // "3:00 PM PDT — May 19, 2026", "12AM JST (October 11, 2026)": the date that
  // ends the line belongs to its clock, unless that clock already has one.
  [
    rule(
      `(?<keep>${clockWithZone})${gap}[—–-]${gap}(?=${writtenDate}${gap}(?:$|[\\n.;)|]))`,
      "gim",
    ),
    (match) => (hasDate.test(lineBefore(match)) ? undefined : " on "),
  ],
  [
    rule(`(?<keep>${clockWithZone})${gap}\\((?<date>${writtenDate})\\)`),
    (match) =>
      hasDate.test(lineBefore(match)) ? undefined : ` on ${match.groups!.date}`,
  ],
  // "January 9 - 8pm EST" is a date and its time, not a range.
  [
    rule(
      `(?<keep>(?:^|\\n)[ \\t]{0,3}${writtenDate})[ \\t]{1,3}[-–—][ \\t]{1,3}(?=\\d{1,2}(?::\\d\\d)?[ \\t]?(?:[ap]\\.?m\\b|${abbreviations}\\b)|\\d{1,2}:\\d\\d)`,
    ),
    () => ", ",
  ],
  // "April 9 (Thu) 15:00 - April 16 (Thu) 14:59": the weekday notes split it.
  [
    rule(
      `(?<keep>\\b(?:${month}[ \\t]\\d{1,2}|\\d{1,2}[ \\t]${month}|\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2})(?:st|nd|rd|th)?)[ \\t]?\\(${weekday}\\)(?<year>,[ \\t]\\d{4}\\b)?(?=[^\\n]{0,40}?\\d{1,2}(?::\\d\\d|[ \\t]?[ap]m))`,
    ),
    (match) => {
      const lineEnd = match.input!.indexOf("\n", match.index!);
      const after = match.input!.slice(
        match.index!,
        lineEnd < 0 ? undefined : lineEnd,
      );
      const range = /[-–—~〜～]|\bto\b|\buntil\b/i.test(
        lineBefore(match) + after,
      );
      const ordinal = /\d(?:st|nd|rd|th)$/i.test(match.groups!.keep);
      return range || ordinal ? (match.groups!.year ?? "") : undefined;
    },
  ],
  // Itineraries: "DEP 22:45 ARR 07:30+1", "10:45 PM – 6:30 AM+1". Elsewhere
  // "07:30+1" is an offset, and "(+1)" may be a guest.
  [
    /\b(?:DEP|ARR|ETD|ETA|STD|STA)(?=[ \t]\d)/g,
    (match) => match[0].toLowerCase(),
  ],
  [
    rule(
      `(?<keep>${clockWithZone})${gap}(?:\\+1(?:[ \\t]?day)?\\b(?![:.]?\\d)|\\(\\+1(?:[ \\t]?day)?\\))`,
    ),
    (match) =>
      flight.test(lineBefore(match)) ||
      (hasClock.test(lineBefore(match)) && /[)m]|\bday/i.test(match[0]))
        ? " next day"
        : undefined,
  ],
  // "2026. 4. 9." and "9. April".
  [
    /\b(20\d\d)\.[ \t]?(\d{1,2})\.[ \t]?(\d{1,2})\.(?=[ \t])/g,
    ([, year, monthNumber, day]) => `${year}-${monthNumber}-${day}`,
  ],
  [rule(`(?<keep>\\b\\d{1,2})\\.(?=[ \\t]${month})`), () => ""],
];

/** "2am JST next day". */
export const NEXT_DAY = rule(
  `(?<keep>${clockWithZone}${gap})\\(?(?:the[ \\t])?(?:next|following)[ \\t]day\\b\\)?`,
);

import { US_REGIONS } from "./abbreviations";
import { dayStem } from "./calendar-words";
import { cityZones, usRegions } from "./zones";
import {
  abbreviations,
  clockEnd,
  gap,
  iana,
  laterDate,
  month,
  offset,
  rule,
  weekday,
  writtenDate,
} from "./wording-patterns";
import { FOREIGN_DATE, inEnglish } from "./unread-dates";
import type { Rule } from "./wording-patterns";

const zone = `(?:${abbreviations}|${offset}|${iana})\\b`;
const clockWithZone = `${clockEnd}(?:${gap}\\(?${zone}\\)?)?`;
const relativeDay = "(?:today|tonight|tomorrow)\\b";
const dayAfter = `(?=${gap},?${gap}(?:on[ \\t](?:the[ \\t])?)?(?:${weekday}|${relativeDay}|${writtenDate}|\\d{1,2}(?:st|nd|rd|th)\\b))`;
// A place may also stand before "next Friday" and "2/1/2027".
const placeDayAfter = `(?:${dayAfter}|(?=${gap},?${gap}(?:on[ \\t])?${laterDate}))`;
const lineBefore = (match: RegExpMatchArray) =>
  match.input!.slice(
    match.input!.lastIndexOf("\n", match.index! - 1) + 1,
    match.index!,
  );
const hasDate = rule(`\\b(?:${month}|${weekday}|\\d{4}-\\d\\d-\\d\\d)`, "i");
const dateAfterClock = rule(
  `^[^\\n]{0,12}?${clockWithZone}${gap},?${gap}(?:on[ \\t])?${writtenDate}`,
  "i",
);
const arrival = /\b(?:arr|arrive[sd]?|arrival|arriving|eta|sta)\b/i;
// "9pm EST / 2am GMT (+1)", not "7pm, party at 9pm (+1)".
const besideClock = rule(
  `${clockEnd}(?:${gap}\\(?${zone}\\)?)?[ \\t]{0,3}(?:[/|,~–—-]|\\b(?:to|until|till)\\b)[ \\t]{0,3}[\\d:.]{0,4}$`,
  "i",
);
const hasClock = rule(clockEnd, "i");

/** Dates and weekdays written where the parser does not look for them. */
export const DATES: Rule[] = [
  // "Room 7 May 14" is on 14 May, not in 2014.
  [
    rule(
      `(?<keep>\\b(?:bay|booth|court|floor|gate|hall|level|pier|platform|room|section|stage|studio|suite|table|track)[ \\t])\\d{1,3}(?=,?[ \\t]${month}[ \\t]\\d{1,2}\\b)`,
    ),
    () => "#",
  ],
  // "15 mai 2026", "15 de mayo".
  [FOREIGN_DATE, inEnglish],
  // "Reds vs. Blues": a full stop that ends no sentence keeps the date heading.
  [/(?<keep>\b(?:vs?|dr|mrs?|ms|prof|mt|feat|ft)\b)\.(?=[ \t]\S)/gi, () => " "],
  [/(?<keep>\bno)\.(?=[ \t]?\d)/gi, () => " "],
  [
    /(?<keep>(?:^|[\n,;–—-][ \t]?|\bvs?[ .]{1,3})St)\.(?=[ \t]\p{Lu})/gu,
    () => " ",
  ],
  // "10pm-1am ET Friday night": the night is that of the start.
  [
    rule(
      `(?<![\\d:.,/-])\\b(?<range>(?:noon|midnight|\\d{1,2}(?::[0-5]\\d)?(?:[ \\t]?[ap]\\.?m\\b\\.?)?)(?:${gap}${zone})?[ \\t]?(?:[-–—]|to\\b|until\\b|till?\\b)[ \\t]?(?:midnight|\\d{1,2}(?::[0-5]\\d)?[ \\t]?[ap]\\.?m\\b\\.?|(?<twelve>12(?::[0-5]\\d)?))(?<zone>(?:${gap}${zone})?))[ \\t](?:on[ \\t])?(?<night>(?:tomorrow|${weekday})[ \\t]night)\\b`,
    ),
    ({ groups }) => {
      const { night, range, twelve, zone: named } = groups!;
      // A night that ends at 12 ends at midnight.
      const ending = twelve
        ? `${range.slice(0, range.length - named.length)}am${named}`
        : range;
      return `${night} at ${ending}`;
    },
  ],
  // "Midnight tomorrow night", "1am ET Friday night": the night comes first, so
  // that the clock is read as one within it.
  [
    rule(
      `\\b(?<clock>(?:midnight|(?:12|0?[1-5])(?::[0-5]\\d)?[ \\t]?a\\.?m\\b\\.?|12(?::[0-5]\\d)?)(?:${gap}${zone})?)[ \\t](?:on[ \\t])?(?<night>(?:tomorrow|${weekday})[ \\t]night)\\b`,
    ),
    ({ groups }) => `${groups!.night} at ${groups!.clock}`,
  ],
  // "12 at night" is midnight, not noon.
  [
    /(?<![\d:.,])12(?::00)?[ \t]?(?:a\.?m\b\.?[ \t])?(?:at|in[ \t]the)[ \t]night\b/gi,
    () => "night 12am",
  ],
  // "Dec 01 '26".
  [
    rule(
      `(?<keep>\\b(?:${month}[ \\t]\\d{1,2}|\\d{1,2}[ \\t]${month}),?[ \\t])['’](?<year>\\d\\d)\\b`,
    ),
    ({ groups }) => `20${groups!.year}`,
  ],
  // "Fridays | 9:00 PM", "Saturday @ 8pm", "Saturdays at 8pm".
  [
    new RegExp(
      `\\b(?<!every[ \\t]|each[ \\t])(?<day>(?:${dayStem})day)s\\b`,
      "gi",
    ),
    ({ groups }) => `every ${groups!.day}`,
  ],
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
  // "7 a.m. to 7 p.m. EST Monday", "April 22 10 p.m. EST - April 25 5am EST":
  // ranges read best without the full stops.
  [
    rule(
      `(?<keep>\\d[ \\t]?)(?<half>[ap])\\.m\\.(?=(?:[ \\t]?\\(?${zone}\\)?)?[ \\t]?(?:to|until|till|through|[-–])[ \\t]?(?:\\d|${month}|${weekday}))`,
    ),
    ({ groups }) => `${groups!.half}m`,
  ],
  // In "April 27 12 p.m. EST" the parser would take the hour for a year.
  [
    rule(
      `(?<keep>${writtenDate}(?:[ \\t]?\\(${weekday}\\))?,?[ \\t](?:at[ \\t])?\\d{1,2}(?::\\d\\d)?[ \\t]?)(?<half>[ap])\\.m\\.(?=[ \\t]?(?:$|[\\n,;)/|]|\\(?${zone}))`,
    ),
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
      `(?<keep>${clockEnd}${gap})(?:US[ \\t])?(?<region>${usRegions})(?:[ \\t]Time)?\\b${dayAfter}`,
    ),
    ({ groups }) => US_REGIONS[groups!.region.toLowerCase()],
  ],
  [
    rule(
      `(?<keep>${clockEnd}${gap}),?[ \\t]?(?<in>(?:in|at)[ \\t])?(?<city>\\p{L}[\\p{L}.'-]+(?:[ \\t]\\p{L}[\\p{L}.'-]+){0,3}?)(?:[ \\t]time)?${placeDayAfter}`,
      "giu",
    ),
    ({ groups }) => {
      const { city, in: placed } = groups!;
      const zones =
        placed || /^\p{Lu}/u.test(city) ? cityZones(city, !!placed) : [];
      return zones.length === 1 ? ` ${zones[0]}` : undefined;
    },
  ],
  [
    rule(
      `(?<keep>${clockEnd}${gap})your[ \\t]local(?:[ \\t]time)?(?=[ \\t]on[ \\t]${writtenDate})`,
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
  // "April 9 (Thu) 15:00 - April 16 (Thu) 14:59": the weekday notes split it.
  [
    rule(
      `(?<keep>\\b(?:${month}[ \\t]\\d{1,2}|\\d{1,2}[ \\t]${month}|\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2})(?:st|nd|rd|th)?)[ \\t]?\\(${weekday}\\)(?<year>,[ \\t]\\d{4}\\b)?(?=[^\\n]{0,40}?\\d{1,2}(?::\\d\\d|[ \\t]?[ap]\\.?m))`,
    ),
    (match) => {
      const lineEnd = match.input!.indexOf("\n", match.index!);
      const after = match.input!.slice(
        match.index!,
        lineEnd < 0 ? undefined : lineEnd,
      );
      const range = /(?<!UTC|GMT)[-–—~〜～]|\bto\b|\buntil\b/i.test(
        lineBefore(match) + after,
      );
      const ordinal = /\d(?:st|nd|rd|th)$/i.test(match.groups!.keep);
      return range || ordinal ? (match.groups!.year ?? "") : undefined;
    },
  ],
  // "January 9 - 8pm EST" is a date and its time, not a range.
  [
    rule(
      `(?<keep>(?:^|\\n)[ \\t]{0,3}${writtenDate})[ \\t]{1,3}[-–—][ \\t]{1,3}(?=\\d{1,2}(?::\\d\\d)?[ \\t]?(?:[ap]\\.?m\\b|(?<zone>${abbreviations})\\b)|\\d{1,2}:\\d\\d)`,
    ),
    (match) =>
      // "June 12 - 14 at 6pm" is a range, and so is "Jan 9 - 8pm January 10".
      /^[a-z]/.test(match.groups!.zone ?? "") ||
      dateAfterClock.test(match.input!.slice(match.index! + match[0].length))
        ? undefined
        : " at ",
  ],
  // Itineraries: "DEP 22:45 ARR 07:30+1", "10:45 PM – 6:30 AM+1". Elsewhere
  // "07:30+1" is an offset, and "(+1)" may be a guest.
  [
    /\b(?:DEP|ARR|ETD|ETA|STD|STA)(?=[ \t]\d)/g,
    (match) => match[0].toLowerCase(),
  ],
  [
    rule(
      `(?<keep>${clockWithZone}(?<space>${gap}))(?<mark>\\+1(?:[ \\t]?day)?\\b(?![:.]?\\d|[ \\t-]?\\(?\\d{3}|[ \\t]?(?:h|hrs?|hours?|UTC|GMT)\\b)|\\(\\+1(?:[ \\t]?day)?\\))`,
    ),
    (match) => {
      const { keep, space, mark } = match.groups!;
      // "3pm GMT+1" is an offset.
      if (mark[0] === "+" && /(?:UTC|GMT|Z)[ \t]*$/i.test(keep)) return;
      const before = lineBefore(match);
      return (arrival.test(before) &&
        (!space ||
          /m\.?[ \t]*$/i.test(keep) ||
          mark[0] === "(" ||
          /day/i.test(mark)) &&
        !hasClock.test(before.slice(before.search(arrival)))) ||
        (hasClock.test(before) && /day/i.test(mark)) ||
        (besideClock.test(before) &&
          (mark[0] === "(" || (!space && /m\.?$/i.test(keep))))
        ? " (next day)"
        : undefined;
    },
  ],
  // "2026. 4. 9." and "9. April".
  [
    /\b(20\d\d)\.[ \t]?(\d{1,2})\.[ \t]?(\d{1,2})\.(?=[ \t])/g,
    ([, year, monthNumber, day]) => `${year}-${monthNumber}-${day}`,
  ],
  // In "1. May 5 3pm" the number counts the list.
  [
    rule(
      `(?<keep>\\b\\d{1,2})\\.(?=[ \\t]${month}(?![ \\t]\\d{1,2}(?:st|nd|rd|th)?\\b(?![:.]\\d|[ \\t]?[ap]\\.?m\\b)))`,
    ),
    () => "",
  ],
];

/** "2am JST next day", but not "3pm EST (next day delivery)". */
export const NEXT_DAY = rule(
  `(?<keep>${clockWithZone}${gap})(?:\\((?:the[ \\t])?(?:next|following)[ \\t]day\\)|(?:the[ \\t])?(?:next|following)[ \\t]day\\b(?=[ \\t]*(?:$|[\\n,.;:!?)/|\\]])|[ \\t]+(?:[-–—][ \\t]|and\\b|\\(?${zone})))`,
);

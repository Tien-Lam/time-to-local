import { en, ParsingContext } from "chrono-node";
import type { Chrono } from "chrono-node";
import type { ParsingResult } from "chrono-node";
import type { Parser, Refiner } from "chrono-node";
import type { ParsedComponents } from "chrono-node";
import type { Temporal as TemporalTypes } from "@js-temporal/polyfill";
import { temporal as Temporal } from "./temporal";
import {
  BARE_DAY_ENDS,
  DAY_OF_MONTH_ENDS,
  REPEATING,
  abbreviations,
  clockEnd,
  month,
  offset,
} from "./wording-patterns";
import {
  dateStart,
  dayIndex,
  dayName,
  dayStart,
  monthSpellings,
  monthStart,
} from "./calendar-words";
import { cityZones, usRegions } from "./zones";
export const dateParts = ["year", "month", "day"] as const;
const dateOf = (c: ParsedComponents): TemporalTypes.PlainDate =>
  Temporal.PlainDate.from({
    year: c.get("year")!,
    month: c.get("month")!,
    day: c.get("day")!,
  });
/** The weekday written in or beside a date, on its line or the next. */
function weekdayBeside(
  before: string,
  own: string,
  after: string,
): number | undefined {
  const name =
    own.match(WEEKDAY)?.[1] ??
    after.match(
      new RegExp(`^[ \\t,(]*\\n?[ \\t]*${WEEKDAY.source}`, "i"),
    )?.[1] ??
    before.match(
      new RegExp(`${WEEKDAY.source}[ \\t,]*(?:the[ \\t]*)?$`, "i"),
    )?.[1];
  return name ? dayIndex(name.toLowerCase()) : undefined;
}
/** A weekday straight before a date with its month, or in brackets after it. */
const DATED_WEEKDAY = new RegExp(
  `(?<!(?:${dayStart})[a-z]*[ \\t]?[-–/&][ \\t]?)\\b${dayName}\\b\\.?,?[ \\t]+(?:the[ \\t]+)?(?=\\d{1,2}(?:st|nd|rd|th)?[ \\t]+(?:of[ \\t]+)?(?:${month})|(?:${month})[ \\t]+\\d|\\d{1,2}[/.-]\\d|\\d{4}-\\d)`,
  "gi",
);
const BRACKETED_WEEKDAY = new RegExp(`\\d[ \\t]?\\(${dayName}\\)`, "i");
/** A date that falls on another weekday than the one written beside it, such as
 * "Friday 29 December 2026" is, with the weekday that was written. */
export function wrongWeekday(
  text: string,
  result: { index: number; text: string; start: ParsedComponents },
): { date: TemporalTypes.PlainDate; weekday: number } | undefined {
  const { index, text: own, start } = result;
  if (!start.isCertain("day") || !start.isCertain("month")) return;
  const end = index + own.length;
  const from = Math.max(0, index - 14);
  const names = [...text.slice(from, end).matchAll(DATED_WEEKDAY)].filter(
    // In "Wed 4/8, 4/9" the weekday belongs to the date before.
    (match) => from + match.index + match[0].length >= index,
  );
  const name =
    names.length > 1
      ? undefined
      : (names[0]?.[1] ??
        text.slice(index, end + 14).match(BRACKETED_WEEKDAY)?.[1]);
  if (!name) return;
  const date = dateOf(start);
  const weekday = dayIndex(name);
  return date.dayOfWeek % 7 === weekday ? undefined : { date, weekday };
}
const WEEKDAY = new RegExp(`\\b${dayName}\\b`, "i");
/** How the rest of a message places a bare weekday that is not the coming one. */
export type WeekdayPlace =
  { after: number } | { date: TemporalTypes.PlainDate } | { nearest: true };
const weekdayPlaces = new WeakMap<object, WeekdayPlace>();
export const weekdayPlace = (c: ParsedComponents): WeekdayPlace | undefined =>
  weekdayPlaces.get(c);
/** "1am tonight", "midnight on Friday night", "24:00": the date is the day before
 * the clock's own. The date stays as written here, and the converter moves it. */
const nextMorning = "result/next-morning";
export const endsItsDate = (c: ParsedComponents): boolean =>
  c.tags().has(nextMorning);
const unrelatedDateBoundary = "result/unrelated-date-boundary";
export function startsAfterUnrelatedDate(c: ParsedComponents): boolean {
  return c.tags().has(unrelatedDateBoundary);
}
function referenceDateParts(c: ParsedComponents) {
  const tags = c.tags();
  const relative = [...tags].some(
    (tag) =>
      tag.startsWith("casualReference/") || tag === "result/relativeDate",
  );
  return Object.fromEntries(
    dateParts.map((part) => [
      part,
      tags.has("chronoshift/resolved-date")
        ? tags.has(`chronoshift/reference-${part}`)
        : relative || !c.isCertain(part),
    ]),
  ) as Record<(typeof dateParts)[number], boolean>;
}
export function usesReferenceDate(c: ParsedComponents): boolean {
  return Object.values(referenceDateParts(c)).some(Boolean);
}
export function usesReferenceYear(c: ParsedComponents): boolean {
  return referenceDateParts(c).year;
}
export function numericDateOrder(
  c: ParsedComponents,
  fallback: "mdy" | "dmy",
): "mdy" | "dmy" {
  return c.tags().has("parser/date-order/dmy")
    ? "dmy"
    : c.tags().has("parser/date-order/mdy")
      ? "mdy"
      : fallback;
}
const SCORE_CUE =
  /(?:\b(?:from|between|at|open|hours|daily|today|tomorrow|tonight|call|meet(?:ing)?|time)|@|:)[ \t]+$/i;
const startsWithCity = (words: string[]) =>
  words.some((_, i) => cityZones(words.slice(0, i + 1).join(" ")).length > 0);
const US_REGION_AFTER = new RegExp(`^[ \\t]+(?:US[ \\t]+)?(?:${usRegions})\\b`);
/** Whether "9 - 12 Central" or "2 - 4 Tokyo time" is hours in a zone. */
function isHours(before: string, range: string, after: string): boolean {
  if (US_REGION_AFTER.test(after)) return true;
  const place = after.match(
    /^((?:[ \t]+\p{Lu}[\p{L}.'-]*){1,4})([ \t]+time\b)?/u,
  );
  if (!place || !startsWithCity(place[1].trim().split(/[ \t]+/))) return false;
  if (place[2]) return true;
  // "Boston 1 - 2 New York" is a score.
  const [from, to] = range.split(/[-–—]/).map(Number);
  const team = before.match(/(?:\p{Lu}[\p{L}.'-]*[ \t]+){1,3}$/u)?.[0] ?? "";
  const words = team.trim().split(/[ \t]+/);
  return from < to && !words.some((_, i) => startsWithCity(words.slice(i)));
}
const CLOCK = /\d[:.]\d\d\b|\d[ \t]?[ap]\.?m\b|\bnoon\b|\bmidnight\b/i;
const DATE_WORD = new RegExp(`\\b(?:${dateStart})[a-z]*\\b`, "i");
type WrittenDateParser = Parser & {
  innerExtract: (
    context: ParsingContext,
    match: RegExpMatchArray,
  ) => ReturnType<Parser["extract"]>;
};
const monthName = `(?:${monthSpellings})\\b`;
const monthAfter = new RegExp(`^[ \\t]*${monthName}`, "i");
const dayBefore = /(?<![\w:./-])\d{1,2}(?:st|nd|rd|th)?[ \t]+$/i;
// Whether the digits after a month belong to other text: "April, 11 April" is
// a month and then 11 April. Where only spaces separate them ("April 12 May"),
// the date-order setting decides, as it does for numeric dates.
function dayBelongsElsewhere(
  text: string,
  match: RegExpMatchArray,
  preference: "mdy" | "dmy",
): boolean {
  // Only a bare month and day; a stated range end or year settles the reading.
  const bare = match[0].match(/^[a-z]+(\W*)(\d{1,2})(st|nd|rd|th)?\s*$/i);
  if (!bare) return false;
  const [, separator, digits, ordinal] = bare;
  // Chrono's day-first configuration only ever gave up plain two-digit days.
  const yearLike = preference === "dmy" && digits.length === 2 && !ordinal;
  const end = match.index! + match[0].trimEnd().length;
  const separated = /[,\n]/.test(separator);
  if (monthAfter.test(text.slice(end, end + 12))) return separated || yearLike;
  // Day-first "9 March 26 Marketing": Chrono declines 26 as a year before "Mar".
  return (
    yearLike &&
    !separated &&
    dayBefore.test(text.slice(Math.max(0, match.index! - 12), match.index))
  );
}
const isLeapYear = (year: number) =>
  Temporal.PlainDate.from({ year, month: 1, day: 1 }).inLeapYear;
const isYearlessLeapDay = (c: ParsedComponents) =>
  !c.isCertain("year") &&
  c.isCertain("day") &&
  c.get("month") === 2 &&
  c.get("day") === 29;
// When neither endpoint of a range states a year, 29 February decides it.
function followLeapDay(from: ParsingResult, to: ParsingResult) {
  for (const [leap, other, before] of [
    [from.start, to.start, false],
    [to.start, from.start, true],
  ] as const) {
    if (!isYearlessLeapDay(leap) || other.isCertain("year")) continue;
    const year = leap.get("year")!;
    if (!other.isCertain("day")) {
      // An undated clock takes its whole date from the leap day.
      if (!other.isCertain("month") && !other.isCertain("weekday"))
        other.imply("year", year);
      continue;
    }
    const monthDay = other.get("month")! * 100 + other.get("day")!;
    if (before) other.imply("year", monthDay > 229 ? year - 1 : year);
    else other.imply("year", monthDay < 229 ? year + 1 : year);
  }
}
/** "9am to 5:00" ends in the afternoon, not twenty hours later. */
function endWithinHalfDay(
  text: string,
  start: ParsingResult["start"],
  end: ParsingResult["start"],
) {
  const close = text.match(
    /(?:(?<![\d:.])(?=\d{1,2}:)|(?<=(?:[-–—]|\b(?:to|until|till?))[ \t]*))([1-9]|1[0-2])(?::[0-5]\d)?(?![:.]?\d)[^\d]*$/i,
  );
  if (
    !close ||
    !/\d[ \t]?[ap]\.?m\b|\b(?:noon|midnight)\b/i.test(
      text.slice(0, close.index),
    ) ||
    /\d[ \t]?[ap]\.?m\b/i.test(close[0]) ||
    end.isCertain("day") ||
    end.isCertain("weekday") ||
    end.get("hour") !== +close[1]
  )
    return;
  const begins = start.get("hour")! * 60 + (start.get("minute") ?? 0);
  const half = [0, 12].find((half) => {
    const ends = ((+close[1] % 12) + half) * 60 + (end.get("minute") ?? 0);
    const minutes = (ends - begins + 1440) % 1440;
    return minutes > 0 && minutes <= 720;
  });
  if (half === undefined) return;
  end.assign("hour", (+close[1] % 12) + half);
  end.assign("meridiem", half ? 1 : 0);
  if (start.isValidDate()) rollOvernightEnd(start, end);
}
// Chrono reads the day after an overnight range's start through the device's
// timezone, so the end can land a day early or late. Recompute it from the
// written calendar date, keeping which parts Chrono marked certain or implied.
function rollOvernightEnd(
  start: ParsingResult["start"],
  end: ParsingResult["start"],
) {
  const setDate = (date: TemporalTypes.PlainDate) => {
    for (const part of dateParts)
      if (end.isCertain(part)) end.assign(part, date[part]);
      else end.imply(part, date[part]);
  };
  const date = Temporal.PlainDate.from({
    year: start.get("year")!,
    month: start.get("month")!,
    day: start.get("day")!,
  });
  setDate(date);
  // "00:00-24:00" is a whole day.
  const wholeDay =
    end.date().getTime() === start.date().getTime() && !start.get("hour");
  if (end.date() < start.date() || wholeDay) setDate(date.add({ days: 1 }));
}
/** Read a clock within a named night: midnight and the hours after it belong to
 * the next calendar day, unless they are still to come in this one. */
function settleNight(result: ParsingResult, clock: ParsingResult, now: Date) {
  const { start } = clock;
  const hour = start.get("hour")!;
  const late = start.isCertain("meridiem")
    ? hour < 6
    : (hour === 12 && !start.tags().has("casualReference/noon")) || hour < 4;
  if (!late) return;
  const written = hour % 12;
  result.start.assign("hour", written);
  result.start.assign("meridiem", 0);
  if (result.end && clock.end) {
    result.end.assign("hour", clock.end.get("hour")!);
    result.end.assign("meridiem", clock.end.get("hour")! < 12 ? 0 : 1);
  }
  // Written at 0:30, "3am tonight" is two and a half hours away.
  const small = now.getHours();
  if (
    result.start.tags().has("casualReference/tonight") &&
    small < 6 &&
    written * 60 + (start.get("minute") ?? 0) > small * 60 + now.getMinutes()
  )
    return;
  result.start.addTag(nextMorning);
  if (result.end) result.end.addTag(nextMorning);
}
const PLACES_IN_MONTH = [
  ["first", "1st"],
  ["second", "2nd"],
  ["third", "3rd"],
  ["fourth", "4th"],
];
const NIGHT = /\b(?:tonight|night|evening)\b/i;

const STREET =
  "(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|sq|square|pl|place|plaza|terrace|row|highway|hwy|broadway|parkway|pkwy)";
/** "at 5 Main St", "at 10 Downing Street". */
const ADDRESS = new RegExp(
  `^[ \\t]+(?:(?:[NSEW]|\\p{Lu}[\\p{L}.'’-]*|\\d{1,3}(?:st|nd|rd|th))[ \\t]+){0,3}${STREET}\\b`,
  "iu",
);
const PLAIN_NUMBER = /^(?:(?:at|from)\s*)?\d{1,2}\s*$/i;
const NOT_A_LABEL =
  /\b(?:at|from|by|until|till?|to|before|after|around|about|is|starts?|begins?|ends?|opens?|closes?|and|or|between)[ \t]+$/i;
const REAL_CLOCK = new RegExp(clockEnd, "i");
/** Whether a bare number is a room, a rank or a house, and not an hour. */
function countsSomething(
  text: string,
  { index, text: own, start, end }: ParsingResult,
  results: ParsingResult[],
): boolean {
  if (end || !start.isCertain("hour") || !PLAIN_NUMBER.test(own)) return false;
  const last = index + own.trimEnd().length;
  const after = text.slice(last, last + 80);
  if (ADDRESS.test(after)) return true;
  const sentence = (part: string) => part.split(/[.!?](?:\s|$)|\n/);
  if (/^at/i.test(own)) {
    // "5pm tomorrow at 10 Kingsway": another clock gives the time.
    const next = after.match(
      /^[ \t]+(\p{Lu}\p{Ll}[\p{L}'’-]*(?:[ \t]\p{Lu}[\p{L}'’-]*){0,3})/u,
    )?.[1];
    return (
      !!next &&
      !startsWithCity(next.split(/[ \t]/)) &&
      !DATE_WORD.test(next.split(/[ \t]/)[0]) &&
      !new RegExp(`^(?:US[ \\t])?(?:${usRegions})\\b`).test(next) &&
      REAL_CLOCK.test(
        `${sentence(text.slice(Math.max(0, index - 80), index)).at(-1)} | ${sentence(after)[0]}`,
      )
    );
  }
  const before = text.slice(Math.max(0, index - 20), index);
  if (!/\p{L}[ \t]+$/u.test(before) || NOT_A_LABEL.test(before)) return false;
  if (new RegExp(`\\b(?:${dateStart})[a-z]*[ \\t]+$`, "i").test(before))
    return false;
  const gap = after.match(/^[ \t]*,?[ \t]*/)![0].length;
  const dates = results.filter(
    (date) =>
      date.index + date.text.match(/^\s*/)![0].length === last + gap &&
      !date.start.isCertain("hour") &&
      (date.start.isCertain("day") || date.start.isCertain("weekday")),
  );
  if (!dates.length) return false;
  // "Top 10, Friday", and "Room 12 April 20 at 3pm" where the date has its clock.
  return (
    after[0] === "," ||
    dates.some((date) =>
      new RegExp(
        `^[ \\t]*,?[ \\t]*(?:(?:at|from|@)[ \\t]*)?(?:\\d{1,2}(?::\\d\\d|[ \\t]?[ap]\\.?m\\b)|noon\\b|midnight\\b)`,
        "i",
      ).test(text.slice(date.index + date.text.trimEnd().length)),
    )
  );
}

/** "Sat 9/1/2027": the weekday settles which number is the month. */
function orderByWeekday(text: string, result: ParsingResult) {
  const [first, second] = result.text.split(/[/.-]/).map(Number);
  if (first > 12 || second > 12 || first === second) return;
  const { start } = result;
  const after = result.index + result.text.length;
  const name =
    text
      .slice(Math.max(0, result.index - 14), result.index)
      .match(
        new RegExp(`\\b${dayName}\\.?,?[ \\t]*(?:the[ \\t])?$`, "i"),
      )?.[1] ??
    text
      .slice(after, after + 14)
      .match(new RegExp(`^[ \\t]?\\(${dayName}\\)`, "i"))?.[1];
  if (!name) return;
  const weekday = dayIndex(name);
  const [year, month, day] = dateParts.map((part) => start.get(part)!);
  const fits = (fields: { year: number; month: number; day: number }) =>
    Temporal.PlainDate.from(fields).dayOfWeek % 7 === weekday;
  if (fits({ year, month, day }) || !fits({ year, month: day, day: month }))
    return;
  start.assign("month", day);
  start.assign("day", month);
  return true;
}

function extend(parser: Chrono, preference: "mdy" | "dmy"): Chrono {
  // Chrono's day-first configuration declines "December 31", leaving its
  // month/year parser to claim December 2031 with a certain year. The setting
  // orders numeric dates only; a written month already identifies the day. Do
  // not decide from nearby clocks: the converter also reparses the date alone.
  const writtenDates = parser.parsers.filter(
    (candidate) => "shouldSkipYearLikeDate" in candidate,
  ) as unknown as WrittenDateParser[];
  if (writtenDates.length !== 1 || !writtenDates[0].innerExtract)
    throw new Error(
      "Chrono written date adapter requires review after dependency upgrade",
    );
  // Chrono.clone() shares parser instances; keep the override on our own copy.
  const writtenDate = Object.create(writtenDates[0], {
    shouldSkipYearLikeDate: { value: false },
  }) as WrittenDateParser;
  writtenDate.innerExtract = (context, match) =>
    dayBelongsElsewhere(context.text, match, preference)
      ? null
      : writtenDates[0].innerExtract.call(writtenDate, context, match);
  parser.parsers[parser.parsers.indexOf(writtenDates[0])] = writtenDate;
  // Chrono implies the year closest to the reference and then drops 29 February
  // when that year has none, before a range can supply its stated year.
  parser.refiners.unshift({
    refine: (_context, results) => {
      for (const { start } of results)
        if (isYearlessLeapDay(start)) {
          const year = start.get("year")!;
          start.imply(
            "year",
            [0, 1, -1, 2, -2, 3, -3, 4, -4]
              .map((offset) => year + offset)
              .find(isLeapYear)!,
          );
        }
      return results;
    },
  });
  // Annotate each parser-owned date before date/time and range merging. Chrono
  // swaps an impossible month; the saved preference is then not the used order.
  parser.refiners.unshift({
    refine: (context, results) => {
      for (const result of results) {
        if (!result.start.tags().has("parser/SlashDateFormatParser")) continue;
        const [first, second] = result.text.split(/[\/.-]/).map(Number);
        const other = preference === "mdy" ? "dmy" : "mdy";
        const order =
          first > 12
            ? "dmy"
            : second > 12
              ? "mdy"
              : orderByWeekday(context.text, result)
                ? other
                : preference;
        result.start.addTag(`parser/date-order/${order}`);
      }
      return results;
    },
  });
  // Both pinned English date/time passes accept a period and arbitrary
  // whitespace. Guard them before they destroy sentence/paragraph ownership.
  // Explicit connectors and the separate range merger retain native behavior.
  type DateTimeMerger = Refiner & {
    patternBetween: () => RegExp;
    shouldMergeResults: (
      between: string,
      from: ParsingResult,
      to: ParsingResult,
      context: ParsingContext,
    ) => boolean;
    mergeResults: (
      between: string,
      from: ParsingResult,
      to: ParsingResult,
    ) => ParsingResult;
  };
  const dateTime = parser.refiners.filter((refiner) => {
    const candidate = refiner as unknown as Partial<DateTimeMerger>;
    return (
      candidate.patternBetween?.().test(" at ") &&
      candidate.patternBetween().test(" on ") &&
      candidate.patternBetween().test(".\n\n") &&
      !candidate.patternBetween().test(" to ")
    );
  }) as unknown as DateTimeMerger[];
  if (
    dateTime.length !== 2 ||
    dateTime.some((r) => !r.shouldMergeResults || !r.mergeResults)
  )
    throw new Error(
      "Chrono date/time boundary adapter requires review after dependency upgrade",
    );
  for (const refiner of dateTime) {
    // Chrono.clone() copies arrays but shares their refiner instances. Keep
    // this adapter local to our parser rather than changing the English singleton.
    const adapter = Object.create(refiner) as DateTimeMerger;
    parser.refiners[parser.refiners.indexOf(refiner)] = adapter;
    const shouldMerge = refiner.shouldMergeResults.bind(refiner);
    const mergeDateTime = refiner.mergeResults.bind(refiner);
    adapter.mergeResults = (between, from, to) => {
      const result = mergeDateTime(between, from, to);
      const date = from.start.isOnlyDate() ? from : to;
      if (
        NIGHT.test(date.text) &&
        !date.end &&
        // "Movie night 12:00 Saturday" is at noon.
        (!/^\s*(?:night|evening)\s*$/i.test(date.text) ||
          (date === from ? to : from).start.isCertain("meridiem"))
      )
        settleNight(
          result,
          date === from ? to : from,
          date.reference.getDateWithAdjustedTimezone(),
        );
      // "10pm-3" ends at 3am, which the date does not change.
      const { end } = date === from ? to : from;
      if (result.end && end && !end.isCertain("meridiem"))
        result.end.imply("meridiem", end.get("hour")! < 12 ? 0 : 1);
      if (result.end && end && result.end.get("hour") !== end.get("hour"))
        result.end.assign("hour", end.get("hour")!);
      // Leave impossible dates such as 0/5 for Chrono's later validity filter.
      if (result.end && !date.end && result.start.isValidDate())
        rollOvernightEnd(result.start, result.end);
      return result;
    };
    const forwardDates = new WeakMap<ParsingContext, Set<ParsingResult>>();
    adapter.shouldMergeResults = (between, from, to, context) => {
      if (!shouldMerge(between, from, to, context)) return false;
      const separator = between.trim();
      // "Mon-Fri 9am, Sat 10am": the first clock already has its days.
      if (
        from.start.isOnlyTime() &&
        new RegExp(
          `${REPEATING}[^\\n\\d.!?]{0,40}\\n?[^\\n\\d.!?]{0,12}$`,
        ).test(context.text.slice(Math.max(0, from.index - 54), from.index))
      )
        return false;
      // A clock that ends its line does not take the date heading the next one:
      // "18:00 CEST\nJuly 22 - Qualifier 2; 18:00 CEST".
      if (
        from.start.isOnlyTime() &&
        to.start.isOnlyDate() &&
        /\n/.test(from.text.match(/\s*$/)![0] + between)
      ) {
        const { text } = context;
        const lineStart = text.lastIndexOf("\n", from.index - 1) + 1;
        const nextBreak = text.indexOf("\n", to.index);
        const nextLine = text.slice(
          to.index + to.text.trimEnd().length,
          nextBreak < 0 ? undefined : nextBreak,
        );
        if (
          CLOCK.test(nextLine) ||
          DATE_WORD.test(text.slice(lineStart, from.index)) ||
          (!to.start.isCertain("day") &&
            !nextLine.trim() &&
            nextBreak >= 0 &&
            CLOCK.test(text.slice(nextBreak).split(/\n[ \t]*\n/)[0]))
        )
          return false;
      }
      if (
        /^[-–]$/.test(separator) &&
        ((from.start.isOnlyDate() &&
          to.start.tags().has("chronoshift/rescued-range-end")) ||
          (from.start.tags().has("chronoshift/date-range-boundary") &&
            to.start.isOnlyDate()) ||
          (from.start.isOnlyTime() && forwardDates.get(context)?.has(to)))
      )
        return false;
      // A written date's own match can already include the blank line.
      const trailing = from.text.match(/\s*$/)![0];
      const paragraphBreak = /\n\s*\n/.test(trailing + between);
      // A standalone date heading may deliberately precede a blank separator.
      // Keep its existing merge/span/disclosure; this adds no new context grammar.
      const heading =
        from.start.isOnlyDate() &&
        /^\s*(?:#{1,6}\s+)?$/.test(
          context.text.slice(
            context.text.lastIndexOf("\n", from.index - 1) + 1,
            from.index,
          ),
        );
      // Chrono includes these explicit connectors inside the time match, so
      // they may not appear in the separator passed to this refiner.
      const timeConnector =
        from.start.isOnlyDate() && /^(?:at|from)\s/i.test(to.text);
      const unrelated =
        separator === "." ||
        (paragraphBreak && !separator && !heading && !timeConnector);
      if (!unrelated) return true;
      // The converter must also decline the preceding date as message context,
      // including when a sentence is followed directly by a numeric clock.
      // result/* tags survive the existing range adapter's component clones.
      if (to.start.isOnlyTime()) to.start.addTag(unrelatedDateBoundary);
      return false;
    };
    adapter.refine = (context, results) => {
      const owned = new Set<ParsingResult>();
      forwardDates.set(context, owned);
      for (let index = 0; index < results.length - 1; index++) {
        const date = results[index],
          clock = results[index + 1];
        if (
          date.start.isOnlyDate() &&
          clock.start.isOnlyTime() &&
          adapter.shouldMergeResults(
            context.text.slice(date.index + date.text.length, clock.index),
            date,
            clock,
            context,
          )
        )
          owned.add(date);
      }
      // Resolve a written date with its own following clock before a preceding
      // clock can consume that date across a range separator.
      try {
        return refiner.refine.call(adapter, context, results);
      } finally {
        forwardDates.delete(context);
      }
    };
  }
  // "2 hours after 3pm EST" counts from the written clock, in its own timezone.
  // Chrono gives the answer on the device's clock instead.
  const counted = parser.refiners.filter((refiner) => {
    const candidate = refiner as unknown as Partial<DateTimeMerger>;
    return (
      candidate.patternBetween?.().test(" ") &&
      !candidate.patternBetween().test(" at ") &&
      !candidate.patternBetween().test(" to ")
    );
  }) as unknown as DateTimeMerger[];
  if (counted.length !== 1 || !counted[0].mergeResults)
    throw new Error(
      "Chrono relative time adapter requires review after dependency upgrade",
    );
  const counter = Object.create(counted[0]) as DateTimeMerger;
  parser.refiners[parser.refiners.indexOf(counted[0] as unknown as Refiner)] =
    counter as unknown as Refiner;
  counter.mergeResults = (between, from, to) => {
    const result = counted[0].mergeResults(between, from, to);
    if (
      !to.start.isCertain("hour") ||
      to.start.tags().has("casualReference/now") ||
      !result.start.tags().has("result/relativeDateAndTime")
    )
      return result;
    const at = (
      part: "year" | "month" | "day" | "hour" | "minute" | "second",
    ) => to.start.get(part) ?? 0;
    const written = Temporal.PlainDateTime.from({
      year: at("year"),
      month: at("month"),
      day: at("day"),
      hour: at("hour"),
      minute: at("minute"),
      second: at("second"),
    });
    // Measured in mid-January, when no device changes its clocks.
    const still = to.clone();
    still.start.assign("year", 2001);
    still.start.assign("month", 1);
    still.start.assign("day", 15);
    const after = counted[0].mergeResults(between, from, still);
    const moved = written.add({
      milliseconds: after.start.date().getTime() - still.start.date().getTime(),
    });
    const components = to.start.clone();
    for (const part of ["hour", "minute", "second"] as const)
      components.assign(part, moved[part]);
    components.assign("meridiem", moved.hour < 12 ? 0 : 1);
    if (!moved.toPlainDate().equals(written.toPlainDate())) {
      for (const part of ["year", "month", "day"] as const)
        components.assign(part, moved[part]);
      components.assign("weekday", moved.dayOfWeek % 7);
      if (!to.start.isCertain("day")) components.addTag("result/relativeDate");
    }
    result.start = components;
    return result;
  };
  // Chrono's range merger sorts endpoints by instant. Our contract preserves
  // textual clock/zone identity, and treats a lower end clock as overnight.
  // Locate the pinned English merger by its behavior, not a minified class name.
  const range = parser.refiners.find((refiner) => {
    const candidate = refiner as unknown as { patternBetween?: () => RegExp };
    return (
      candidate.patternBetween?.().test(" to ") &&
      !candidate.patternBetween().test(" at ")
    );
  }) as unknown as {
    mergeResults: (
      between: string,
      from: ParsingResult,
      to: ParsingResult,
    ) => ParsingResult;
  };
  if (!range?.mergeResults)
    throw new Error(
      "Chrono range adapter requires review after dependency upgrade",
    );
  const merge = range.mergeResults.bind(range);
  const mergeRange: typeof merge = (between, from, to) => {
    if (!from.start.isCertain("hour") || !to.start.isCertain("hour"))
      return merge(between, from, to);
    const result = from.clone();
    result.end = to.start.clone();
    // Chrono's clone drops tags. Preserve relative-date provenance before
    // recording which date components the range inherits from either side.
    result.start.addTags(
      [...from.start.tags()].filter(
        (tag) =>
          !tag.startsWith("chronoshift/") ||
          tag.startsWith("chronoshift/iso-offset:"),
      ),
    );
    result.end.addTags(
      [...to.start.tags()].filter(
        (tag) =>
          !tag.startsWith("chronoshift/") ||
          tag.startsWith("chronoshift/iso-offset:"),
      ),
    );
    // "Noon-2pm PT Friday" is on Friday, and "noon to midnight
    // Friday" ends with that day.
    const endNamesDay =
      result.end.isCertain("weekday") &&
      !result.start.isCertain("weekday") &&
      // "9am to Friday 5pm" starts today, and so does "PDT 3pm to JST noon
      // Friday", where spaces stand for a timezone that the end has of its own.
      /^\W*(?:at[ \t]+)?(?:\d|noon|midnight)/i.test(to.text) &&
      !/[ \t]{3}/.test(between + to.text) &&
      ![...from.start.tags()].some((tag) =>
        /^casualReference\/(?!noon|midnight|morning|afternoon|evening)/.test(
          tag,
        ),
      );
    if (endNamesDay) {
      for (const part of dateParts)
        result.start.imply(part, result.end.get(part)!);
      result.start.assign("weekday", result.end.get("weekday")!);
      result.end.delete(["weekday"]);
    }
    endWithinHalfDay(`${from.text} ${to.text}`, result.start, result.end);
    let startReference = referenceDateParts(from.start);
    let endReference = referenceDateParts(to.start);
    const clock = (c: typeof result.start) =>
      ((c.get("hour") || 0) * 3600 +
        (endsItsDate(c) ? 24 * 3600 : 0) +
        (c.get("minute") || 0) * 60 +
        (c.get("second") || 0)) *
        1000 +
      (c.get("millisecond") || 0);
    const dateOf = (c: typeof result.start) =>
      Temporal.PlainDate.from({
        year: c.get("year")!,
        month: c.get("month")!,
        day: c.get("day")!,
      });
    const implyDate = (
      c: typeof result.start,
      date: TemporalTypes.PlainDate,
    ) => {
      c.imply("year", date.year);
      c.imply("month", date.month);
      c.imply("day", date.day);
    };
    if (!result.start.isCertain("day") && result.end.isCertain("day")) {
      let date = dateOf(result.end);
      // "Midnight to 2am tonight": the start is in the same night.
      const starts = result.start.get("hour")!;
      if (endsItsDate(result.end) && starts <= result.end.get("hour")!)
        result.start.addTag(nextMorning);
      if (clock(result.start) > clock(result.end))
        date = date.subtract({ days: 1 });
      implyDate(result.start, date);
      startReference = { ...endReference };
    } else if (
      !result.start.isCertain("year") &&
      result.end.isCertain("year")
    ) {
      result.start.imply("year", result.end.get("year")!);
      startReference.year = endReference.year;
      if (
        Temporal.PlainDate.compare(dateOf(result.start), dateOf(result.end)) > 0
      )
        result.start.imply("year", result.end.get("year")! - 1);
    }
    if (!result.end.isCertain("day")) {
      let date = dateOf(result.start);
      // "Midnight tonight to 2am": the end is in the same night.
      if (endsItsDate(result.start) && !result.end.isCertain("weekday"))
        result.end.addTag(nextMorning);
      const weekday = result.end.get("weekday");
      const starts = result.start.isCertain("weekday")
        ? result.start.get("weekday")
        : undefined;
      if (result.end.isCertain("weekday") && weekday !== starts)
        // "Tuesday 9am to Thursday 5pm" ends on the Thursday after its start.
        date = date.add({
          days: (weekday! - (date.dayOfWeek % 7) + 7) % 7,
        });
      else if (
        clock(result.end) < clock(result.start) ||
        // "Noon to noon Saturday" is a whole day.
        (endNamesDay &&
          clock(result.end) === clock(result.start) &&
          // Two timezones put the same clock at two times.
          /(?:noon|midnight|\d|[ap]\.?m\.?)\s*$/i.test(from.text) &&
          (result.start.get("timezoneOffset") ??
            result.end.get("timezoneOffset")) ===
            result.end.get("timezoneOffset"))
      )
        date = date.add({ days: 1 });
      implyDate(result.end, date);
      endReference = { ...startReference };
    } else if (!result.end.isCertain("year")) {
      result.end.imply("year", result.start.get("year")!);
      endReference.year = startReference.year;
      if (
        Temporal.PlainDate.compare(dateOf(result.end), dateOf(result.start)) < 0
      )
        result.end.imply("year", result.start.get("year")! + 1);
    }
    for (const [components, reference] of [
      [result.start, startReference],
      [result.end, endReference],
    ] as const) {
      components.addTag("chronoshift/resolved-date");
      for (const part of dateParts)
        if (reference[part]) components.addTag(`chronoshift/reference-${part}`);
    }
    result.end.addTag(`chronoshift/endpoint-index:${to.index}`);
    result.text = from.text + between + to.text;
    return result;
  };
  range.mergeResults = (between, from, to) => {
    followLeapDay(from, to);
    const result = mergeRange(between, from, to);
    // Either merge can copy a day or year that does not exist beside what the
    // other endpoint states, such as 31 April in "April to May 31".
    const impossible = [result.start, result.end].filter(
      (endpoint) => endpoint && !endpoint.isValidDate(),
    ) as (typeof result.start)[];
    for (const endpoint of impossible)
      if (!endpoint.isCertain("day")) endpoint.imply("day", 1);
    // Keep only the other endpoint, as when Chrono drops an impossible date.
    if (impossible.some((endpoint) => endpoint.isCertain("day")))
      return isYearlessLeapDay(from.start) || !from.start.isValidDate()
        ? to
        : from;
    return result;
  };
  // Chrono takes the word "at" for Atlantic Time, which ends a time before the
  // clock that follows. Only the capitals name the timezone.
  const abbreviation = parser.refiners.filter((refiner) => {
    const context = new ParsingContext(
      "3pm AT",
      { instant: new Date("2026-04-06T12:00:00Z"), timezone: 0 },
      { timezones: { AT: 0 } },
    );
    const result = context.createParsingResult(0, "3pm", {
      hour: 15,
      minute: 0,
    });
    return refiner.refine(context, [result])[0]?.text === "3pm AT";
  });
  if (abbreviation.length !== 1)
    throw new Error(
      "Chrono timezone abbreviation adapter requires dependency review",
    );
  parser.refiners[parser.refiners.indexOf(abbreviation[0])] = {
    refine: (context, results) => {
      abbreviation[0].refine(
        context,
        results.filter(
          ({ index, text }) =>
            !/^\s*,?\s*\(?(?:at|At|aT)\b/.test(
              context.text.slice(index + text.length),
            ),
        ),
      );
      return results;
    },
  };
  // Drop numbers that are no clock before they can take the date beside them,
  // and "30 April 20" from "15:30 April 20".
  parser.refiners.unshift({
    refine: (context, results) => {
      for (const { text, start, end } of results) {
        if (end) endWithinHalfDay(text, start, end);
        if (end?.get("hour") === 24 && !end.get("minute")) {
          end.assign("hour", 0);
          end.assign("meridiem", 0);
          if (start.isValidDate()) rollOvernightEnd(start, end);
        }
      }
      return results.filter(
        (result) =>
          !(
            /^\d/.test(result.text) &&
            !result.start.isCertain("hour") &&
            /\d[:.]$/.test(
              context.text.slice(Math.max(0, result.index - 2), result.index),
            )
          ) &&
          // "The raid is now at 3pm" gives one time.
          !(
            result.start.tags().has("casualReference/now") &&
            /^[ \t]+(?:at|from)[ \t]+(?:\d|noon\b|midnight\b)/i.test(
              context.text.slice(result.index + result.text.length),
            )
          ) &&
          !countsSomething(context.text, result, results),
      );
    },
  });
  // Bounded extensions cover audited shorthand without treating room numbers
  // or prices as times. Native Chrono refiners still merge dates and zones.
  // Like an undated 00:00 clock, midnight uses the source reference date.
  // Explicit today/tomorrow/date context and overnight ranges still bind via
  // the normal date/range refiners; do not silently choose the coming midnight.
  parser.refiners.unshift({
    refine: (context, results) => {
      const reference = context.createParsingComponents({});
      for (const result of results) {
        for (const components of [result.start, result.end])
          if (
            components?.tags().has("parser/ISOFormatParser") &&
            components.isCertain("timezoneOffset")
          )
            components.addTag(
              `chronoshift/iso-offset:${components.get("timezoneOffset")}`,
            );
        if (result.end) {
          const separator = result.text.match(
            /\b(?:to|until|through|till|and)\b\s*|[-–~〜?]\s*/i,
          );
          if (separator) {
            const endIndex =
              result.index + separator.index! + separator[0].length;
            const completeStart = results.some(
              (date) =>
                date !== result &&
                date.start.isCertain("day") &&
                (!date.start.isCertain("hour") ||
                  date.start.tags().has("parser/ISOFormatParser")) &&
                date.index < result.index &&
                date.index + date.text.length > result.index &&
                date.index + date.text.length <= endIndex,
            );
            // Preserve a complete date or ISO timestamp overlapping a partial
            // start clock. Otherwise overlap removal can discard its end clock.
            if (result.start.isCertain("hour") && completeStart) {
              const resultEnd = result.index + result.text.length;
              const tags = [...result.end.tags()];
              result.start = result.end.clone();
              result.start.addTags(tags);
              result.start.addTag("chronoshift/rescued-range-end");
              result.end = undefined;
              result.index = endIndex;
              result.text = context.text.slice(endIndex, resultEnd);
              for (const part of dateParts)
                if (!result.start.isCertain(part))
                  result.start.imply(part, reference.get(part)!);
              continue;
            }
            // A masked prefix can expose a written date's leading day to the
            // clock-range parser ("3pm to 10 April"). Keep the independent
            // date parser's span before overlap removal; later date/time and
            // range refiners can then merge the complete endpoints.
            if (
              results.some(
                (date) =>
                  date !== result &&
                  date.index === endIndex &&
                  date.start.isCertain("day") &&
                  date.text.length >
                    result.index + result.text.length - endIndex,
              )
            ) {
              result.text = result.text.slice(0, separator.index).trimEnd();
              result.end = undefined;
              result.start.addTag("chronoshift/date-range-boundary");
            } else if (result.start.isCertain("hour"))
              result.end.addTag(`chronoshift/endpoint-index:${endIndex}`);
          }
        }
        for (const components of [result.start, result.end])
          if (
            components?.tags().has("casualReference/midnight") &&
            !components.isCertain("day")
          )
            for (const part of dateParts)
              components.imply(part, reference.get(part)!);
      }
      return results;
    },
  });
  const offsetRefiners = parser.refiners.filter((refiner) => {
    const context = new ParsingContext("3pm-10", {
      instant: new Date("2026-04-06T12:00:00Z"),
      timezone: 0,
    });
    const result = context.createParsingResult(0, "3pm", {
      hour: 15,
      minute: 0,
    });
    const refined = refiner.refine(context, [result]);
    return (
      refined.length === 1 &&
      refined[0].text === "3pm-10" &&
      refined[0].start.isCertain("timezoneOffset") &&
      refined[0].start.get("timezoneOffset") === -600
    );
  });
  if (offsetRefiners.length !== 1)
    throw new Error(
      "Chrono offset boundary adapter requires dependency review",
    );
  const offsetRefiner = offsetRefiners[0];
  parser.refiners[parser.refiners.indexOf(offsetRefiner)] = {
    refine: (context, results) => {
      // A complete written date owns the digits after this separator. Native
      // offset extraction must not reinterpret its compact '-10' as -10:00.
      offsetRefiner.refine(
        context,
        results.filter(
          (result) =>
            !result.start.tags().has("chronoshift/date-range-boundary"),
        ),
      );
      return results;
    },
  };
  parser.parsers.unshift({
    pattern: () =>
      new RegExp(
        `\\b([01]\\d|2[0-3])([0-5]\\d)\\s*(?:hours\\b|Zulu\\b|(?=(?:${abbreviations})\\b))`,
        "i",
      ),
    extract: (_context, match) => ({
      hour: +match[1],
      minute: +match[2],
      second: 0,
    }),
  });
  parser.parsers.unshift({
    pattern: () => /\b(1[0-2]|[1-9])([ap])\b(?=\s+[A-Z]{2,5}\b)/i,
    extract: (_context, m) => ({
      hour: (+m[1] % 12) + (m[2].toLowerCase() === "p" ? 12 : 0),
      minute: 0,
      second: 0,
      meridiem: m[2].toLowerCase() === "p" ? 1 : 0,
    }),
  });
  parser.parsers.unshift({
    pattern: () =>
      /\bbetween\s+(1[0-2]|[1-9])(?::([0-5]\d))?\s+and\s+(1[0-2]|[1-9])(?::([0-5]\d))?\s*([ap])m\b/i,
    extract: (context, m) => {
      const pm = m[5].toLowerCase() === "p" ? 12 : 0;
      const minutes = (hour: string, minute = "0") =>
        (+hour % 12) * 60 + +minute;
      // "Between 10 and 2pm" starts in the other half of the day.
      const crosses = minutes(m[1], m[2]) > minutes(m[3], m[4]);
      const start = crosses ? 12 - pm : pm;
      const result = context.createParsingResult(
        m.index!,
        m[0],
        {
          hour: (+m[1] % 12) + start,
          minute: +(m[2] || 0),
          meridiem: start ? 1 : 0,
        },
        { hour: (+m[3] % 12) + pm, minute: +(m[4] || 0), meridiem: pm ? 1 : 0 },
      );
      if (crosses && !pm) {
        const next = dateOf(result.start).add({ days: 1 });
        for (const part of dateParts) result.end!.imply(part, next[part]);
      }
      return result;
    },
  });
  parser.refiners.push({
    refine: (context, results) =>
      results.flatMap((result) => {
        if (!result.end?.isCertain("hour") || result.start.isCertain("hour"))
          return [result];
        // Numeric start dates contain their own separators. Search only after
        // that complete date so the end retains its written clock and span.
        const startDateLength =
          result.text.match(
            /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|^\d{1,2}[-/.]\d{1,2}(?:[-/.]\d{2,4})?\b/,
          )?.[0].length ?? 0;
        const separator = result.text
          .slice(startDateLength)
          .match(/\b(?:to|until|through|till|and)\b\s*|[-–~]\s*/i);
        if (!separator) return [result];
        const separatorIndex = startDateLength + separator.index!;
        // A native date range can attach a clock only to its final date.
        // Keep that explicitly parsed time without inventing a start clock.
        const end = result.clone();
        end.start = result.end.clone();
        end.start.addTags([...result.end.tags()]);
        end.end = undefined;
        end.index = result.index + separatorIndex + separator[0].length;
        end.text = context.text.slice(
          end.index,
          result.index + result.text.length,
        );
        result.text = result.text.slice(0, separatorIndex).trimEnd();
        result.end = undefined;
        return [result, end];
      }),
  });
  parser.refiners.push({
    refine: (context, results) => {
      const consumed = new Set<number>();
      return results.flatMap((result, index) => {
        if (consumed.has(index)) return [];
        const date = results[index + 1];
        const endpointTag = [...(result.end?.tags() ?? [])].find((tag) =>
          tag.startsWith("chronoshift/endpoint-index:"),
        );
        const connector = date
          ? context.text.slice(result.index + result.text.length, date.index)
          : "";
        if (
          !result.end ||
          !result.start.isCertain("hour") ||
          !result.end.isCertain("hour") ||
          !date?.start.isOnlyDate() ||
          date.end ||
          !endpointTag ||
          !(
            /^[ \t]+on[ \t]+$/i.test(connector) ||
            (/^[ \t]+$/.test(connector) && /^on[ \t]+/i.test(date.text))
          )
        )
          return [result];
        // Resolve date/time ownership first. A date with its own clock is no
        // longer date-only here, and compact hyphens retain range ownership
        // through native offset extraction.
        const endIndex = +endpointTag.split(":")[1];
        const start = result.clone();
        start.start.addTags([...result.start.tags()]);
        start.end = undefined;
        start.text = result.text
          .slice(0, endIndex - result.index)
          .replace(/(?:to|until|through|till|and|[-–~])\s*$/i, "")
          .trimEnd();
        const end = result.clone();
        end.start = result.end.clone();
        end.start.addTags(
          [...result.end.tags()].filter(
            (tag) =>
              !tag.startsWith("chronoshift/") ||
              tag.startsWith("chronoshift/iso-offset:"),
          ),
        );
        end.start.addTags([...date.start.tags()]);
        for (const part of dateParts) {
          end.start.delete([part]);
          if (date.start.isCertain(part))
            end.start.assign(part, date.start.get(part)!);
          else end.start.imply(part, date.start.get(part)!);
        }
        end.end = undefined;
        end.index = endIndex;
        end.text = context.text.slice(endIndex, date.index + date.text.length);
        consumed.add(index + 1);
        return [
          range.mergeResults(
            context.text.slice(start.index + start.text.length, endIndex),
            start,
            end,
          ),
        ];
      });
    },
  });
  // "First Monday of May", "last Friday in June 2027".
  parser.parsers.push({
    pattern: () =>
      new RegExp(
        `(?<!\\b(?:every|each)[ \\t](?:the[ \\t])?)\\b(?:the[ \\t]+)?(${PLACES_IN_MONTH.flat().join("|")}|last)[ \\t]+${dayName}[ \\t]+(?:of|in)[ \\t]+(${monthSpellings})\\b(?:,?[ \\t]+(20\\d\\d)\\b)?`,
        "i",
      ),
    extract: (context, match) => {
      const components = context.createParsingComponents({});
      const today = dateOf(components);
      const place = match[1].toLowerCase();
      const month =
        monthStart.split("|").indexOf(match[3].slice(0, 3).toLowerCase()) + 1;
      const weekday = dayIndex(match[2]);
      const inYear = (year: number) => {
        const first = Temporal.PlainDate.from({ year, month, day: 1 });
        const start = first.add({
          days: (weekday - (first.dayOfWeek % 7) + 7) % 7,
        });
        if (place !== "last")
          return start.add({
            weeks: PLACES_IN_MONTH.findIndex((names) => names.includes(place)),
          });
        const fifth = start.add({ weeks: 4 });
        return fifth.month === month ? fifth : start.add({ weeks: 3 });
      };
      let date = inYear(match[4] ? +match[4] : today.year);
      if (!match[4] && date.until(today).days > 31)
        date = inYear(today.year + 1);
      components.assign("day", date.day);
      components.assign("month", date.month);
      if (match[4]) components.assign("year", date.year);
      else components.imply("year", date.year);
      return components;
    },
  });
  // "24:00" ends the date it is written with.
  parser.parsers.unshift({
    pattern: () =>
      /(?<![\d:.+-])(?:\bat[ \t]+)?(?<![\d:.+-])24:00(?::00)?(?![\d:]|[ \t]*(?:h(?:ou)?rs?|left|remaining)\b)/,
    extract: (context) =>
      context
        .createParsingComponents({ hour: 0, minute: 0, meridiem: 0 })
        .addTag(nextMorning),
  });
  // "14:00 UTC on the 26th", "Tue 14th after 15:00": a day without its month is
  // the coming one, or the nearest that falls on the stated weekday.
  parser.parsers.push({
    pattern: () =>
      new RegExp(
        // "20th at 3pm" needs its clock beside it: "the 5th floor" is no day.
        `(?<![\\w-])(?:(?:on[ \\t]+)?${dayName},?[ \\t]+(?:the[ \\t]+)?|on[ \\t]+the[ \\t]+|the[ \\t]+(?=\\d{1,2}[a-z]{2}${BARE_DAY_ENDS})|(?:on[ \\t]+|(?<=(?:^|[\\n,;:(]|\\b(?:by|until|till|before|after|from|for))[ \\t]*))(?=\\d{1,2}[a-z]{2},?[ \\t]+(?:at[ \\t]+|from[ \\t]+|@[ \\t]*)?(?:\\d{1,2}(?::\\d\\d|[ \\t]?[ap]\\.?m\\b)|noon\\b|midnight\\b))|(?<=${clockEnd}(?:[ \\t]*(?:\\(?(?:${abbreviations})\\)?|${offset}))?,?[ \\t]+))(\\d{1,2})(?:st|nd|rd|th)\\b(?=${DAY_OF_MONTH_ENDS})`,
        "i",
      ),
    extract: (context, match) => {
      const components = context.createParsingComponents({});
      const today = Temporal.PlainDate.from({
        year: components.get("year")!,
        month: components.get("month")!,
        day: components.get("day")!,
      });
      const day = +match[2];
      const weekday = match[1] ? dayIndex(match[1].toLowerCase()) : undefined;
      const first = today.with({ day: 1 });
      const date = [0, 1, -1, 2, -2, 3]
        .map((months) => first.add({ months }))
        .filter((start) => day >= 1 && day <= start.daysInMonth)
        .map((start) => start.with({ day }))
        .find((candidate) =>
          weekday === undefined
            ? Temporal.PlainDate.compare(candidate, today) >= 0
            : candidate.dayOfWeek % 7 === weekday,
        );
      if (!date) return null;
      components.assign("day", date.day);
      components.imply("month", date.month);
      components.imply("year", date.year);
      return components;
    },
  });
  // "May 10, 2026: 3pm, ends on the 12th" stays in the month already written.
  parser.refiners.push({
    refine: (context, results) => {
      const reference = context.createParsingComponents({}).date().getTime();
      let written:
        | { recent: boolean; end: number; date: TemporalTypes.PlainDate }
        | undefined;
      for (const { index, text, start } of results) {
        if (
          written &&
          start.isCertain("day") &&
          !start.isCertain("month") &&
          !start.isCertain("weekday") &&
          !/\n[ \t]*\n/.test(context.text.slice(written.end, index)) &&
          // "Born May 1, 1990. Meet on the 10th" is about the coming 10th.
          (written.recent ||
            !/[.!?]\s/.test(context.text.slice(written.end, index)))
        ) {
          const day = start.get("day")!;
          const first = written.date.with({ day: 1 });
          const date = [0, 1, 2]
            .map((months) => first.add({ months }))
            .filter((month) => day <= month.daysInMonth)
            .map((month) => month.with({ day }))
            .find(
              (next) => Temporal.PlainDate.compare(next, written!.date) >= 0,
            );
          if (date)
            for (const part of ["month", "year"] as const)
              start.imply(part, date[part]);
        }
        if (start.isCertain("day") && start.isCertain("month"))
          written = {
            recent: start.date().getTime() > reference - 31 * 864e5,
            end: index + text.length,
            date: Temporal.PlainDate.from({
              year: start.get("year")!,
              month: start.get("month")!,
              day: start.get("day")!,
            }),
          };
      }
      return results;
    },
  });
  // Chrono takes the year nearest to the reference date. When the stated weekday
  // rules that year out and fits the next one, the writer means the next one. An
  // earlier year is not assumed: the weekday may be a slip in a current message.
  parser.refiners.push({
    refine: (context, results) => {
      const reference = context.createParsingComponents({}).date().getTime();
      for (const { start, end } of results) {
        // "Thu Dec 23" on Wednesday the 23rd is a slip, not next year.
        if (Math.abs(start.date().getTime() - reference) < 31 * 864e5) continue;
        let moved = false;
        for (const c of [start, end]) {
          if (!c || c.isCertain("year") || !c.isCertain("month")) continue;
          const year = c.get("year")!;
          if (c.isCertain("day") && c.isCertain("weekday")) {
            const [month, day] = [c.get("month")!, c.get("day")!];
            const fits = (candidate: number) =>
              Temporal.PlainDate.from({ year: candidate, month, day })
                .dayOfWeek %
                7 ===
              c.get("weekday");
            if ((month === 2 && day === 29) || fits(year) || !fits(year + 1))
              continue;
            if (c === start) moved = true;
            c.imply("year", year + 1);
          } else if (c === end && moved) c.imply("year", year + 1);
        }
      }
      return results;
    },
  });
  // A date with no year is the coming one. A date within the last month may be
  // news, and so is every date of that year in the same message.
  parser.refiners.push({
    refine: (context, results) => {
      const today = dateOf(context.createParsingComponents({}));
      const age = (c: ParsedComponents) => dateOf(c).until(today).days;
      const dated = results.filter(
        ({ start }) => start.isCertain("month") && start.isCertain("day"),
      );
      const stale = ({ index, text, start, end }: ParsingResult) =>
        !start.isCertain("year") &&
        !end?.isCertain("year") &&
        !start.isCertain("weekday") &&
        !isYearlessLeapDay(start) &&
        age(end ?? start) > 31 &&
        // "Posted November 2025. Webinar Dec 15" is about that year.
        !new RegExp(`\\b${start.get("year")}\\b`).test(context.text) &&
        // "Jan 9 (Fri)", "January 5 / Monday 3pm": the weekday settles the year.
        weekdayBeside(
          context.text.slice(Math.max(0, index - 20), index),
          text,
          context.text.slice(index + text.length),
        ) !==
          dateOf(start).dayOfWeek % 7;
      if (dated.some(({ start }) => start.isCertain("year") && age(start) > 0))
        return results;
      const moving = new Set(dated.filter(stale));
      // Dates of one year, or within a month of each other, stay together.
      for (let settled = false; !settled;) {
        settled = true;
        const current = dated.filter((result) => !moving.has(result));
        const years = new Set(current.map(({ start }) => start.get("year")));
        const last = current.reduce(
          (days, { start }) => Math.max(days, age(start)),
          0,
        );
        for (const result of moving)
          if (
            years.has(result.start.get("year")) ||
            (current.length && age(result.start) - last <= 31)
          ) {
            moving.delete(result);
            settled = false;
          }
      }
      for (const { start, end } of moving)
        for (const c of [start, end])
          if (c) c.imply("year", c.get("year")! + 1);
      return results;
    },
  });
  // A weekday on its own is today or the coming one, and keeps its place beside
  // the one before it: "Friday, Saturday", "Sunday 8pm ET / Monday 9am JST".
  parser.refiners.push({
    refine: (context, results) => {
      const today = dateOf(context.createParsingComponents({}));
      const bare = ({ start, end }: ParsingResult) =>
        start.isCertain("weekday") &&
        !start.isCertain("day") &&
        !end?.isCertain("day");
      let previous:
        | {
            end: number;
            date: TemporalTypes.PlainDate;
            last: boolean;
            row: boolean;
          }
        | undefined;
      results.forEach((result, i) => {
        const { index, text, start, end } = result;
        const after = index + text.length;
        if (!bare(result)) return;
        const own = dateOf(start);
        // A row of a schedule: "Friday: 3pm, 5pm / Monday: 3pm".
        const row = /(?:^|\n)[^\p{L}\d\n]*$/u.test(
          context.text.slice(Math.max(0, index - 10), index),
        );
        const named = text
          .match(/\b(?:this|next|coming|last|past|previous)\b/i)?.[0]
          .toLowerCase();
        const last = /^(?:last|past|previous)$/.test(named ?? "");
        if (named) {
          previous = { end: after, date: own, last, row };
          return;
        }
        const coming = own.until(today).days > 0 ? 7 : 0;
        let days = coming;
        let place: WeekdayPlace | undefined;
        // "Friday 3pm, April 3" is that Friday.
        const beside = [results[i + 1], results[i - 1]].find(
          (other) =>
            other?.start.isCertain("day") &&
            !(other.start.isCertain("hour") && start.isCertain("hour")) &&
            dateOf(other.start).dayOfWeek === own.dayOfWeek &&
            /^[ \t,(–-]*$/.test(
              other.index > index
                ? context.text.slice(after, other.index)
                : context.text.slice(other.index + other.text.length, index),
            ),
        );
        const gap =
          previous &&
          context.text.slice(previous.end, index) + text.match(/^\W*/)![0];
        if (beside) place = { date: dateOf(beside.start) };
        else if (
          /^(?:[ \t]+in[ \t]+\p{Lu}[\p{L} ]{1,20})?[ \t,(]*(?:yesterday|last week)\b/iu.test(
            context.text.slice(after),
          )
        )
          place = { nearest: true };
        else if (previous && !/[.!?]\s|\n[ \t]*\n/.test(gap!)) {
          const apart = (own.dayOfWeek - previous.date.dayOfWeek + 7) % 7;
          const listed =
            (row && previous.row) ||
            /^[ \t]*(?:[,&/]|and\b|or\b|\n)[ \t]*$/i.test(gap!);
          // After "last Friday", a Sunday is the nearest one.
          if (previous.last) place = { nearest: true };
          // Two names for one moment may run backwards over midnight.
          else if (apart === 6 && /[/|=(~]/.test(gap!)) place = { after: -1 };
          else if (apart < (listed ? 4 : 2)) place = { after: apart };
        }
        if (place && "date" in place) days = own.until(place.date).days;
        else if (place && "after" in place)
          days = own.until(previous!.date.add({ days: place.after })).days;
        else if (place) days = 0;
        for (const c of [start, end]) {
          if (!c) continue;
          const next = dateOf(c).add({ days });
          for (const part of dateParts) c.imply(part, next[part]);
          if (place) weekdayPlaces.set(c, place);
        }
        previous = {
          end: after,
          date: dateOf(start),
          last: !!previous?.last && !!place,
          row,
        };
      });
      return results;
    },
  });
  // A bare "2 – 1" is a score. A range of hours needs a word, a date or a zone.
  parser.refiners.push({
    refine: (context, results) =>
      results.filter(
        (result) =>
          !/^\d{1,2}[ \t]*[-–—][ \t]*\d{1,2}$/.test(result.text) ||
          !/[\p{L})][ \t]+$/u.test(context.text.slice(0, result.index)) ||
          !/^[ \t]+\p{Lu}\p{Ll}/u.test(
            context.text.slice(result.index + result.text.length),
          ) ||
          isHours(
            context.text.slice(0, result.index),
            result.text,
            context.text.slice(result.index + result.text.length),
          ) ||
          SCORE_CUE.test(context.text.slice(0, result.index)),
      ),
  });
  // "9:00 - 5:00 pm" starts in the morning: Chrono copies the pm to its start,
  // which would make it twenty hours long.
  parser.refiners.push({
    refine: (_context, results) => {
      for (const { text, start, end } of results) {
        const hour = start.get("hour")!;
        if (
          !end?.isCertain("meridiem") ||
          start.isCertain("meridiem") ||
          !/(?<![\d:.])(?:0?[1-9]|1[0-2])(?:[:.][0-5]\d){0,2}[ \t]*(?:-|–|—|to|until|till|through|and)[ \t]*\d{1,2}(?:[:.][0-5]\d){0,2}[ \t]*[ap]\.?m/i.test(
            text,
          )
        )
          continue;
        const minutes = (c: ParsedComponents) =>
          c.get("hour")! * 60 + (c.get("minute") ?? 0);
        const day = 24 * 60;
        const length = (minutes(end) - minutes(start) + day) % day;
        const flips = length === 0 || length > day / 2;
        if (flips) start.assign("hour", (hour + 12) % 24);
        // An evening start keeps the end on the next morning.
        const overnight = minutes(end) <= minutes(start);
        if (!flips && !overnight) continue;
        const date = dateOf(start).add({ days: overnight ? 1 : 0 });
        for (const part of dateParts)
          if (end.isCertain(part)) end.assign(part, date[part]);
          else end.imply(part, date[part]);
      }
      return results;
    },
  });
  // Chrono reads "12:05–12:55am" as noon first, and keeps its overnight end.
  parser.refiners.push({
    refine: (_context, results) => {
      for (const { start, end } of results) {
        if (!end || end.isCertain("day") || end.isCertain("weekday")) continue;
        const date = Temporal.PlainDate.from({
          year: start.get("year")!,
          month: start.get("month")!,
          day: start.get("day")!,
        });
        const minutes = (c: ParsedComponents) =>
          c.get("hour")! * 60 + (c.get("minute") ?? 0);
        const next = date.add({ days: 1 });
        if (
          start.get("hour") === 0 &&
          minutes(end) > minutes(start) &&
          end.get("day") === next.day &&
          end.get("month") === next.month
        )
          for (const part of dateParts) end.imply(part, date[part]);
      }
      return results;
    },
  });
  return parser;
}
export const monthFirst = extend(en.casual.clone(), "mdy"),
  dayFirst = extend(en.GB.clone(), "dmy");

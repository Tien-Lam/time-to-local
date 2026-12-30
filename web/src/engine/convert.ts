import {
  dateParts,
  dayFirst,
  endsItsDate,
  monthFirst,
  numericDateOrder,
  startsAfterUnrelatedDate,
  usesReferenceDate,
  usesReferenceYear,
  weekdayPlace,
  wrongWeekday,
} from "./parser";
import type { ParsedComponents, ParsingResult } from "chrono-node";
import type { Temporal as TemporalTypes } from "@js-temporal/polyfill";
import { temporal as Temporal } from "./temporal";
import { unmatchedDays, unreadDates } from "./unread-dates";
import type { UnreadDate } from "./unread-dates";
import { REGIONAL } from "./abbreviations";
import { dateStart, dayStem, monthStart } from "./calendar-words";
import {
  AMBIGUOUS,
  FIXED,
  cityZones,
  explicitZones,
  offsetMinutes,
  offsetZone,
  resolveCity,
  seasonNote,
  validZone,
  usRegions,
  zoneName,
  IANA_TOKEN,
  OFFSET_TOKEN,
} from "./zones";
import type { ZoneChoice } from "./zones";
import { civilInstants } from "./time";
import { withoutStrayClose } from "./quote";
import { writtenPlace } from "./wording-places";
import { reword, endsWithZone, zoneAfter } from "./wording";
import { LAST_MINUTE } from "./wording-pairs";
import { noteFor } from "./wording-notes";
import type { Repeat } from "./wording-repeats";
import {
  abbreviations,
  calendarWord,
  clockEnd,
  laterDate,
  offset,
  rule,
  weekday,
} from "./wording-patterns";
import { SHARED_NAMES } from "./gazetteer";
import { zoneIdentity } from "./zone-aliases";
import type {
  Conversion,
  ConversionOptions,
  Mention,
  TimeResult,
} from "./types";

import { MAX_INPUT } from "./limits";
export { MAX_INPUT } from "./limits";
const timezoneHints = {
  ...FIXED,
  ...Object.fromEntries(
    Object.entries(AMBIGUOUS).map(([k, v]) => [k, v[0][0]]),
  ),
  ...Object.fromEntries(Object.keys(REGIONAL).map((k) => [k, 0])),
};
function hasNumericDate(c: ParsedComponents): boolean {
  return c.tags().has("parser/SlashDateFormatParser");
}
function writtenIsoOffset(c: ParsedComponents): number | undefined {
  const tag = [...c.tags()].find((tag) =>
    tag.startsWith("chronoshift/iso-offset:"),
  );
  return tag ? +tag.split(":")[1] : undefined;
}
function sameCivilClock(
  civil: TemporalTypes.PlainDateTime,
  left: string,
  right: string,
): boolean {
  if (left === right) return true;
  const candidates = civilInstants(civil, left).instants;
  const other = civilInstants(civil, right).instants;
  return (
    (!candidates.length && !other.length) ||
    other.some((instant) => candidates.includes(instant))
  );
}
const zoneToken =
  `(?:[A-Z][A-Za-z0-9_+-]*/)+[A-Za-z0-9_+-]+|` +
  `(?:UTC|GMT)[ \\t]*[+\\-−][A-Za-z0-9+\\-−:]*|` +
  `(?:US[ \\t]+)?(?:${usRegions})(?:[ \\t]+Time)?|` +
  abbreviations +
  `|[A-Z]{2,5}(?=[ \\t]*:)`;

function zonePrefixes(text: string) {
  // Claim zones only at phrase boundaries and immediately before a temporal
  // expression. Masking them before Chrono runs prevents a comma-separated
  // prefix from being consumed as the preceding clock's timezone suffix.
  const temporalStart =
    `now\\b|noon\\b|midnight\\b|today\\b|tomorrow\\b|yesterday\\b|tonight\\b|between\\b|` +
    `(?:this|next|last|in)\\b|` +
    `(?:${dateStart})[a-z]*\\b|` +
    `\\d{1,2}(?:st|nd|rd|th)?[ \\t]+(?:${monthStart})[a-z]*\\b|` +
    `\\d{1,4}(?=[:/.\\-]|[ \\t]*[ap]m\\b|[ \\t]+hours\\b)`;
  const pattern = new RegExp(
    `(?:^|[,;.!?\\n(|•–-]|\\b(?:and|then|to|until|till|through|at|in)\\b)[ \\t]*` +
      `(${zoneToken})(?:[ \\t]*:[ \\t]*|[ \\t]+)(?:at[ \\t]+)?(?=${temporalStart})`,
    "gi",
  );
  return [...text.matchAll(pattern)].flatMap((match) => {
    if (
      !explicitZones(match[1]) &&
      !IANA_TOKEN.test(match[1]) &&
      !/^[A-Z]{2,5}$/.test(match[1])
    )
      return [];
    // The full stop of "7 p.m. EST Monday" does not start a new phrase.
    if (
      match[0][0] === "." &&
      /\d[ \t]?[ap]\.m$/i.test(
        text.slice(Math.max(0, match.index! - 6), match.index),
      )
    )
      return [];
    const end = match.index! + match[0].length;
    const index = match.index! + match[0].indexOf(match[1]);
    return [{ index, end, text: match[1] }];
  });
}

/** Whether "15:00 +02:00" ends the text, unlike the ranges "9am-11am" and
 * "09:00-11:00", whose end is later than their start. */
function endsInOffset(text: string): boolean {
  const [, from, hour] =
    text.trimEnd().match(/(\d{1,2})?(?::\d\d)?[ \t]?[+\-−](\d{1,2}):\d\d$/) ??
    [];
  return (
    hour !== undefined &&
    !(from && /\d-\d{1,2}:\d\d$/.test(text.trimEnd()) && +hour > +from)
  );
}
const ZONE_BEFORE_DATE = rule(
  `(${clockEnd}[ \\t]{1,3})(${IANA_TOKEN.source})(?=,?[ \\t]{1,3}(?:on[ \\t](?:the[ \\t])?)?(?:${calendarWord}|${laterDate}|tomorrow\\b|\\d{1,2}(?:st|nd|rd|th)?[ \\t]${calendarWord}|\\d{4}-\\d\\d))`,
);

const CITY_AFTER_CLOCK = new RegExp(
  `^.{0,30}?(?:${clockEnd})[ \\t]{1,3}([Ii]n[ \\t])?(\\p{Lu}[\\p{L}.'-]*(?:[ \\t]\\p{Lu}[\\p{L}.'-]*){0,3})`,
  "u",
);

/** The zone of the city in "5pm in London", if it names exactly one. */
function cityAfterClock(phrase: string): string | undefined {
  const [, placed, name] = phrase.match(CITY_AFTER_CLOCK) ?? [];
  const words = name?.split(/[ \t]/) ?? [];
  for (let count = words.length; count; count--) {
    const zones = cityZones(words.slice(0, count).join(" "), !!placed);
    if (zones.length === 1) return zones[0];
  }
  return;
}

// "3pm in London - 5pm my time" names a different zone for its end.
const OWN_ZONE_WORDS =
  /^[ \t]{0,3}\(?(?:(?:my|our|your|their|his|her|local)\b|here\b|where[ \t](?:I|we|you)\b|for[ \t](?:me|us|you)\b)/i;

// "3pm server time" names a timezone without saying which.
const UNNAMED_ZONE =
  /^[ \t]{0,3}[,(]?[ \t]?(?:(?:in|the)[ \t]){0,2}(?<name>(?:server|local)[ \t]time|local(?=[ \t]{0,3}(?:$|[\n.,;)]|on\b)))\b/i;
const UNNAMED_LABEL =
  /(?:^|[\n.;|(])[ \t]{0,3}(?<name>(?:server|local)[ \t]time)\)?[ \t]?(?::|is|=|-|–)?[ \t]{0,3}$/i;

const WITH_ZONED_CLOCK = rule(
  `^[ \\t]?(?:server|local)[ \\t]time[ \\t]?[(/][^\\n)]{0,20}?${clockEnd}[ \\t]?(?:${abbreviations}|${offset})\\b`,
  "i",
);

const hasWeekday = rule(`\\b${weekday}`, "i");
const NEXT_CLOCK = rule(`^,[^\\n,;]{0,30}?${clockEnd}`, "i");

/** The given weekday from `back` days before a date to the week after it. */
function weekdayNear(
  date: TemporalTypes.PlainDate,
  weekday: number,
  back: number,
): TemporalTypes.PlainDate {
  const forward = (weekday - (date.dayOfWeek % 7) + 7) % 7;
  return date.add({ days: forward >= 7 - back ? forward - 7 : forward });
}

/** Whether only zones and list punctuation separate two times on one line. */
function sameList(between: string): boolean {
  if (/\n/.test(between) || between.length > 80) return false;
  const rest = between
    .replace(new RegExp(`(?<![\\w/])(?:${zoneToken})(?![\\w/])`, "g"), " ")
    .replace(/\b(?:and|or)\b/gi, " ");
  return rest
    .split(/[()[\]/|,&=~\t]/)
    .every(
      (part) =>
        !part.trim() ||
        cityZones(part.replace(/^\s*in\b|\btime\s*$/g, "")).length > 0,
    );
}

function componentDate(c: ParsedComponents): TemporalTypes.PlainDate {
  return Temporal.PlainDate.from(
    { year: c.get("year")!, month: c.get("month")!, day: c.get("day")! },
    { overflow: "reject" },
  );
}
/**
 * The date of a phrase read again on its own, in its own timezone, moved by what
 * the whole message says about it: "Posted Nov 2025. Dec 15", "last Friday 3pm
 * and Saturday 5pm". `previous` is the weekday before it, in the same timezone
 * if there is one.
 */
function settledDate(
  own: ParsedComponents,
  whole: ParsedComponents,
  today: TemporalTypes.PlainDate,
  previous: TemporalTypes.PlainDate | undefined,
): TemporalTypes.PlainDate {
  const date = componentDate(own);
  if (own === whole) return date;
  if (whole.isCertain("month") && !whole.isCertain("year")) {
    // Two timezones may stand on either side of a new year.
    const months = (c: ParsedComponents) =>
      c.get("year")! * 12 + c.get("month")!;
    return date.add({ years: Math.round((months(whole) - months(own)) / 12) });
  }
  const place = weekdayPlace(whole);
  if (!place) return date;
  if ("date" in place) return weekdayNear(place.date, date.dayOfWeek % 7, 3);
  if ("after" in place)
    return previous ? previous.add({ days: place.after }) : date;
  return today.until(date).days > 3 ? date.subtract({ days: 7 }) : date;
}
/** A clock that says which half of the day it is in. */
const UNTIL = /\d[ \t]?[ap]\.?m\b|\bnoon|midnight|\b(?:1[3-9]|2[0-3]):[0-5]\d/i;
/** A part of the day with only a comma or a date between it and the clock. */
const HALF_BEFORE_DATE = new RegExp(
  `\\b(?:morning|breakfast|afternoon|evening|tonight|night|dinner)[ \\t]?,(?:[ \\t,]{1,3}(?:(?:${dateStart})[a-z]*\\.?|\\d{1,2}(?:st|nd|rd|th)?|\\d{4}|of|at|from|between|around|by)){0,7}[ \\t,]*$`,
  "i",
);
/** A range whose end names its own day. */
const RANGE_TO_DATE = new RegExp(
  `(?:[-–—][ \\t]*|\\b(?:to|until|till|through)[ \\t]+)(?:today|tomorrow|${dateStart}|\\d{1,2}[ \\t](?:${monthStart})|\\d{1,2}[/.]\\d|\\d{4}-\\d)`,
  "i",
);
const BEFORE_END_DATE = new RegExp(
  `^[^]*(?:\\b(?:to|until|till)\\b|[-–—])[ \\t]*(?=(?:today|tomorrow|(?:${dateStart})[a-z]*\\b))`,
  "i",
);
/** The part of the day written after a clock. */
const HALF_AFTER = new RegExp(
  `^[ \\t]{0,3}(?:(?:(?:in|on|at|the|this|next|every|today|tomorrow|(?:${dayStem})day)[ \\t]){0,3}(?:morning|breakfast|afternoon|evening|tonight|night|dinner)\\b|[,(–-][ \\t]?(?:(?:in|on|at|the|this|next|every|today|tomorrow|(?:${dayStem})day)[ \\t]){0,3}(?:morning|breakfast|afternoon|evening|tonight|night|dinner)[ \\t]*(?:$|[\\n.,;!?)]))`,
  "i",
);
// Words straight after a date that take it out of a series. In "April 13-17,
// no class April 15" they are about another date, and in "April 17 and 20
// closed" about every date before them.
const MORE_DAYS = `(?:[ \\t]{0,3}(?:[-–—&]|and\\b|or\\b|to\\b|through\\b)[ \\t]{0,3}(?:(?:${monthStart})[a-z]{0,6}\\.?[ \\t]{1,2})?\\d{1,2}(?:st|nd|rd|th)?(?!:\\d|[\\d%a-z])){0,4}`;
const dayOff = (words: string) =>
  new RegExp(
    `^${MORE_DAYS}[ \\t]{0,3}[-–—:,(=]{0,2}[ \\t]{0,3}(?:(?:is|are|was|be|will|has|been|we|we're|an?|the|office|early)[ \\t]{1,2}){0,3}(?:${words})\\b(?!-|[ \\t]{1,2}(?:on[ \\t]|the[ \\t]){0,2}(?:\\d|(?:${dateStart})[a-z]*\\b))`,
    "i",
  );
const OFF =
  "close[sd]?|closing|cancell?ed|off|(?:[a-z]{3,12}[ \\t])?holiday|break";
const RANGE_OFF = dayOff(OFF);
const DAY_OFF = dayOff(
  `${OFF}|no[ \\t](?:class(?:es)?|meetings?|calls?|sessions?|shows?|games?|streams?|raids?|stand-?ups?|lessons?|practice|events?)|not[ \\t][a-z]+|none|skip(?:ped|ping)?|exclud(?:ed|ing)|except(?:ed)?|moved|postponed|rescheduled|deadline|due|unavailable|away|out`,
);
/** "to April 9", "- 4/11", or the 11 of "April 8-11"; not an overnight end. */
const statesOwnDay = (
  rest: string,
  start: ParsedComponents,
  end: ParsedComponents,
) => {
  if (RANGE_TO_DATE.test(rest)) return true;
  if (!end.isCertain("day")) return false;
  const days = componentDate(start).until(componentDate(end)).days;
  return (
    days > 1 || (days === 1 && end.get("hour")! >= (start.get("hour") ?? 0))
  );
};
/** A clock such as "5:00" with neither am nor pm, nor the zero of "05:00". */
const COLON_CLOCK =
  /(?<![\d:.,+−/T])(?:(?<=\d[-–—])|(?<![-–—]))([1-9]|1[0-2]):([0-5]\d)(?![:.]?\d|[ \t]?[ap]\.?m\b)/gi;
/** "15:00", "09:00", "0:30" or "10:00 hrs", which only a 24-hour clock writes. */
const FULL_DAY =
  /\d[ \t]?(?:hrs|Uhr|military)\b|(?<![\d:.,+−/]|(?:UTC|GMT)[ \t]?-)(?:0\d?|1[3-9]|2[0-4]):[0-5]\d(?!\d|[ \t]?[ap]\.?m\b)/i;
/** Timezones whose times are written on a 24-hour clock. */
const FULL_DAY_ZONE =
  /(?:\d|\b)Z\b|\b(?:UTC|GMT|CES?T|EES?T|WES?T|MSK|JST)\b|[+\-−]\d\d:?\d\d\b/;
/** Between the ends of a range that chrono read as two times. */
const RANGE_MARK = /^[^\S\n]*(?:[-–—→]|->|=>|to|till?|until)[^\S\n]*$/i;
/**
 * What each clock of a message says about its half of the day: nothing where the
 * clock settles it itself, "open" where both are possible, or the one that the
 * times before it leave. In "11:00, 12:30, 1:30" on lines of their own, 1:30 is
 * in the afternoon.
 */
function readColonClocks(
  text: string,
  times: {
    index: number;
    text: string;
    start: ParsedComponents;
    end?: ParsedComponents | null;
    dated: boolean;
  }[],
): ("open" | [0 | 12] | undefined)[] {
  if (FULL_DAY.test(text)) return [];
  const writesFullDay = (words: string, index: number) => {
    const all =
      words +
      (text
        .slice(index + words.length)
        .match(
          /^[ \t]?\(?(?:[A-Z]{1,5}(?:[+\-−]\d+)?|[+\-−]\d\d:?\d\d)\b/,
        )?.[0] ?? "");
    return (
      FULL_DAY_ZONE.test(all) ||
      // This page writes "11:00 Friday 25 Dec (Sydney time)" on that clock.
      /^[^\n(]{0,30}\([\p{L} ]+ time\)/u.test(text.slice(index, index + 80)) ||
      /\d{4}-\d\d-\d\d/.test(words)
    );
  };
  const own = times.map(({ text: words, start, end, index }) => {
    const clocks = [...words.matchAll(COLON_CLOCK)];
    return !clocks.length ||
      !start.isCertain("hour") ||
      // Chrono takes 12 for noon.
      (start.isCertain("meridiem") && clocks[0][1] !== "12") ||
      (end?.isCertain("meridiem") && clocks[1]?.[1] !== "12") ||
      // "April 9 10:00 - April 10 2:00" gives each end its own date.
      (end && statesOwnDay(words.replace(/^[^]*?\d:\d\d/, ""), start, end)) ||
      // "5:00 this evening" was read with its words.
      start.get("hour") !== +clocks[0][1] ||
      /\d[ \t]?[ap]\.?m\b|\bnoon\b|midnight/i.test(words) ||
      // "9:00-5:00 CET" is still a working day rather than twenty hours.
      ((!clocks[1] ||
        clocks[1][1] === "12" ||
        +clocks[1][1] >= +clocks[0][1]) &&
        writesFullDay(words, index))
      ? undefined
      : {
          hour: +clocks[0][1],
          minute: +clocks[0][2],
          ends: clocks[1] && +clocks[1][1] % 12,
        };
  });
  // Rows of one list, where each time follows the one above it.
  const heads = times.map(({ index }) =>
    /(?:^|\n)[^\p{L}\d\n]*$/u.test(text.slice(Math.max(0, index - 12), index)),
  );
  const rows = own.filter((clock, i) => clock && heads[i]).length;
  let last: number | "open" | undefined;
  return times.map((time, i) => {
    const clock = own[i];
    const previous = times[i - 1];
    if (
      time.dated ||
      (previous &&
        /\n[ \t]*\n/.test(
          text.slice(previous.index + previous.text.length, time.index),
        ))
    )
      last = undefined;
    const next = times[i + 1];
    // "11:00 → 1:00 pm" ends within half a day.
    if (
      clock &&
      next?.start.isCertain("meridiem") &&
      RANGE_MARK.test(text.slice(time.index + time.text.length, next.index))
    ) {
      const length =
        (next.start.get("hour")! * 60 +
          (next.start.get("minute") ?? 0) -
          (clock.hour % 12) * 60 -
          clock.minute +
          1440) %
        1440;
      return [length > 0 && length <= 720 ? 0 : 12];
    }
    // "12:30-1:30" is over lunch, as "12:30" is.
    const noon = clock?.hour === 12 && clock.ends && clock.ends <= 3;
    if (!clock || !heads[i] || rows < 3) {
      const { start } = time;
      if (!clock && start.isCertain("hour") && heads[i])
        last = start.get("hour")! * 60 + (start.get("minute") ?? 0);
      return noon
        ? [12]
        : clock && (clock.hour < 12 || clock.ends)
          ? "open"
          : undefined;
    }
    const am = (clock.hour % 12) * 60 + clock.minute;
    const pm = am + 720;
    // The day of a schedule starts in the morning, unless it starts before 7.
    // After a row that is open, the next ones are too.
    const half =
      last === "open"
        ? undefined
        : last === undefined
          ? clock.hour === 12
            ? 12
            : clock.hour >= 7
              ? 0
              : undefined
          : am >= last
            ? 0
            : pm >= last
              ? 12
              : undefined;
    last = half === undefined ? "open" : half ? pm : am;
    return half === undefined ? "open" : [half];
  });
}
const DAY_NAMES =
  "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
const dayNameOf = (weekday: number) => DAY_NAMES[weekday % 7];
const withReading = (reading: string | undefined, other: string | undefined) =>
  [other, reading].filter(Boolean).join(" · ") || undefined;
function referenceAssumption(now: string, zone: string): string {
  const date = Temporal.Instant.from(now)
    .toZonedDateTimeISO(zone)
    .toPlainDate();
  return `Reference date used: ${date}`;
}
function paragraph(text: string, index: number): number {
  return (text.slice(0, index).match(/\n\s*\n/g) || []).length;
}

function qualifierTail(text: string): string {
  const token = new RegExp(
    `^[ \t]+(?:in[ \t]+|at[ \t]+)?(${zoneToken})(?=$|[ \t])`,
    "i",
  );
  let tail = text;
  while (true) {
    const match = tail.match(token);
    if (!match || !explicitZones(match[1])?.length) return tail;
    tail = tail.slice(match[0].length);
  }
}

function boundedQualifierSpan(text: string): string {
  const clause = text.split(/[,;.!?\n]/)[0];
  // Consume complete zone/offset tokens before looking for separators so a
  // hyphen inside an IANA identifier cannot split that qualifier.
  const tokens = new RegExp(
    `${IANA_TOKEN.source}|${OFFSET_TOKEN.source}|` +
      `([ \\t]+(?:to|until|through|till)\\b|[ \\t]+[-–][ \\t]*|` +
      `[-–](?=[ \\t]*(?:$|\\d|(?:${zoneToken})(?:[ \\t]*:[ \\t]*|[ \\t]+))))`,
    "gi",
  );
  const boundary = [...clause.matchAll(tokens)].find((token) => token[1]);
  return clause.slice(0, boundary?.index ?? clause.length);
}

/** Words after "in" or "at" that name no city: "in the office", "at HQ". */
const DETERMINER =
  /^(?:the|a|an|our|my|your|his|her|their|this|that|its)[ \t]+(?!\p{Lu}\p{Ll})/u;
const NO_CITY =
  /^(?:about|advance|all|approximately|around|bed|breakfast|building|case|church|class|court|dinner|discord|english|first|general|home|HQ|last|least|lobby|lunch|meet|most|office|once|person|progress|room|school|skype|slack|store|studio|teams|time|total|town|twitch|work|youtube|zoom)\b/i;

/** From a clock to the day after it, with only a place between them. */
const PLACE_BETWEEN =
  /^\d[^\n,;.!?]{0,20}?[ \t](?:in|at)[ \t](?:(?:the|our|my)[ \t])?[\p{L}'’]+(?:[ \t][\p{L}'’#]+){0,2},?[ \t]+(?:on[ \t])?$/u;
const unknownCity = (query: string) =>
  `Couldn't identify the city “${query}”. Correct or remove the city, then choose a source timezone under “No timezone or date?”.`;

function cityChoices(
  adjacent: string,
  warnings: string[],
  /** Whether the time names its timezone, so that an unknown place may be any. */
  zoned = false,
): ZoneChoice[] | undefined {
  // Every owned city must be checked, including one before a trailing alias.
  // Complete zone tokens delimit city names; they never erase earlier cities.
  const withoutZones = adjacent.replace(
    new RegExp(`\\b(?:${zoneToken})\\b`, "gi"),
    (token) => (/^(?:in|at)$/i.test(token) && token !== "AT" ? token : "|"),
  );
  const cities = [
    // "In London at the office" names one city, and then a place in it.
    ...withoutZones.matchAll(
      /\b(?:in|at)\s+([\p{L}](?:(?![ \t](?:in|at)[ \t])[\p{L} .'-]){1,40})/giu,
    ),
  ];
  const choices: ZoneChoice[] = [];
  let unknown: string | undefined;
  for (const city of cities) {
    const query = city[1].replace(/[.,]+$/, "").trim();
    const resolved = resolveCity(query);
    if (!resolved.zones.length) {
      if (!zoned && !DETERMINER.test(query) && !NO_CITY.test(query))
        unknown ??= query;
      continue;
    }
    choices.push(
      ...resolved.zones.map((zone) => ({
        zone,
        label: zoneName(zone),
        ...(resolved.corrected
          ? {
              assumption: `City interpreted as ${zoneName(zone)}; check this match`,
            }
          : {}),
      })),
    );
  }
  // "Noon in Rome at Mario's" has its city.
  if (unknown && !choices.length) {
    warnings.push(unknownCity(unknown));
    return [];
  }
  return choices.length ? choices : undefined;
}

function adjacentQualifier(suffix: string): string {
  return suffix.split(
    /\b(?:to|until|till|through|on|tomorrow|today|and|then|but|please|for|with|because|is|if|asap)\b|[.!?]/i,
  )[0];
}

function ownedQualifierTail(text: string, suffix: string): string {
  const adjacent = adjacentQualifier(suffix);
  const combined = text + adjacent;
  const ownedTokens = [
    ...combined.matchAll(new RegExp(`\\b(?:${zoneToken})\\b`, "gi")),
  ].filter((token) => explicitZones(token[0])?.length);
  const lastOwned = ownedTokens.at(-1);
  const ownedTail = qualifierTail(
    lastOwned
      ? combined.slice(lastOwned.index! + lastOwned[0].length)
      : adjacent,
  );
  return /^\s+(?:[A-Z]{2,5}\b|(?:[Ii][Nn]|[Aa][Tt])\s+)/.test(ownedTail)
    ? ownedTail
    : qualifierTail(adjacent);
}

/** A timezone straight after a clock: "3pm in PST", "3pm US Eastern". */
const ZONE_AFTER = new RegExp(
  `^\\s*(?:(?:in|at)\\s+)?((?:[A-Z][A-Za-z0-9_+-]*\\/)+[A-Za-z0-9_+-]+|(?:UTC|GMT)\\s*[+\\-−][\\d:]+|(?:US\\s+)?(?:${usRegions})(?:\\s+Time)?|[A-Z]{2,5}\\b)`,
  "i",
);

function choicesFor(
  text: string,
  suffix: string,
  c: ParsedComponents,
  fallback: string,
  warnings: string[],
  /** Whether the timezone stands before its time: "PT 3pm". */
  prefixed = false,
): ZoneChoice[] {
  // Only a zone directly following the timestamp belongs to it. Later prose
  // may mention a target zone or another person's location.
  const adjacent = adjacentQualifier(suffix);
  const combined = text + adjacent;
  const numeric = [...combined.matchAll(OFFSET_TOKEN)].find(
    (token) => !explicitZones(token[0])?.length,
  );
  if (numeric) {
    warnings.push(
      `Invalid timezone offset ${numeric[0]}. Correct it and try again.`,
    );
    return [];
  }
  const unknownIana = [
    ...combined.matchAll(new RegExp(IANA_TOKEN.source, "g")),
  ].find((token) => !validZone(token[0]));
  if (unknownIana) {
    warnings.push(
      `Unknown timezone ${unknownIana[0]}. Correct it and try again.`,
    );
    return [];
  }
  const explicit = explicitZones(text);
  const tail = ownedQualifierTail(text, suffix);
  const unknownAbbr = tail.match(/^\s+([A-Z]{2,5})\b/);
  if (
    (explicit || writtenIsoOffset(c) !== undefined) &&
    unknownAbbr &&
    (tail.trim() === unknownAbbr[1] ||
      /^\s+(?:time(?:\s*zone)?\b|zone\b|(?:in|at)\s+)/i.test(
        tail.slice(unknownAbbr[0].length),
      )) &&
    !["AM", "PM", "IN", "AT"].includes(unknownAbbr[1]) &&
    !explicitZones(unknownAbbr[1])
  ) {
    warnings.push(
      `Unknown timezone ${unknownAbbr[1]}. Correct or remove it, then choose a source timezone.`,
    );
    return [];
  }
  if (explicit) {
    // "3pm EST at Starbucks" says its timezone. In "PT 3pm in Atlantis" the
    // place stands where the time would name another one.
    if (cityChoices(adjacent, warnings, !prefixed)?.length === 0) return [];
    return explicit;
  }
  const suffixZone = adjacent.match(ZONE_AFTER);
  if (suffixZone) {
    const choices = explicitZones(suffixZone[1]);
    if (choices) return choices;
  }
  const bare = adjacent.match(/^\s+([\p{L}][\p{L} .'-]{1,40})/u);
  // "4pm Sydney in London" is a time in Sydney.
  const first = bare?.[1].match(/^(\p{Lu}.*?)[ \t]+in[ \t]+\p{Lu}/u)?.[1];
  const named = first ? cityZones(first) : [];
  if (named.length === 1)
    return [{ zone: named[0], label: zoneName(named[0]) }];
  const city = cityChoices(adjacent, warnings);
  if (city) return city;
  if (bare) {
    const words = bare[1]
      .replace(/[.,]+$/, "")
      .trim()
      .split(/\s+/);
    for (let length = Math.min(words.length, 4); length > 0; length--) {
      // "3pm Liverpool v Arsenal" names a team.
      if (/^(?:vs?|versus)$/i.test(words[length] ?? "")) break;
      const zones = cityZones(words.slice(0, length).join(" "));
      if (zones.length)
        return zones.map((zone) => ({ zone, label: zoneName(zone) }));
    }
    // "Kickoff 3pm Birmingham": there is one in England and one in Alabama.
    const shared = bare[1].trim();
    if (
      /^\p{Lu}/u.test(shared) &&
      SHARED_NAMES.test(shared.replace(/,?[ \t]+(?:UK|England|USA?)$/, ""))
    ) {
      warnings.push(unknownCity(shared));
      return [];
    }
  }
  // Offsets parsed from ISO strings or numeric offsets have no geographic identity.
  if (c.isCertain("timezoneOffset")) {
    const zone = offsetZone(c.get("timezoneOffset")!);
    return [{ zone, label: zoneName(zone) }];
  }
  if (unknownAbbr && !["AM", "PM"].includes(unknownAbbr[1])) {
    warnings.push(
      `Unknown timezone ${unknownAbbr[1]}. Correct or remove it, then choose a source timezone.`,
    );
    return [];
  }
  return [
    {
      zone: fallback,
      label: zoneName(fallback),
      assumption: `Source timezone assumed: ${zoneName(fallback)}`,
    },
  ];
}

export function convert(
  message: string,
  options: ConversionOptions,
): Conversion {
  if (message.length > MAX_INPUT)
    throw new Error(
      `Keep the message under ${MAX_INPUT.toLocaleString("en")} characters. Shorten it and try again.`,
    );
  if (!validZone(options.sourceZone) || !validZone(options.targetZone))
    throw new Error("Choose a valid timezone and try again.");
  if (!message.trim()) return { results: [], warnings: [] };
  const wording = reword(message);
  const conversion = convertWording(wording, options);
  /** Exactly the words that give a time, as they can be replaced. "3pm Tokyo"
   * quotes only "3pm", and "9am (Tokyo) bring food" quotes too much. */
  const mentioned = (result: TimeResult): Mention[] =>
    result.mentions!.map((mention) => {
      const written = wording.written(
        mention.index,
        mention.index + mention.length,
      );
      const quote = written.text
        .replace(AFTER_ZONE, (tail) => tail.match(TO_LAST_DATE_WORD)?.[0] ?? "")
        .replace(/[\s,;:([/|]+$/, "");
      // "Movie night at 8pm" is a night of movies before it is a time.
      const lead = quote.match(
        /[\p{L}\p{N}][ \t]$/u.test(message.slice(0, written.index))
          ? /^(?:(?:night|morning|afternoon|evening)[ \t]+)?(?:(?:at|from|by)[ \t]+)?/
          : /^(?:(?:at|from|by)[ \t]+)?/i,
      )![0].length;
      const named = result.assumptions.every(
        (value) =>
          !/^(?:Source timezone assumed|Timezone from message context): /.test(
            value,
          ),
      );
      const own = withoutNextWords(
        withoutStrayClose(quote.slice(lead)),
        message.slice(written.index + quote.length),
      );
      const text = withoutStrayClose(
        withoutPlace(
          own,
          named,
          message.slice(written.index + lead + own.length),
        ),
      );
      const index = written.index + lead;
      const rest = message.slice(index + text.length);
      const place =
        !endsWithZone(text) &&
        named &&
        !text.includes(result.sourceLabel.split(" · ")[0])
          ? zoneAfter(rest, result.sourceZone)
          : 0;
      const end = message.slice(index, index + text.length + place);
      const time = rest
        .slice(place)
        .match(/^[ \t]time\b(?<more>[ \t]+\p{Ll})?/iu);
      // "Pacific Time", and "8pm EST time", but not "8pm EST time to raid".
      const word =
        time &&
        (place || endsWithZone(text)) &&
        !(time.groups!.more && /\b[A-Z]{2,5}$/.test(end))
          ? " time".length
          : 0;
      return {
        ...mention,
        index,
        length: text.length + place + word,
      };
    });
  /** "4pm boston" is in Boston, though its timezone is called New York. */
  const placed = (mentions: Mention[], { sourceZone }: TimeResult) => {
    const [{ index, length }] = mentions;
    const name = writtenPlace(message.slice(index, index + length), sourceZone);
    return name ? { place: { name, zone: sourceZone } } : {};
  };
  if (wording.text === message)
    return {
      ...conversion,
      results: samePlace(
        conversion.results.map((result) => {
          const mentions = mentioned(result);
          return { ...result, mentions, ...placed(mentions, result) };
        }),
      ),
    };
  // Quote the message as it was written, not the wording that was parsed.
  return {
    ...conversion,
    results: samePlace(
      conversion.results.map((result) => {
        const written = wording.written(
          result.sourceIndex,
          result.sourceIndex + result.original.length,
        );
        const lastMinute = wording.text
          .slice(
            result.sourceIndex,
            result.sourceIndex + result.original.length,
          )
          .includes(LAST_MINUTE);
        const mentions = mentioned(result);
        return {
          ...result,
          ...placed(mentions, result),
          sourceIndex: written.index,
          original: written.text,
          mentions,
          assumptions:
            lastMinute && !written.text.includes(":59")
              ? [
                  ...result.assumptions,
                  "Time assumed: 23:59, the end of the day",
                ]
              : result.assumptions,
        };
      }),
    ),
  };
}

/** "4pm Boston to 6pm" names the place of both ends once. */
const samePlace = (results: TimeResult[]) =>
  results.map((result) => {
    const place =
      result.place ??
      results.find(
        (other) =>
          result.rangeId &&
          other.rangeId === result.rangeId &&
          other.place?.zone === result.sourceZone,
      )?.place;
    return place ? { ...result, place } : result;
  });

/** Words after a bracket or "AoE", which end a time unless they are a date. */
const AFTER_ZONE = /(?<=\)|\bAoE|\bon[ \t-](?:the[ \t])?earth)[^)\d]*$/i;
const TO_LAST_DATE_WORD = rule(
  `^.*\\b(?:today|tonight|tomorrow|${calendarWord})`,
  "is",
);

/** "3pm Eastern, New York office shut" is a time and then more of a sentence. */
function withoutNextWords(text: string, next: string): string {
  const words = text.match(/(?:,?[ \t]+\p{Ll}+)+$/u);
  if (!words) return text;
  // "9am ET morning standup" is a morning standup, unlike "9 ET in the morning".
  if (
    PART_OF_DAY.test(words[0]) &&
    (!/^[ \t]+\p{Ll}/u.test(next) || /\b(?:in|at|this)\b/.test(words[0]))
  )
    return text;
  const before = text.slice(0, words.index);
  if (!endsWithZone(before)) return text;
  // "3pm ET, Boston office": the place after the comma belongs to the office.
  const own = before.replace(/,[^,]*$/, "");
  if (own !== before && endsWithZone(own)) return own;
  return before + (words[0].match(TO_LAST_DATE_WORD)?.[0] ?? "");
}
/** Words that make a city part of a venue: "the London office". */
const VENUE =
  /\p{L}[ \t]+(?:airport|arena|branch|campus|cent(?:er|re)|channel|club|hall|hotel|hq|lounge|office|room|site|stadium|station|store|studio|venue|voice)\b/iu;
/** "At the Berlin lab": a word that starts nothing new belongs to the place. */
const PLACE_GOES_ON =
  /^[ \t]+(?!(?:and|as|at|because|but|by|daily|each|every|for|from|if|in|is|next|on|or|please|sharp|so|then|this|through|till?|time|to|today|tomorrow|tonight|until|weekly|with)\b)\p{Ll}/u;
const isPlace = (words: string) =>
  !!explicitZones(words)?.length ||
  cityZones(words, true).length > 0 ||
  resolveCity(words.replace(/^the[ \t]+/i, "")).zones.length > 0;
/** "3pm EST at Starbucks" and "4pm EST in London" say where, beside a time that
 * names its timezone. "3pm EST on Friday at 10 Main St" does too. */
function withoutPlace(text: string, named: boolean, next: string): string {
  const address = endsWithZone(text)
    ? text
    : text.replace(/[ \t]+at[ \t]+\d{1,5}[ \t]+\p{Lu}\p{Ll}[^\n]*$/u, "");
  // A place comes after the clock, and is not another one.
  const place = address.match(
    /[ \t]+(?:in|at)[ \t]+(?=\p{L})(?<name>(?:(?!\d[:.]\d|\d[ \t]?[ap]\.?m\b)[^\n])*)$/iu,
  );
  if (!place || /^(?:AT)\b/.test(place[0].trim())) return address;
  const before = address.slice(0, place.index);
  if (!/\d|noon|midnight/i.test(before)) return address;
  const name = place.groups!.name.trim();
  if (
    /\b\d{1,4}$/.test(name) &&
    /^\p{L}[\p{L} ]*[ \t]\d+$/u.test(name) &&
    !HAS_DAY.test(name)
  )
    return before;
  // "At the London office", of which the time took only the city.
  if (
    endsWithZone(before) &&
    (PLACE_GOES_ON.test(next) ||
      (/^(?:the|our|my|your)\b/i.test(name) && /^[ \t]+\p{Lu}/u.test(next)) ||
      VENUE.test(name))
  )
    return before;
  // "In Rome at Mario's" and "at the office in London" give two places.
  const two = name.match(/^(.+?)([ \t]+(?:[Ii]n|[Aa]t)[ \t]+(.+))$/);
  if (two && (isPlace(two[1]) || isPlace(two[3])))
    return !isPlace(two[1])
      ? before
      : isPlace(two[3])
        ? address
        : address.slice(0, -two[2].length);
  if (
    HAS_DAY.test(name) ||
    /^(?:noon|midnight|night)\b/i.test(name) ||
    // Without another timezone, the place gives it: "3pm in the UK".
    !(
      endsWithZone(before) ||
      (!named && (DETERMINER.test(name) || NO_CITY.test(name)))
    )
  )
    return address;
  return isPlace(name) ? address : before;
}
const HAS_DAY = rule(`\\b(?:today|tonight|tomorrow|${calendarWord})`, "i");
const PART_OF_DAY =
  /\b(?:morning|noon|afternoon|evening|night|midnight|time|daily|nightly|weekdays?|weekends?|every|each)\b/;

function convertWording(
  { text, nextDays, notes, repeats, written }: ReturnType<typeof reword>,
  options: ConversionOptions,
): Conversion {
  let now = options.now || Temporal.Now.instant().toString();
  if (options.referenceDate)
    now = Temporal.PlainDate.from(options.referenceDate)
      .toZonedDateTime({ timeZone: options.sourceZone, plainTime: "12:00" })
      .toInstant()
      .toString();
  const parser = options.dateOrder === "dmy" ? dayFirst : monthFirst;
  const ref = {
    instant: new Date(now),
    timezone: offsetMinutes(options.sourceZone, now),
  };
  // Chrono can parse the digits in UTC+03:00 as a second clock time, especially
  // in ranges. Mask only those tokens without moving source indices; resolve
  // their full original spelling below using deterministic zone semantics.
  const prefixes = zonePrefixes(text);
  const prefixAt = (index: number) =>
    prefixes.find(
      (p) =>
        p.index <= index &&
        (index < p.end ||
          /^(?:between)?$/i.test(text.slice(p.end, index).trim())),
    );
  let parserText = text.replace(OFFSET_TOKEN, (token) =>
    " ".repeat(token.length),
  );
  for (const prefix of prefixes)
    parserText =
      parserText.slice(0, prefix.index) +
      " ".repeat(prefix.end - prefix.index) +
      parserText.slice(prefix.end);
  // Chrono joins a clock to the date after it only across zones that it knows.
  parserText = parserText.replace(
    ZONE_BEFORE_DATE,
    (whole, clock: string, zone, index: number, line: string) =>
      validZone(zone) &&
      // In "15:00 +02:00 Europe/Paris Friday" the clock ends in its offset.
      !endsInOffset(line.slice(Math.max(0, index - 7), index) + clock) &&
      // "3pm in London, Friday 4pm in Paris" gives Friday to the second clock.
      !NEXT_CLOCK.test(line.slice(index + whole.length))
        ? clock.padEnd(whole.length)
        : whole,
  );
  const preservedDates: ReturnType<typeof parser.parse> = [];
  // A whole date heading and the next line's prefixed clock are independent
  // owners. Preserve the heading before masked whitespace can alter Chrono's
  // overlap selection or merge their two source zones into one timestamp.
  for (const line of text.matchAll(/^([^\r\n]*)\r?\n/gm)) {
    const start = line.index! + line[1].lastIndexOf(";") + 1;
    const lineEnd = line.index! + line[1].length;
    const following = prefixes.find(
      (prefix) => prefix.index >= line.index! + line[0].length,
    );
    if (
      !following ||
      text.slice(line.index! + line[0].length, following.index).trim()
    )
      continue;
    const owner = prefixes.find(
      (prefix) => prefix.index >= start && prefix.end <= lineEnd,
    );
    if (owner && !/^\s*(?:#{1,6}\s+)?$/.test(text.slice(start, owner.index)))
      continue;
    const dateStart =
      owner?.end ??
      start +
        (text.slice(start, lineEnd).match(/^\s*(?:#{1,6}\s+)?/)?.[0].length ??
          0);
    const dateText = text.slice(dateStart, lineEnd).trim();
    const dates = parser.parse(dateText, ref, { timezones: timezoneHints });
    if (
      dates.length !== 1 ||
      dates[0].end ||
      dates[0].start.isCertain("hour") ||
      dates[0].start.isCertain("minute") ||
      (!dates[0].start.isCertain("day") &&
        !dates[0].start.isCertain("weekday")) ||
      dates[0].index !== 0 ||
      dates[0].text.trim() !== dateText
    )
      continue;
    const date = dates[0] as ParsingResult;
    date.index = dateStart + text.slice(dateStart).indexOf(dateText);
    if (!owner) date.start.addTag("chronoshift/unprefixed-heading");
    preservedDates.push(date);
    parserText =
      parserText.slice(0, date.index) +
      " ".repeat(date.text.length) +
      parserText.slice(date.index + date.text.length);
  }
  for (const prefix of prefixes) {
    // An unprefixed complete date can own a following prefixed range clock
    // too. Keep that native heading before the masked endpoint exposes its
    // leading day to partial month/offset matches.
    const before = text.slice(0, prefix.index);
    const separator = before.match(
      /(?:[ \t]+(?:to|until|through|till)|[ \t]*[-–])[ \t]*$/i,
    );
    if (!separator) continue;
    const clauseStart =
      Math.max(
        before.lastIndexOf("\n", separator.index! - 1),
        before.lastIndexOf(";", separator.index! - 1),
      ) + 1;
    // Try complete spans from the outer clause first. Commas and periods can
    // delimit an earlier clock, but can also belong to a written date/year.
    const starts = [
      clauseStart,
      ...[
        ...before.slice(clauseStart, separator.index).matchAll(/[,.!?]/g),
      ].map((boundary) => clauseStart + boundary.index! + 1),
    ];
    const candidate = starts.flatMap((start) => {
      const rawDate = before.slice(start, separator.index);
      if (rawDate.length > 100) return [];
      const dateText = rawDate.trim();
      const dates = parser.parse(dateText, ref, { timezones: timezoneHints });
      return dates.length === 1 &&
        !dates[0].end &&
        !dates[0].start.isCertain("hour") &&
        !dates[0].start.isCertain("minute") &&
        (dates[0].start.isCertain("day") ||
          dates[0].start.isCertain("weekday") ||
          dates[0].start.isCertain("month")) &&
        dates[0].index === 0 &&
        dates[0].text.trim() === dateText
        ? [{ start, rawDate, dateText, dates }]
        : [];
    })[0];
    if (!candidate) continue;
    const { start, rawDate, dateText, dates } = candidate;
    const date = dates[0] as ParsingResult;
    date.index = start + rawDate.indexOf(dateText);
    if (preservedDates.some((saved) => saved.index === date.index)) continue;
    preservedDates.push(date);
    parserText =
      parserText.slice(0, date.index) +
      " ".repeat(date.text.length) +
      parserText.slice(date.index + date.text.length);
  }
  for (const prefix of prefixes) {
    if (preservedDates.some((date) => prefixAt(date.index) === prefix))
      continue;
    const adjacent = text.slice(
      prefix.end,
      Math.min(
        prefix.end + 100,
        prefixes.find((next) => next.index > prefix.index)?.index ??
          text.length,
      ),
    );
    const isolatedDate = adjacent.match(
      /^(.+?)(?:\r?\n|[ \t]+(?:to|until|through|till)[ \t]*$|[ \t]*[-–][ \t]*$)/i,
    );
    if (isolatedDate) {
      const dateText = isolatedDate[1].trim();
      const dates = parser.parse(dateText, ref, { timezones: timezoneHints });
      if (
        dates.length === 1 &&
        !dates[0].end &&
        (dates[0].start.isCertain("day") ||
          dates[0].start.isCertain("weekday") ||
          dates[0].start.isCertain("month")) &&
        !dates[0].start.isCertain("hour") &&
        !dates[0].start.isCertain("minute") &&
        dates[0].index === 0 &&
        dates[0].text.trim() === dateText
      ) {
        const date = dates[0] as ParsingResult;
        date.index = prefix.end + adjacent.indexOf(dateText);
        preservedDates.push(date);
        parserText =
          parserText.slice(0, date.index) +
          " ".repeat(date.text.length) +
          parserText.slice(date.index + date.text.length);
        continue;
      }
    }
    const qualifier = adjacent.match(IANA_TOKEN);
    const qualifierSpan = qualifier
      ? boundedQualifierSpan(adjacent.slice(qualifier.index))
      : undefined;
    const afterQualifiers = qualifierSpan
      ? adjacent.slice(qualifier!.index! + qualifierSpan.length)
      : "";
    if (
      !qualifier ||
      !qualifierSpan ||
      !(
        /^(?:\s+(?:to|until|through|till)|[ \t]*[-–])\s*/i.test(
          afterQualifiers,
        ) || /^[ \t]*(?:$|[,;.!?\n])/.test(afterQualifiers)
      )
    )
      continue;
    const dateText = adjacent
      .slice(0, qualifier.index)
      .replace(/\s+(?:in|at)\s*$/i, "")
      .trim();
    const dates = parser.parse(dateText, ref, { timezones: timezoneHints });
    if (
      dates.length !== 1 ||
      dates[0].end ||
      (!dates[0].start.isCertain("day") &&
        !dates[0].start.isCertain("weekday")) ||
      dates[0].start.isCertain("hour") ||
      dates[0].start.isCertain("minute") ||
      dates[0].index !== 0 ||
      dates[0].text.trim() !== dateText
    )
      continue;
    // Preserve the isolated complete date before masking it too: a month-name
    // overlap can otherwise discard its leading day and lose the prefix owner.
    const date = dates[0] as ParsingResult;
    date.index = prefix.end + adjacent.indexOf(dateText);
    const spanEnd = prefix.end + qualifier.index! + qualifierSpan.length;
    date.text =
      parserText.slice(date.index, prefix.end + qualifier.index!) +
      " ".repeat(qualifierSpan.length);
    preservedDates.push(date);
    parserText =
      parserText.slice(0, date.index) +
      " ".repeat(spanEnd - date.index) +
      parserText.slice(spanEnd);
  }
  // A date that cannot be read is hidden, so that no part of it is taken for
  // another date, and the times that it would have dated are left out below.
  const unread = unreadDates(text);
  const hide = ({ index, end }: UnreadDate) => {
    parserText =
      parserText.slice(0, index) +
      " ".repeat(end - index) +
      parserText.slice(end);
  };
  unread.forEach(hide);
  let native = parser.parse(parserText, ref, { timezones: timezoneHints });
  const unmatched = unmatchedDays(text, (at, weekday) =>
    [...native, ...preservedDates].some(
      ({ index, text: own, start }) =>
        index <= at &&
        at < index + own.length &&
        start.isCertain("day") &&
        componentDate(start).dayOfWeek % 7 === weekday,
    ),
  );
  if (unmatched.length) {
    unmatched.forEach(hide);
    unread.push(...unmatched);
    unread.sort((a, b) => a.index - b.index);
    native = parser.parse(parserText, ref, { timezones: timezoneHints });
  }
  for (const nativeResult of native) {
    const result = nativeResult as ParsingResult;
    const leading = result.text.match(/^\s+/)?.[0].length ?? 0;
    // Casual clocks can include preceding whitespace or masked heading text.
    // Their actual token owns the context boundary and original excerpt.
    if (leading) {
      result.index += leading;
      result.text = result.text.slice(leading);
    }
  }
  const parsed = [...native, ...preservedDates].sort(
    (a, b) => a.index - b.index,
  );
  const warnings: string[] = unread.flatMap(({ quiet, warning }) =>
      quiet ? [] : [warning],
    ),
    results: TimeResult[] = [];
  for (const result of parsed) {
    const wrong = wrongWeekday(text, result);
    if (wrong)
      warnings.push(
        `${wrong.date.toLocaleString("en-AU", { dateStyle: "long" })} is a ${dayNameOf(wrong.date.dayOfWeek)}, not a ${dayNameOf(wrong.weekday)}. Check the date in your message.`,
      );
  }
  const invalidOffsets = [...text.matchAll(OFFSET_TOKEN)].filter(
    (m) => !explicitZones(m[0])?.length,
  );
  invalidOffsets.forEach((m) =>
    warnings.push(`Invalid timezone offset ${m[0]}. Correct it and try again.`),
  );
  const vague = [
    ...text.matchAll(
      /\b(?:(?:half|quarter)\s+(?:past|to)\s+(?:noon|midnight|\d{1,2}(?:\s*[ap]m)?)|\d{1,2}ish)\b/gi,
    ),
  ];
  vague.forEach((m) =>
    warnings.push(
      `“${m[0]}” needs a clear clock time. Replace it with a time such as 3:30pm.`,
    ),
  );
  if (/\b(?:EOD|COB)\b/i.test(text))
    warnings.push(
      "EOD/COB does not specify a clock time. Replace it with the intended time.",
    );
  type DateOwner = {
    date: TemporalTypes.PlainDate;
    choice: ZoneChoice;
    referenceUsed: boolean;
    yearAssumed: boolean;
  };
  let contextOwners: DateOwner[] | undefined;
  let contextOwnerIndex: number | undefined;
  let unprefixedHeading = false;
  let contextDate: TemporalTypes.PlainDate | undefined,
    contextText = "",
    contextStart: ParsedComponents | undefined,
    contextNumeric = false,
    contextOrder = options.dateOrder || "mdy",
    contextParagraph = -1,
    previousEnd = 0;
  const clearContext = () => {
    contextDate = undefined;
    contextOwners = undefined;
    contextOwnerIndex = undefined;
    unprefixedHeading = false;
    contextText = "";
    contextNumeric = false;
  };
  const hasTime = parsed.some((r) => r.start.isCertain("hour"));
  const rejected = new Set<number>();
  const startOf = (index: number) =>
    prefixAt(parsed[index].index)?.index ?? parsed[index].index;
  const linked = parsed.map(
    (r, index) =>
      index + 1 < parsed.length &&
      r.start.isCertain("hour") &&
      parsed[index + 1].start.isCertain("hour") &&
      sameList(text.slice(r.index + r.text.length, startOf(index + 1))),
  );
  const relativeDay = (c: ParsedComponents) =>
    [...c.tags()].some((tag) =>
      /^casualReference\/(?!now|noon|midnight|morning|afternoon|evening)/.test(
        tag,
      ),
    );
  const statesDay = (c: ParsedComponents) =>
    !c.tags().has("casualReference/now") &&
    (c.isCertain("day") || c.isCertain("weekday") || relativeDay(c));
  const datedAt = parsed.flatMap(({ index, start }) =>
    statesDay(start) ? [index] : [],
  );
  /** The unread date that a time would have taken, as the last one before it in
   * its paragraph or the next one on its line. */
  const unreadDateOf = ({
    index,
    text: own,
    start,
    end,
  }: (typeof parsed)[number]) => {
    if (
      !unread.length ||
      !start.isCertain("hour") ||
      statesDay(start) ||
      (end && statesDay(end))
    )
      return;
    const datedBetween = (from: number, to: number) =>
      datedAt.some((at) => at >= from && at < to);
    const line = text.lastIndexOf("\n", index) + 1;
    // Only the nearest on each side can be this time's own.
    const following = unread.findIndex((date) => date.index >= index);
    const [earlier, later] = [
      unread[following < 0 ? unread.length - 1 : following - 1],
      unread[following],
    ];
    return [earlier, later]
      .filter((date) => !!date)
      .filter((date) =>
        date.index < index
          ? !/\n\s*\n/.test(text.slice(date.end, index)) &&
            // "Friday, May 15 (Freitag) 3pm" is already dated.
            !datedBetween(
              date.quiet ? Math.min(line, date.index) : date.end,
              index,
            )
          : !/[\n;]|[.!?]\s/.test(text.slice(index + own.length, date.index)) &&
            !datedBetween(line, date.index),
      )
      .at(-1);
  };
  // "This evening 7pm" names today, while "evening 7pm" names no day.
  const dated = parsed.map(
    (r) =>
      statesDay(r.start) ||
      /\bthis[ \t]+(?:morning|afternoon|evening)\b/i.test(r.text),
  );
  const clockFirst =
    /^(?:at[ \t]|from[ \t])?(?:\d{1,2}[:.\d]*[ \t]?(?:[ap]\.?m\b|(?=[ \t]|$|[-–]))|noon|midnight)/i;
  // The zone in "8pm and 10pm EST", which the first time leaves out.
  const laterZones: (string | undefined)[] = [];
  // "9am, 11am and 3pm server time": the name covers all three.
  const laterUnnamed: (string | undefined)[] = [];
  const unnamedAfter = (index: number) =>
    text
      .slice(parsed[index].index + parsed[index].text.length)
      .match(UNNAMED_ZONE)?.groups!.name;
  const zoneAfterClock = new RegExp(
    `^(.{0,30}?(?:${clockEnd}))[ \\t]{0,3}\\(?(${zoneToken})(?![\\w/])`,
    "i",
  );
  for (let i = parsed.length - 2; i >= 0; i--) {
    if (!linked[i]) continue;
    const following = parsed[i + 1];
    const gap = text.slice(
      parsed[i].index + parsed[i].text.length,
      following.index,
    );
    if (!/^\s*(?:,|&|,?\s*\b(?:and|or)\b)\s*$/i.test(gap)) continue;
    const owned = text
      .slice(following.index, parsed[i + 2] ? startOf(i + 2) : text.length)
      .split(/\n|[.;!?](?!\d|m\b)/)[0];
    const token = owned.match(zoneAfterClock)?.[2];
    laterZones[i] =
      token && explicitZones(token)?.length
        ? token
        : (cityAfterClock(owned) ?? laterZones[i + 1]);
    laterUnnamed[i] = unnamedAfter(i + 1) ?? laterUnnamed[i + 1];
  }
  // The weekday in "April 9 (Thu) 15:00" describes a date and does not set one.
  const describesDate = (index: number) => {
    const before = parsed[index - 1];
    return (
      !!before &&
      before.start.isCertain("day") &&
      !before.start.isCertain("hour") &&
      parsed[index].start.isCertain("weekday") &&
      !parsed[index].start.isCertain("day") &&
      /^[ \t,([]*$/.test(
        text.slice(before.index + before.text.length, parsed[index].index),
      )
    );
  };
  const anyZone = new RegExp(`(?<![\\w/])(?:${zoneToken})(?![\\w/])`);
  const dayBefore: (number | undefined)[] = [],
    dayAfter: (number | undefined)[] = [];
  parsed.forEach((_, i) => {
    if (linked[i - 1]) dayBefore[i] = dated[i - 1] ? i - 1 : dayBefore[i - 1];
  });
  for (let i = parsed.length - 2; i >= 0; i--)
    if (linked[i]) dayAfter[i] = dated[i + 1] ? i + 1 : dayAfter[i + 1];
  /** The instants of a dated time in a list, read ahead of its own turn. */
  const readAhead = (index: number): string[] => {
    const { start } = parsed[index];
    const end = parsed[index + 1] ? startOf(index + 1) : text.length;
    const token = text.slice(parsed[index].index, end).match(anyZone);
    const zone = token && explicitZones(token[0])?.[0]?.zone;
    return civilInstants(
      componentDate(start)
        .add({ days: endsItsDate(start) ? 1 : 0 })
        .toPlainDateTime({
          hour: start.get("hour") || 0,
          minute: start.get("minute") || 0,
        }),
      zone || options.sourceZone,
    ).instants;
  };
  /**
   * The listed time whose date an undated one shares: "10am PT / 1pm ET on 19
   * May", "Friday 8pm EST / 5pm PST". In "9am UTC, 10am UTC tomorrow" only a
   * time naming the same moment may take the later date, so it is `strict`.
   */
  const dateNeighbour = (
    index: number,
    headed: boolean,
  ): { index: number; ahead?: string[]; strict?: boolean } | undefined => {
    if (dated[index] || parsed[index].end?.isCertain("day")) return;
    const after = dayAfter[index],
      before = dayBefore[index];
    // A date written before the next clock belongs to that clock alone.
    // "1pm ET | 2am KST Sat" under a date heading marks only the second.
    if (
      after !== undefined &&
      clockFirst.test(parsed[after].text) &&
      (parsed[after].start.isCertain("day") || !headed)
    ) {
      const separator = text
        .slice(
          parsed[index].index + parsed[index].text.length,
          startOf(index + 1),
        )
        .replace(anyZone, "");
      return {
        index: after,
        ahead: readAhead(after),
        strict: !(
          (parsed[after].start.isCertain("day") &&
            !relativeDay(parsed[after].start)) ||
          (laterZones[index] && !anyZone.test(parsed[index].text)) ||
          /[/|=~\t]|^[ ]*or[ ]*$/i.test(separator)
        ),
      };
    }
    if (before !== undefined) return { index: before };
    // "3pm in the office tomorrow", "3pm at Starbucks on Friday".
    const next = parsed[index + 1];
    return next &&
      !headed &&
      !next.start.isCertain("hour") &&
      statesDay(next.start) &&
      PLACE_BETWEEN.test(
        text.slice(
          parsed[index].index + parsed[index].text.search(/\d[^\d]*$/),
          next.index,
        ),
      )
      ? { index: index + 1 }
      : undefined;
  };
  /** The date an undated time takes from its neighbour in the list. */
  const listedDate = (
    neighbour: { index: number },
    reference: { instant: Date; timezone: number },
    zone: string,
    from: number,
  ) => {
    const { start, text: own } = parsed[neighbour.index];
    let date = componentDate(start),
      referenceUsed = usesReferenceDate(start);
    if (contextDate && describesDate(neighbour.index)) date = contextDate;
    else if (
      contextDate &&
      start.isCertain("weekday") &&
      !start.isCertain("day")
    )
      date = weekdayNear(
        contextDate,
        start.get("weekday")!,
        /^\W*\d/.test(own) ? 1 : 0,
      );
    else if (!start.isCertain("day")) {
      // Read "tomorrow" again in this time's own zone.
      const again = parser.parse(own, reference, { timezones: timezoneHints });
      if (again[0]) {
        // A weekday already passed has its date; one ahead still follows.
        date =
          (neighbour.index < from && weekdayPlace(start)
            ? (weekdays.get(zone) ?? [...weekdays.values()][0])
            : undefined) ?? settled(again[0].start, start, zone);
        referenceUsed = usesReferenceDate(again[0].start);
      }
    }
    return { date, referenceUsed };
  };
  /** Whether a clock names the same moment as the dated one it stands beside. */
  const sameMoment = (
    neighbour: { index: number; ahead?: string[] },
    clock: ParsedComponents,
    zones: string[],
  ) => {
    const { start } = parsed[neighbour.index];
    const hour = clock.get("hour") || 0,
      minute = clock.get("minute") || 0;
    // "3pm UTC and 3pm UTC tomorrow" is two moments, not one said twice.
    if (start.get("hour") === hour && (start.get("minute") || 0) === minute)
      return false;
    return zones.some((zone) =>
      [0, 1, -1].some((days) =>
        civilInstants(
          componentDate(start).add({ days }).toPlainDateTime({ hour, minute }),
          zone,
        ).instants.some((instant) => neighbour.ahead?.includes(instant)),
      ),
    );
  };
  // Instants of the linked times before this one, to spot a day boundary.
  const quoted = new Map<TimeResult, Repeat>();
  /** The repeating days that each time falls under, if it names no day itself. */
  const repeatOf: (Repeat | undefined)[] = [];
  /** The first day of "Daily at 9am ET, April 13-17". */
  const repeatsFrom: (TemporalTypes.PlainDate | undefined)[] = [];
  /** Times whose repeating days are written after a later time. */
  const borrowed = new Set<number>();
  if (repeats.length) {
    const leading = repeats.filter(({ trailing }) => !trailing);
    const trailing = repeats.filter(({ trailing }) => trailing);
    let heading: Repeat | undefined,
      from = 0;
    parsed.forEach(({ index: at, text: own, start }, i) => {
      while (leading.length && leading[0].start < at + own.length) {
        heading = leading.shift()!;
        from = heading.end;
      }
      // A sentence, a paragraph or another day ends the repeating days.
      if (/[.!?](?:\s|$)|\n[ \t]*\n/.test(text.slice(from, at)))
        heading = undefined;
      from = Math.max(from, at);
      if (statesDay(start)) {
        if (!heading || at > heading.end) heading = undefined;
      } else repeatOf[i] = heading;
    });
    for (let i = parsed.length - 1; i >= 0; i--) {
      const { index: at, text: own, start } = parsed[i];
      if (statesDay(start)) continue;
      const next = parsed[i + 1]?.index ?? text.length;
      while (trailing.length && trailing.at(-1)!.start >= next) trailing.pop();
      const after = trailing.at(-1);
      if (
        after &&
        after.start >= at &&
        !/[.!?\n]/.test(text.slice(at + own.length, after.start))
      )
        repeatOf[i] = after;
      else if (!repeatOf[i] && linked[i] && repeatOf[i + 1]?.trailing) {
        repeatOf[i] = repeatOf[i + 1];
        borrowed.add(i);
      }
    }
    for (let i = parsed.length - 2; i >= 0; i--) {
      const repeat = repeatOf[i];
      const next = parsed[i + 1];
      if (!repeat) continue;
      if (linked[i] && repeatOf[i + 1] === repeat) {
        repeatsFrom[i] = repeatsFrom[i + 1];
        continue;
      }
      const end = Math.max(
        parsed[i].index + parsed[i].text.trimEnd().length,
        repeat.end,
      );
      if (!next.start.isCertain("day") || next.start.isCertain("hour"))
        continue;
      const joint = text
        .slice(end, next.index)
        .replace(/[ \t]{3,}/g, "  ")
        .replace(anyZone, "")
        .match(
          /^[ \t)]*[,(–:-]?[ \t]*((?:starting|starts|beginning|from|effective|commencing)[ \t]{1,2}(?:on[ \t])?)?$/i,
        );
      // "Daily 9am ET (April 13 cancelled)" does not start on that day.
      const excepted = (next.end ? RANGE_OFF : DAY_OFF).test(
        text.slice(next.index + next.text.trimEnd().length),
      );
      const date = componentDate(next.start);
      // "Starting March 2", read in April, has started: it is not next March.
      const passed =
        !next.start.isCertain("year") &&
        Temporal.Instant.from(now)
          .toZonedDateTimeISO(options.sourceZone)
          .toPlainDate()
          .until(date).days > 183;
      if (joint && (joint[1] || !excepted) && !passed) repeatsFrom[i] = date;
    }
  }
  /** The next of its days on which a repeating time has not passed. */
  const nextRepeat = (
    { days }: Repeat,
    { start, end }: (typeof parsed)[number],
    zone: string,
    heading: TemporalTypes.PlainDate | undefined,
    half?: 0 | 12,
  ): TemporalTypes.PlainDate => {
    const here = Temporal.Instant.from(now)
      .toZonedDateTimeISO(zone)
      .toPlainDateTime();
    const today = here.toPlainDate();
    const from =
      heading && Temporal.PlainDate.compare(heading, today) > 0
        ? heading
        : today;
    const hour = start.get("hour") ?? 0;
    const begins = {
      hour: half === undefined ? hour : (hour % 12) + half,
      minute: start.get("minute") ?? 0,
    };
    const lasts = !end
      ? 0
      : half === undefined
        ? componentDate(start)
            .toPlainDateTime({ ...begins })
            .until(
              componentDate(end).toPlainDateTime({
                hour: end.get("hour") ?? 0,
                minute: end.get("minute") ?? 0,
              }),
            )
            .total("minutes")
        : (((end.get("hour") ?? 0) - hour + 24) % 12 || 12) * 60;
    return Array.from({ length: 9 }, (_, i) => from.add({ days: i })).find(
      (date) =>
        days.has(date.dayOfWeek % 7) &&
        Temporal.PlainDateTime.compare(
          date.toPlainDateTime(begins).add({ minutes: lasts }),
          here,
        ) >= 0,
    )!;
  };
  const endOfClock = ({ index, text: own }: (typeof parsed)[number]) =>
    index + own.length - own.match(/\D*$/)![0].length;
  const endHalvesOf = ({ text: own }: (typeof parsed)[number]): (0 | 12)[] => {
    const rest = own.replace(/^[^]*?:00:00/, "");
    return /\b(?:morning|breakfast)\b/i.test(rest)
      ? [0]
      : /\b(?:afternoon|evening|tonight|night|dinner)\b/i.test(rest)
        ? [12]
        : [0, 12];
  };
  /** Whether the end of a range from a bare hour states its own clock or date. */
  const endOf = ({ text: own, start, end }: (typeof parsed)[number]) => {
    const rest = own
      .split(/\d{1,2}:00:00/)
      .slice(1)
      .join(" ");
    if (UNTIL.test(rest)) return "clock";
    return end && statesOwnDay(rest, start, end) ? "date" : undefined;
  };
  const colonHalves = readColonClocks(
    text,
    parsed.map((result) => ({ ...result, dated: statesDay(result.start) })),
  );
  /** The halves of the day that "8-11 EST" may mean. */
  const halvesOf = (index: number): (0 | 12)[] | undefined => {
    const { index: at, text: own } = parsed[index];
    let clocks = [...own.matchAll(/(?<!\d)(\d{1,2}):00:00\b/g)];
    if (
      !clocks.length ||
      clocks.some((clock) =>
        written(
          at + clock.index!,
          at + clock.index! + clock[0].length,
        ).text.includes(":"),
      )
    ) {
      // "5:00 EST" leaves the half open as "5 EST" does.
      const half = colonHalves[index];
      if (half !== "open") return half;
      clocks = [...own.matchAll(COLON_CLOCK)];
    }
    // "At 12 ET tonight" is midnight.
    if (endsItsDate(parsed[index].start)) return [0];
    // "9am to 5 ET": only the end is bare, and it follows the start.
    if (
      parsed[index].end &&
      /(?:\d[ \t]?[AaPp]\.?[Mm]\b\.?|:\d\d|\b[Aa]t[ \t]\d{1,2}|\d[ \t]?[A-Z]{2,5}|[Nn]oon|[Mm]idnight)[^\n\d]{0,12}?(?:\b(?:to|until|till)\b|[-–—])[^\n]*$/.test(
        own.slice(0, clocks[0].index),
      )
    )
      return;
    if (clocks[0][1] === "12" && !UNTIL.test(own)) return [0, 12];
    // The nearest "tonight" or "morning" that no other time has taken.
    let previous = index - 1;
    while (previous >= 0 && !/\d/.test(parsed[previous].text)) previous--;
    let following = index + 1;
    while (parsed[following] && !/\d/.test(parsed[following].text)) following++;
    // An end with its own date does not speak for the start.
    const closing =
      endOf(parsed[index]) === "date" ? clocks[0] : clocks.at(-1)!;
    const last = at + closing.index! + closing[0].length;
    const first = at + clocks[0].index!;
    const line = text.lastIndexOf("\n", first) + 1;
    const said = (part: string) =>
      [
        ...part
          .replace(/\bgood[ \t](?:morning|afternoon|evening|night)\b/gi, "")
          .matchAll(
            /\b(?:(morning|breakfast)|afternoon|evening|tonight|night|dinner)\b/gi,
          ),
      ].map((match): 0 | 12 => (match[1] ? 0 : 12));
    // Its own words: after the last time, and after the last clause break.
    const onLine = previous >= 0 && endOfClock(parsed[previous]) > line;
    const before = text
      .slice(onLine ? endOfClock(parsed[previous]) : line, last)
      .replace(/^[^]*[.!?][ \t]/, "")
      // "tonight to tomorrow at 9 ET": the end of a range has its own day.
      .replace(BEFORE_END_DATE, "");
    const clause = before.match(/[,;|][^,;|]*$/)?.[0];
    const unclaimed = onLine
      ? text.slice(
          Math.max(
            line,
            parsed[previous].index + parsed[previous].text.trimEnd().length,
          ),
          last,
        )
      : before;
    const after = text.slice(
      last,
      parsed[following] &&
        parsed[following].index + parsed[following].text.search(/\d/),
    );
    const half =
      // "8 ET tonight" says more than "This morning we agreed on 8 ET".
      said(
        text
          .slice(last, last + 80)
          .replace(
            /^[ \t]?(?:\((?=[^\s)]+\)))?(?:(?!T(?:onight|his|omorrow)|Morning|Afternoon|Evening)[A-Z][\w/+:-]*\)?[ \t]?){0,2}(?:time\b)?/,
            "",
          )
          .match(
            // After a comma or a bracket it must stand alone: in "8 ET, dinner at
            // 7 ET" it belongs to the next event.
            HALF_AFTER,
          )?.[0] ?? "",
      )[0] ??
      said(clause ?? unclaimed).at(-1) ??
      said(
        after.split(/[\n.,;!?/|→•·–—]| - |\b(?:and|or|then|but)\b/, 1)[0],
      )[0] ??
      // "Tonight, 8 ET", "Friday morning, April 10, at 9 ET".
      (onLine
        ? undefined
        : said(text.slice(line, first).match(HALF_BEFORE_DATE)?.[0] ?? "")[0]);
    if (half !== undefined) return [half];
    // In "9 ET until 5pm" the end says which half the start is in.
    const until = own
      .slice(clocks[0].index! + clocks[0][0].length)
      .match(UNTIL);
    if (until && parsed[index].end) {
      const minutes = ({ start, end }: (typeof parsed)[number]) =>
        ((end!.get("hour") ?? 0) - ((start.get("hour") ?? 0) % 12)) * 60 +
        (end!.get("minute") ?? 0);
      const length = (minutes(parsed[index]) + 1440) % 1440;
      return [length > 0 && length <= 720 ? 0 : 12];
    }
    return [0, 12];
  };
  // "9 ET – tomorrow morning" has one clock, so it is not a range.
  parsed.forEach((result, i) => {
    if (
      result.end &&
      !result.end.isCertain("hour") &&
      !/\d|\bnoon|midnight/i.test(result.text.replace(/^[^]*?:00:00/, "")) &&
      halvesOf(i)
    )
      (result as { end?: ParsedComponents }).end = undefined;
  });
  // The dates of the last weekday named, by timezone.
  let weekdays = new Map<string, TemporalTypes.PlainDate>(),
    ownWeekdays = new Map<string, TemporalTypes.PlainDate>();
  const settled = (
    own: ParsedComponents,
    whole: ParsedComponents,
    zone: string,
  ) =>
    settledDate(
      own,
      whole,
      Temporal.Instant.from(now).toZonedDateTimeISO(zone).toPlainDate(),
      weekdays.get(zone) ?? [...weekdays.values()][0],
    );
  let listInstants: string[] = [],
    ownInstants: string[] = [];

  for (let i = 0; i < parsed.length; i++) {
    const r = parsed[i],
      block = paragraph(text, r.index);
    // "8pm ET Fridays, 5pm PT" is one moment, however the two are joined.
    const besideRepeat =
      !!repeatOf[i - 1] &&
      !/[.!?](?:\s|$)|\n[ \t]*\n/.test(
        text.slice(parsed[i - 1].index + parsed[i - 1].text.length, r.index),
      );
    listInstants =
      linked[i - 1] || besideRepeat ? [...listInstants, ...ownInstants] : [];
    ownInstants = [];
    if (ownWeekdays.size) weekdays = ownWeekdays;
    ownWeekdays = new Map();
    const prefix = prefixAt(r.index);
    const sourceIndex = prefix?.index ?? r.index;
    const matchedText = text.slice(sourceIndex, r.index + r.text.length);
    const prior = parsed[i - 1];
    // Long runs of spaces would make the patterns below slow.
    const priorSuffix = prior
      ? text
          .slice(prior.index + prior.text.length, sourceIndex)
          .replace(/[ \t]{3,}/g, "  ")
          .replace(/\n{3,}/g, "\n\n")
      : "";
    const qualifiedRange =
      prior &&
      !prior.end &&
      (/^\s+[\p{L}\d_ /.'+−:-]+?(?:\s+(?:to|until|through|till)|[ \t]*[-–])\s*$/iu.test(
        priorSuffix,
      ) ||
        /^(?:\s+(?:to|until|through|till)|[ \t]*[-–])\s*$/i.test(priorSuffix));
    const priorResults = qualifiedRange
      ? results.filter(
          (result) =>
            result.sourceIndex ===
              (prefixAt(prior.index)?.index ?? prior.index) && result.instant,
        )
      : [];
    const resultStart = results.length;
    // Qualified ranges can arrive as separate parses. Keep their rejection
    // state even when the first endpoint never produced a usable result.
    const reject = () => {
      if (
        contextOwnerIndex === r.index ||
        (qualifiedRange && contextOwnerIndex === prior.index) ||
        (prefix &&
          (r.start.isCertain("day") || r.start.isCertain("weekday")) &&
          !r.start.tags().has("casualReference/now"))
      )
        clearContext();
      rejected.add(r.index);
      const ranges = new Set(
        priorResults.flatMap((result) =>
          result.rangeId ? [result.rangeId] : [],
        ),
      );
      for (let index = results.length - 1; index >= 0; index--)
        if (
          index >= resultStart ||
          priorResults.includes(results[index]) ||
          (results[index].rangeId && ranges.has(results[index].rangeId!))
        )
          results.splice(index, 1);
    };
    if (qualifiedRange && rejected.has(prior.index)) {
      reject();
      continue;
    }
    const undated = unreadDateOf(r);
    if (undated) {
      warnings.push(undated.warning);
      reject();
      continue;
    }
    if (
      prefix &&
      /^[A-Z]{2,5}$/.test(prefix.text) &&
      !explicitZones(prefix.text)
    ) {
      warnings.push(
        `Unknown timezone ${prefix.text}. Correct or remove it, then choose a source timezone.`,
      );
      reject();
      continue;
    }
    if (
      invalidOffsets.some(
        (m) =>
          r.index <= m.index! + m[0].length &&
          (r.index + r.text.length >= m.index! ||
            !text.slice(r.index + r.text.length, m.index).trim()),
      )
    ) {
      reject();
      continue;
    }
    if (
      vague.some(
        (m) =>
          r.index < m.index! + m[0].length &&
          r.index + r.text.length > m.index!,
      )
    ) {
      reject();
      continue;
    }
    if (
      (block !== contextParagraph &&
        !(unprefixedHeading && !text.slice(previousEnd, sourceIndex).trim())) ||
      startsAfterUnrelatedDate(r.start) ||
      /[!?]|\.(?:\s|$|(?=[A-Za-z]))/.test(text.slice(previousEnd, r.index))
    ) {
      clearContext();
      contextParagraph = block;
    }
    const suffixEnd = Math.min(
      parsed[i + 1]
        ? (prefixAt(parsed[i + 1].index)?.index ?? parsed[i + 1].index)
        : text.length,
      r.index + r.text.length + 100,
    );
    const suffix = text
      .slice(r.index + r.text.length, suffixEnd)
      .split(/\n|[.;!?]|,(?!\s*\d)/)[0]
      .replace(/(?:\s+(?:to|until|through|till)|[ \t]*[-–])\s*$/i, "");
    // Chrono treats case-insensitive "at" as the regional AT abbreviation and
    // may include it in the clock span. Reattach the connector to its original
    // suffix unless it is exactly uppercase AT, which retains zone semantics.
    const consumedAt =
      /\bat\s*$/i.test(r.text) &&
      !/\bAT\s*$/.test(r.text) &&
      /^\s+[\p{L}]/u.test(suffix);
    const qualifierSuffix = consumedAt ? ` at${suffix}` : suffix;
    previousEnd = r.index + r.text.length;
    const explicitDate =
      r.start.isCertain("day") || (!!prefix && r.start.isCertain("weekday"));
    const dateOnly = !r.start.isCertain("hour") && !r.start.isCertain("minute");
    const dateSpan = dateOnly
      ? parser.parse(r.text.trim(), ref, { timezones: timezoneHints })[0]
      : undefined;
    const citySuffix = dateSpan
      ? text.slice(
          r.index + dateSpan.text.trimEnd().length,
          r.index + r.text.length,
        ) + qualifierSuffix
      : qualifierSuffix;
    const dateChoices =
      prefix && (dateOnly || explicitDate)
        ? choicesFor(
            dateOnly ? matchedText : prefix.text,
            dateOnly ? qualifierSuffix : "",
            r.start,
            options.sourceZone,
            warnings,
            true,
          )
        : undefined;
    if (
      dateChoices &&
      (!dateChoices.length ||
        (dateOnly && cityChoices(citySuffix, warnings)?.length === 0))
    ) {
      reject();
      continue;
    }
    const ownStartText =
      prefix && r.start.isCertain("weekday") && !r.start.isCertain("day")
        ? text
            .slice(
              prefix.end,
              r.end
                ? (prefixes.find(
                    (next) =>
                      next.index > r.index &&
                      next.index < r.index + r.text.length,
                  )?.index ??
                    +(
                      [...r.end.tags()]
                        .find((tag) =>
                          tag.startsWith("chronoshift/endpoint-index:"),
                        )
                        ?.split(":")[1] ?? r.index + r.text.length
                    ))
                : r.index + r.text.length,
            )
            .replace(/(?:\s+(?:to|until|through|till)|[ \t]*[-–])\s*$/i, "")
            .trim()
        : undefined;
    // In "EST: 4pm to 5pm Friday" the weekday after the end dates both.
    const weekdayStartText =
      ownStartText && hasWeekday.test(ownStartText) ? ownStartText : undefined;
    const dateOwners: DateOwner[] = (
      dateChoices ??
      (prefix && explicitDate ? explicitZones(prefix.text) : undefined) ?? [
        { zone: options.sourceZone, label: "Date only" },
      ]
    ).map((choice) => {
      const local = prefix
        ? parser.parse(
            weekdayStartText ?? r.text.trim(),
            {
              instant: new Date(now),
              timezone: offsetMinutes(choice.zone, now),
            },
            { timezones: timezoneHints },
          )[0]?.start
        : r.start;
      const components = local ?? r.start;
      return {
        date: settled(components, r.start, choice.zone),
        choice,
        referenceUsed: usesReferenceDate(components),
        yearAssumed: !components.isCertain("year"),
      };
    });
    if (dateOnly && prefix) {
      const ownerZones = [
        ...(matchedText + adjacentQualifier(suffix)).matchAll(
          new RegExp(`\\b(?:${zoneToken})\\b`, "gi"),
        ),
      ].flatMap((token) => explicitZones(token[0]) ?? []);
      const cities = cityChoices(citySuffix, warnings);
      const prefixChoices = explicitZones(prefix.text) ?? [];
      const cityConflict = cities?.some((city) =>
        dateOwners.some(({ choice, date }) => {
          if (!/^[+-]/.test(choice.zone))
            return zoneIdentity(choice.zone) !== zoneIdentity(city.zone);
          // A date-only owner has no selected clock. Accept a fixed/city
          // pairing only when that offset is possible on its written date.
          return !Array.from({ length: 24 }, (_, hour) => hour).some((hour) =>
            civilInstants(
              date.toPlainDateTime({ hour }),
              city.zone,
            ).instants.some(
              (instant) =>
                offsetMinutes(city.zone, instant) ===
                offsetMinutes(choice.zone, instant),
            ),
          );
        }),
      );
      if (
        new Set(ownerZones.map((choice) => zoneIdentity(choice.zone))).size >
          new Set(prefixChoices.map((choice) => zoneIdentity(choice.zone)))
            .size ||
        cityConflict
      ) {
        warnings.push(
          "Conflicting timezones around one time. Keep one source timezone per time and try again.",
        );
        reject();
        continue;
      }
    }
    if (explicitDate && !r.start.tags().has("casualReference/now")) {
      contextOwnerIndex = r.index;
      unprefixedHeading = r.start.tags().has("chronoshift/unprefixed-heading");
      contextDate = dateOwners[0].date;
      contextOwners = prefix
        ? dateOwners.filter(
            (owner, index, all) =>
              all.findIndex((other) => other.date.equals(owner.date)) === index,
          )
        : undefined;
      contextText = r.text;
      contextStart = r.start;
      contextNumeric = hasNumericDate(r.start);
      contextOrder = numericDateOrder(r.start, options.dateOrder || "mdy");
    }
    // "Friday" on a line of its own heads the times below it, within the dates
    // of an earlier heading if there is one.
    if (
      dateOnly &&
      !prefix &&
      !explicitDate &&
      r.start.isCertain("weekday") &&
      /^[^\p{L}\d\n]*$/u.test(
        text.slice(text.lastIndexOf("\n", r.index - 1) + 1, r.index),
      ) &&
      /^[^\p{L}\d\n]*(?:\n|$)/u.test(
        text.slice(r.index + r.text.trimEnd().length),
      )
    ) {
      contextText = contextDate ? "" : r.text;
      contextStart = r.start;
      contextDate = contextDate
        ? weekdayNear(contextDate, r.start.get("weekday")!, 0)
        : componentDate(r.start);
      contextOwners = undefined;
    }
    if (dateOnly) {
      if (!hasTime)
        for (const owner of dateOwners)
          results.push({
            id: `date-${sourceIndex}-${owner.choice.zone}`,
            group: `date-${sourceIndex}`,
            original: prefix ? matchedText.trim() : r.text,
            sourceIndex,
            dateOnly: owner.date.toString(),
            ...(hasNumericDate(r.start)
              ? {
                  numericDate: {
                    date: owner.date.toString(),
                    order: numericDateOrder(
                      r.start,
                      options.dateOrder || "mdy",
                    ),
                  },
                }
              : {}),
            sourceZone: owner.choice.zone,
            sourceLabel: prefix ? owner.choice.label : "Date only",
            interpretation: owner.choice.interpretation,
            assumptions: [
              ...(owner.yearAssumed
                ? [`Year assumed: ${owner.date.year}`]
                : []),
              ...(owner.referenceUsed
                ? [referenceAssumption(now, owner.choice.zone)]
                : []),
            ],
            occurrences: 1,
          });
      continue;
    }
    unprefixedHeading = false;
    contextParagraph = block;
    const zoneSuffix = adjacentQualifier(suffix);
    const leadingZone = zoneSuffix
      .trim()
      .match(/^(?:UTC|GMT)\s*[+\-−][\d:]+|^[A-Z]{2,5}\b/i);
    const original = (
      matchedText +
      (consumedAt ||
      /^\s+(?:(?:[Ii][Nn]|[Aa][Tt])\s+|(?:[A-Z][A-Za-z0-9_+-]*\/))/.test(
        zoneSuffix,
      ) ||
      (leadingZone && explicitZones(leadingZone[0])?.length)
        ? zoneSuffix
        : "")
    ).trim();
    const endpoints: [ParsedComponents, "start" | "end" | undefined][] = [
      [r.start, r.end ? "start" : undefined],
      ...(r.end ? [[r.end, "end"] as [ParsedComponents, "end"]] : []),
    ];
    const zones = [
      ...(matchedText + zoneSuffix).matchAll(
        new RegExp(`\\b(?:${zoneToken})\\b`, "gi"),
      ),
    ].filter((m) => !!explicitZones(m[0]));
    const rangePrefixes = prefixes.filter(
      (p) => p.index >= sourceIndex && p.end < r.index + r.text.length,
    );
    const endIndexTag = [...(r.end?.tags() ?? [])].find((tag) =>
      tag.startsWith("chronoshift/endpoint-index:"),
    );
    const endIndex = endIndexTag ? +endIndexTag.split(":")[1] : undefined;
    const rangeBoundary =
      rangePrefixes.find(
        (p) =>
          p !== prefix &&
          endIndex !== undefined &&
          p.index <= endIndex &&
          (endIndex < p.end || !text.slice(p.end, endIndex).trim()),
      )?.index ??
      endIndex ??
      // Native calendar ranges can inherit their end clock after our early
      // refiner. A distinct masked prefix still owns that endpoint's zone.
      (r.end ? rangePrefixes.find((p) => p !== prefix)?.index : undefined);
    if (prefix || rangePrefixes.length) {
      const owners =
        rangeBoundary === undefined
          ? [zones]
          : [
              zones.filter((zone) => sourceIndex + zone.index! < rangeBoundary),
              zones.filter(
                (zone) => sourceIndex + zone.index! >= rangeBoundary,
              ),
            ];
      if (
        owners.some(
          (owned) =>
            new Set(
              owned.map((zone) =>
                explicitZones(zone[0])!
                  .map((choice) => zoneIdentity(choice.zone))
                  .join("|"),
              ),
            ).size > 1,
        )
      ) {
        warnings.push(
          "Conflicting timezones around one time. Keep one source timezone per time and try again.",
        );
        reject();
        continue;
      }
    }
    const neighbour = dateNeighbour(i, !!contextDate);
    const nextDay = nextDays.some(
      (mark) =>
        mark >= r.index && (!parsed[i + 1] || mark < parsed[i + 1].index),
    );
    // Days added so that this time matches the ones listed beside it.
    let listShift: number | undefined;
    // Decided once, so both ends and every reading of a time share one date.
    let sharesDate: boolean | undefined;
    let invalidEndpoint = false;
    // A time in an unnamed zone is not shown, but its date still heads others.
    let zoneUnnamed = false;
    const firstOwn = results.length;
    const endDateOwners: DateOwner[] = [];
    const repeat = repeatOf[i];
    const repeatStart = repeatsFrom[i] ?? contextDate;
    const halves = halvesOf(i);
    // Where each reading of an hour without am or pm starts.
    const halfStarts = new Map<string, TemporalTypes.PlainDateTime>();
    const repeatDays = new Map<string, TemporalTypes.PlainDate>();
    for (const [c, endpoint] of endpoints) {
      // If both endpoints carry a different abbreviation, resolve each independently.
      const zoneText =
        endpoint === "start" && r.end && !prefix && rangePrefixes.length
          ? zones
              .filter(
                (zone) =>
                  rangeBoundary !== undefined &&
                  sourceIndex + zone.index! < rangeBoundary,
              )
              .map((zone) => zone[0])
              .join(" ")
          : r.end && zones.length > 1
            ? zones[endpoint === "end" ? zones.length - 1 : 0][0]
            : matchedText;
      const endpointPrefix =
        endpoint === "end"
          ? rangePrefixes.length > (prefix ? 1 : 0)
            ? rangePrefixes.at(-1)
            : undefined
          : prefix;
      const isoZoneText = zones
        .filter(
          (token) =>
            rangeBoundary === undefined ||
            sourceIndex + token.index! >= rangeBoundary ===
              (endpoint === "end"),
        )
        .map((token) => token[0])
        .join(" ");
      let choices = choicesFor(
        endpointPrefix?.text ??
          (writtenIsoOffset(c) !== undefined ? isoZoneText : zoneText),
        endpoint === "start" && r.end && (prefix || rangePrefixes.length)
          ? ""
          : qualifierSuffix,
        c,
        options.sourceZone,
        warnings,
        !!endpointPrefix,
      );
      if (choices[0]?.assumption?.startsWith("Source timezone assumed:")) {
        // "3pm in London - 5pm" and "8pm and 10pm EST" write one zone for both.
        const shared = laterZones[i];
        const ownZone = OWN_ZONE_WORDS.test(
          text.slice(r.index + r.text.length, r.index + r.text.length + 20),
        );
        const note = noteFor(notes, r.index + r.text.length)?.token;
        if (shared)
          choices = explicitZones(shared)!.map((choice) => ({
            ...choice,
            assumption: `Timezone from message context: ${choice.label}`,
          }));
        else if (
          !ownZone &&
          priorResults.length === 1 &&
          !priorResults[0].assumptions.some((assumption) =>
            assumption.startsWith("Source timezone assumed:"),
          )
        )
          choices = [
            {
              zone: priorResults[0].sourceZone,
              label: priorResults[0].sourceLabel,
            },
          ];
        else if (!ownZone && note)
          choices = explicitZones(note)!.map((choice) => ({
            ...choice,
            assumption: `Timezone from message context: ${choice.label}`,
          }));
        else {
          const after = text.slice(r.index + r.text.length);
          const name =
            unnamedAfter(i) ??
            text
              .slice(Math.max(0, sourceIndex - 40), sourceIndex)
              .match(UNNAMED_LABEL)?.groups!.name ??
            laterUnnamed[i];
          const server =
            name &&
            /^server/i.test(name) &&
            notes.find((stated) => stated.server);
          if (server)
            choices = explicitZones(server.token)!.map((choice) => ({
              ...choice,
              assumption: `Timezone from message context: ${choice.label}`,
            }));
          else if (name) {
            zoneUnnamed = true;
            // "2pm local time (09:00 GMT)" gives the time in a zone as well.
            if (!WITH_ZONED_CLOCK.test(after))
              warnings.push(
                `The message says "${name}" without a timezone. Replace that with the timezone, such as UTC, and try again.`,
              );
          }
        }
      }
      if (
        endpointPrefix &&
        /^[A-Z]{2,5}$/.test(endpointPrefix.text) &&
        !explicitZones(endpointPrefix.text)
      ) {
        invalidEndpoint = true;
        warnings.push(
          `Unknown timezone ${endpointPrefix.text}. Correct or remove it, then choose a source timezone.`,
        );
        continue;
      }
      if (!choices.length) {
        invalidEndpoint = true;
        continue;
      }
      const qualifier =
        prefix || rangePrefixes.length
          ? cityChoices(
              adjacentQualifier(
                endpoint === "start" && r.end ? "" : qualifierSuffix,
              ),
              warnings,
            )
          : undefined;
      if (qualifier && !qualifier.length) {
        invalidEndpoint = true;
        continue;
      }
      for (const choice of choices) {
        const zoneRef = {
          instant: new Date(now),
          timezone: offsetMinutes(choice.zone, now),
        };
        const local = parser.parse(r.text, zoneRef, {
          timezones: timezoneHints,
        })[0];
        const ownedWeekday =
          endpointPrefix && c.isCertain("weekday") && !c.isCertain("day")
            ? parser.parse(
                endpoint === "end"
                  ? text.slice(endpointPrefix.end, r.index + r.text.length)
                  : (weekdayStartText ?? r.text),
                zoneRef,
                { timezones: timezoneHints },
              )[0]?.start
            : undefined;
        // Native range inheritance can rewrite a weekday's implied date.
        // Resolve its owned span independently, retaining accepted full dates.
        const components =
          ownedWeekday ??
          // "On the 12th" took its month from the rest of the message.
          (local &&
          (c.isCertain("month") ||
            c.isCertain("weekday") ||
            !c.isCertain("day"))
            ? endpoint === "end" && local.end
              ? local.end
              : local.start
            : c);
        const exactNow = components.tags().has("casualReference/now");
        // "In 2 hours" is an instant in every timezone. "2 hours after 3pm"
        // is not, because the clock time it counts from needs one.
        const elapsed =
          components.tags().has("result/relativeDateAndTime") &&
          !/(?:\d|\b)(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|days?|weeks?)\s+(?:before|after|from|since|past)\s+(?!now\b)/i.test(
            r.text,
          );
        const explicitEndpointDate =
          explicitDate ||
          c.isCertain("day") ||
          (!!endpointPrefix && c.isCertain("weekday"));
        const inheritsOwnedStart =
          endpoint === "end" &&
          prefix &&
          explicitDate &&
          !r.start.tags().has("casualReference/now") &&
          !c.isCertain("day") &&
          !c.isCertain("weekday");
        const calendarOwners = inheritsOwnedStart
          ? dateOwners.filter(
              (owner, index, all) =>
                all.findIndex((other) => other.date.equals(owner.date)) ===
                index,
            )
          : !explicitEndpointDate
            ? contextOwners
            : undefined;
        for (const dateOwner of !exactNow && calendarOwners
          ? calendarOwners
          : [undefined]) {
          let selectedDate = settled(components, c, choice.zone);
          let repeated: TemporalTypes.PlainDate | undefined;
          if (endpoint === "end" && weekdayPlace(c) && local) {
            // The end of a weekday range moves with its start.
            const start = componentDate(local.start);
            selectedDate = componentDate(components).add({
              days: start.until(settled(local.start, r.start, choice.zone))
                .days,
            });
          } else if (
            endpoint !== "end" &&
            c.isCertain("weekday") &&
            !c.isCertain("day")
          )
            ownWeekdays.set(choice.zone, selectedDate);
          let assumptions = [
              ...(choice.assumption ? [choice.assumption] : []),
              ...(qualifier?.flatMap((city) =>
                city.assumption ? [city.assumption] : [],
              ) ?? []),
            ],
            referenceUsed = usesReferenceDate(components);
          if (neighbour)
            sharesDate ??=
              !neighbour.strict ||
              sameMoment(
                neighbour,
                components,
                choices.map(({ zone }) => zone),
              );
          const sharedDate =
            neighbour && sharesDate && !explicitEndpointDate
              ? listedDate(neighbour, zoneRef, choice.zone, i)
              : undefined;
          if (exactNow) {
            selectedDate = Temporal.Instant.from(now)
              .toZonedDateTimeISO(choice.zone)
              .toPlainDate();
          } else if (repeat && !explicitEndpointDate) {
            const date = nextRepeat(
              repeat,
              r,
              choice.zone,
              repeatStart,
              halves?.[0],
            );
            repeated = date;
            selectedDate = date.add({
              days: settled(
                local?.start ?? r.start,
                r.start,
                choice.zone,
              ).until(selectedDate).days,
            });
            referenceUsed =
              !repeatStart ||
              Temporal.PlainDate.compare(repeatStart, date) > 0 ||
              !repeatStart.equals(date);
            const label = written(repeat.start, repeat.end).text.replace(
              /\.$/,
              "",
            );
            assumptions.push(`Repeats ${label}: next on ${date}`);
          } else if (inheritsOwnedStart && dateOwner) {
            // The end inherits the accepted start calendar, not a new reading
            // of that start's relative date in the end timezone.
            selectedDate = dateOwner.date.add({
              days: settled(
                local?.start ?? r.start,
                r.start,
                choice.zone,
              ).until(selectedDate).days,
            });
            referenceUsed = dateOwner.referenceUsed;
            if (referenceUsed && dateOwner.choice.zone !== choice.zone)
              assumptions.push(
                `Date context timezone: ${dateOwner.choice.label}`,
              );
            if (!c.isCertain("year") && usesReferenceYear(components))
              assumptions.push(`Year assumed: ${selectedDate.year}`);
          } else if (!explicitEndpointDate && sharedDate) {
            const context = sharedDate.date;
            referenceUsed = sharedDate.referenceUsed;
            selectedDate = context.add({
              days: settled(
                local?.start ?? r.start,
                r.start,
                choice.zone,
              ).until(selectedDate).days,
            });
            assumptions.push(`Date from message context: ${context}`);
          } else if (
            !explicitEndpointDate &&
            contextDate &&
            r.start.isCertain("weekday") &&
            !describesDate(i)
          ) {
            // "2am KST Sat" under a Friday heading names the day after it.
            const trailing = /^\W*\d/.test(r.text);
            const context = weekdayNear(
              contextDate,
              r.start.get("weekday")!,
              trailing ? 1 : 0,
            );
            referenceUsed = false;
            selectedDate = context.add({
              days: settled(
                local?.start ?? r.start,
                r.start,
                choice.zone,
              ).until(selectedDate).days,
            });
            assumptions.push(`Date from message context: ${context}`);
          } else if (!explicitEndpointDate && contextDate) {
            const header = parser.parse(contextText, zoneRef, {
              timezones: timezoneHints,
            })[0];
            const context =
              dateOwner?.date ??
              (header
                ? contextStart
                  ? settled(header.start, contextStart, choice.zone)
                  : componentDate(header.start)
                : contextDate);
            referenceUsed =
              dateOwner?.referenceUsed ??
              (header ? usesReferenceDate(header.start) : referenceUsed);
            if (dateOwner)
              assumptions.push(
                `Date context timezone: ${dateOwner.choice.label}`,
              );
            selectedDate = context.add({
              days: settled(
                local?.start ?? r.start,
                r.start,
                choice.zone,
              ).until(selectedDate).days,
            });
            assumptions.push(`Date from message context: ${context}`);
          } else if (!explicitEndpointDate) {
            assumptions.push(`Date assumed: ${selectedDate}`);
          } else if (!c.isCertain("year") && usesReferenceYear(components)) {
            // An implied range year can inherit the other endpoint's explicit year.
            // Keep relative-date disclosure policy while excluding that false claim.
            assumptions.push(`Year assumed: ${selectedDate.year}`);
          }
          if (referenceUsed)
            assumptions.push(
              referenceAssumption(now, dateOwner?.choice.zone ?? choice.zone),
            );
          // "1am tonight" is on the next calendar date.
          const ownNight = !exactNow && endsItsDate(components);
          if (ownNight) assumptions.push(`Next day after ${selectedDate}`);
          const dt = selectedDate
            .add({ days: ownNight ? 1 : 0 })
            .toPlainDateTime({
              hour: components.get("hour") || 0,
              minute: components.get("minute") || 0,
              second: components.get("second") || 0,
              millisecond: components.get("millisecond") || 0,
            });
          let civil = exactNow
            ? Temporal.Instant.from(now)
                .toZonedDateTimeISO(choice.zone)
                .toPlainDateTime()
                .round({ smallestUnit: "millisecond", roundingMode: "trunc" })
            : dt;
          if (!exactNow && priorResults.length === 1 && !explicitEndpointDate) {
            const start = Temporal.Instant.from(priorResults[0].instant!)
              .toZonedDateTimeISO(priorResults[0].sourceZone)
              .toPlainDateTime();
            civil = start.toPlainDate().toPlainDateTime(dt.toPlainTime());
            if (
              Temporal.PlainTime.compare(
                civil.toPlainTime(),
                start.toPlainTime(),
              ) < 0
            )
              civil = civil.add({ days: 1 });
          }
          // Chrono copies the weekday of "Friday 9am - 5pm" to its end.
          const copiedDay =
            endpoint === "end" &&
            nextDay &&
            dateParts.every((part) => c.get(part) === r.start.get(part));
          if (!exactNow && (copiedDay || !statesDay(c))) {
            const starts =
              endpoint === "end"
                ? results.filter(
                    (result) =>
                      result.sourceIndex === sourceIndex &&
                      result.endpoint === "start",
                  )
                : priorResults;
            const start =
              [...starts]
                .reverse()
                .find((result) => result.sourceZone === choice.zone) ??
              starts[0];
            if (endpoint !== "end" && !explicitDate) {
              // "9pm EST / 6pm PST / 2am GMT" is one moment, so a time that is
              // exactly a day away from its neighbour is on the next date.
              const listed = (days: number) =>
                civilInstants(civil.add({ days }), choice.zone).instants.some(
                  (instant) =>
                    listInstants.includes(instant) ||
                    (!repeat &&
                      !!sharedDate &&
                      neighbour!.ahead?.includes(instant)),
                );
              // The next Monday 9am in Tokyo may be a week after "Sunday 8pm ET".
              // Other repeating days are another event, even at the same hour.
              const shifts =
                repeat && repeat !== repeatOf[i - 1] && !borrowed.has(i)
                  ? []
                  : besideRepeat
                    ? [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7]
                    : [1, -1];
              listShift = listed(0) ? undefined : shifts.find(listed);
              if (besideRepeat && (listShift || listed(0)))
                repeatOf[i] ??= repeatOf[i - 1];
              if (listShift && repeat)
                assumptions = assumptions.filter(
                  (value) => !value.startsWith("Repeats "),
                );
              if (listShift)
                assumptions.push(
                  `Date moved to ${civil.toPlainDate().add({ days: listShift })} to match the time beside it`,
                );
              // "1am-3am GMT next day" beside another time moves both ends.
              else if (nextDay && !start && (!r.end || linked[i - 1])) {
                listShift = 1;
                assumptions.push(`Next day after ${civil.toPlainDate()}`);
              }
            }
            if (listShift) civil = civil.add({ days: listShift });
            else if (nextDay && start) {
              // An overnight range already ends on the next day.
              const next = Temporal.Instant.from(start.instant!)
                .toZonedDateTimeISO(start.sourceZone)
                .toPlainDate()
                .add({ days: 1 });
              if (Temporal.PlainDate.compare(civil.toPlainDate(), next) < 0)
                civil = next.toPlainDateTime(civil.toPlainTime());
            }
          }
          // "Every Sunday 8pm ET / Monday 9am JST" is one moment.
          else if (
            repeatOf[i - 1] &&
            linked[i - 1] &&
            endpoint !== "end" &&
            !c.isCertain("day")
          )
            civil = civil.add({
              days:
                [0, 7, -7].find((days) =>
                  civilInstants(civil.add({ days }), choice.zone).instants.some(
                    (instant) => listInstants.includes(instant),
                  ),
                ) ?? 0,
            });
          // "10pm, 11pm, 1am" under one date keeps it, but says so.
          const earlier = results
            .slice(0, firstOwn)
            .reverse()
            .find(
              (result) => result.instant && result.sourceZone === choice.zone,
            );
          if (
            endpoint !== "end" &&
            earlier &&
            !explicitEndpointDate &&
            !nextDay &&
            civil.hour < 6
          ) {
            const before = Temporal.Instant.from(earlier.instant!)
              .toZonedDateTimeISO(earlier.sourceZone)
              .toPlainDateTime();
            const note =
              before.hour >= 18
                ? `Listed after ${before.toPlainTime().toString({ smallestUnit: "minute" })}, so it may mean the next day`
                : // "11pm, 1am, 2am": the later ones follow the first.
                  earlier.assumptions.find((value) =>
                    value.endsWith("may mean the next day"),
                  );
            if (note && before.toPlainDate().equals(civil.toPlainDate()))
              assumptions.push(note);
          }
          if (priorResults.length)
            priorResults.forEach((result) => {
              result.endpoint = "start";
              result.rangeId = `range-${prior.index}`;
            });
          const dated = civil;
          const endStated = halves && endpoint === "end" && endOf(r);
          // "tonight at 8 ET to tomorrow at 9 ET": the end may be am or pm.
          const endHalves =
            endStated === "date" &&
            components.isCertain("hour") &&
            /:00:00[^]*:00:00/.test(r.text) &&
            (halves!.length === 1 || endHalvesOf(r).length === 1)
              ? endHalvesOf(r)
              : halves;
          for (const half of endHalves ?? [undefined]) {
            let reading: string | undefined;
            let civil = dated;
            let day = repeated;
            if (half !== undefined) {
              const start = endHalves === halves ? half : halves![0];
              const key = `${choice.zone} ${start}`;
              const begun =
                halfStarts.get(key) ??
                // The start may be in another timezone: "8 EST until 11 PT".
                [...halfStarts]
                  .filter(([other]) => other.endsWith(` ${start}`))
                  .map(([other, at]) =>
                    at
                      .toZonedDateTime(other.slice(0, other.lastIndexOf(" ")))
                      .withTimeZone(choice.zone)
                      .toPlainDateTime(),
                  )[0];
              const hour = (components.get("hour") ?? 0) % 12;
              const minute = components.get("minute") ?? 0;
              if (endpoint === "end" && begun && !endStated) {
                civil = begun.add({
                  minutes:
                    (hour * 60 +
                      minute -
                      (begun.hour % 12) * 60 -
                      begun.minute +
                      720) %
                      720 || 720,
                });
                day = repeatDays.get(key) ?? day;
              } else if (endpoint === "end" && begun) {
                // "April 8 at 9 ET to April 9 at 11 ET" keeps its own end.
                if (!components.isCertain("hour"))
                  civil = dated
                    .toPlainDate()
                    .toPlainDateTime(begun.toPlainTime());
                else if (/:00:00 - \d{1,2}:00:00/.test(r.text)) {
                  // "April 13-17, 9-5 ET" is from 9 to 5 on each of its days.
                  const closes = begun.add({
                    hours: (hour - (begun.hour % 12) + 12) % 12 || 12,
                  });
                  civil = dated
                    .toPlainDate()
                    .add({
                      days: begun.toPlainDate().until(closes.toPlainDate())
                        .days,
                    })
                    .toPlainDateTime(closes.toPlainTime());
                } else if (endStated === "date")
                  civil = dated.with({ hour: hour + half });
                // "12 ET to 3am" is three hours, not a day and three hours.
                else if (
                  !r.end?.isCertain("day") &&
                  begun.until(civil, { largestUnit: "hours" }).hours >= 24
                )
                  civil = civil.subtract({ days: 1 });
              } else {
                civil = dated.with({ hour: hour + half });
                if (repeat && repeated) {
                  day = nextRepeat(repeat, r, choice.zone, repeatStart, half);
                  civil = civil.add({ days: repeated.until(day).days });
                  repeatDays.set(key, day);
                }
                halfStarts.set(key, civil);
              }
              if (endHalves!.length > 1)
                reading = `${r.end && endHalves === halves ? "Starting" : "Read as"} ${half ? "pm" : "am"}`;
            }
            // An ISO offset owns this endpoint's instant, even in a repeated hour.
            // A prefix may supply a label only when its offset agrees at that instant.
            const isoOffset = writtenIsoOffset(c);
            const isoInstant =
              isoOffset === undefined
                ? undefined
                : civil
                    .toZonedDateTime(offsetZone(isoOffset))
                    .toInstant()
                    .toString();
            const cityConflict = qualifier?.some((city) => {
              if (!/^[+-]/.test(choice.zone))
                return (
                  zoneIdentity(choice.zone) !== zoneIdentity(city.zone) ||
                  !sameCivilClock(civil, choice.zone, city.zone)
                );
              const candidates = civilInstants(civil, city.zone).instants;
              return !candidates.some(
                (instant) =>
                  offsetMinutes(city.zone, instant) ===
                  offsetMinutes(choice.zone, instant),
              );
            });
            // Browsers can retain pre-1970 backzone history behind a current IANA
            // link. Compare the actual clock too instead of rewriting either ID.
            const aliasConflict = zones.some((token) => {
              if (
                rangeBoundary !== undefined &&
                sourceIndex + token.index! >= rangeBoundary !==
                  (endpoint === "end")
              )
                return false;
              return explicitZones(token[0])!.some(
                (other) =>
                  zoneIdentity(choice.zone) === zoneIdentity(other.zone) &&
                  !sameCivilClock(civil, choice.zone, other.zone),
              );
            });
            if (
              cityConflict ||
              aliasConflict ||
              (isoInstant &&
                offsetMinutes(choice.zone, isoInstant) !== isoOffset)
            ) {
              invalidEndpoint = true;
              warnings.push(
                "Conflicting timezones around one time. Keep one source timezone per time and try again.",
              );
              continue;
            }
            // "Now" denotes an instant, including during the repeated civil hour
            // when a regional zone moves its clocks back.
            const resolved = isoInstant
              ? { instants: [isoInstant], nonexistent: false }
              : exactNow
                ? {
                    instants: [Temporal.Instant.from(now).toString()],
                    nonexistent: false,
                  }
                : civilInstants(civil, choice.zone);
            if (resolved.nonexistent) {
              invalidEndpoint = true;
              warnings.push(
                `${civil.toString().replace("T", " ")} doesn't exist in ${choice.label} because the clocks move forward. Edit the time or timezone in your message${choice.assumption?.startsWith("Source timezone assumed:") ? ", or change Source timezone under “No timezone or date?”" : ""}.`,
              );
              continue;
            }
            if (
              endpoint === "end" &&
              (c.isCertain("day") ||
                (!!endpointPrefix && c.isCertain("weekday"))) &&
              !exactNow
            )
              endDateOwners.push({
                date: civil.toPlainDate(),
                choice,
                referenceUsed,
                yearAssumed:
                  !c.isCertain("year") && usesReferenceYear(components),
              });
            for (let n = 0; n < resolved.instants.length; n++) {
              const instant = resolved.instants[n];
              const season = seasonNote(choice, instant);
              if (endpoint !== "end") ownInstants.push(instant);
              results.push({
                id: `${sourceIndex}-${endpoint || "time"}-${choice.zone}-${dateOwner?.date ?? ""}-${half ?? ""}-${n}`,
                group: `${sourceIndex}-${endpoint || "time"}`,
                original,
                sourceIndex,
                endpoint: priorResults.length ? "end" : endpoint,
                ...(r.end || priorResults.length
                  ? {
                      rangeId: `range-${priorResults.length ? prior.index : r.index}`,
                    }
                  : {}),
                ...(hasNumericDate(c) ||
                (!c.isCertain("day") &&
                  (hasNumericDate(r.start) ||
                    (r.end && hasNumericDate(r.end)) ||
                    contextNumeric))
                  ? {
                      numericDate: {
                        date: civil.toPlainDate().toString(),
                        order: numericDateOrder(
                          hasNumericDate(c)
                            ? c
                            : hasNumericDate(r.start)
                              ? r.start
                              : r.end && hasNumericDate(r.end)
                                ? r.end
                                : c,
                          contextNumeric
                            ? contextOrder
                            : options.dateOrder || "mdy",
                        ),
                      },
                    }
                  : {}),
                instant,
                ...(exactNow || elapsed ? { exact: true } : {}),
                sourceZone: choice.zone,
                sourceLabel: choice.label,
                interpretation: withReading(
                  reading,
                  resolved.instants.length > 1
                    ? `${choice.interpretation ? choice.interpretation + " · " : ""}${n === 0 ? "First" : "Second"} occurrence (clocks move back)`
                    : (choice.interpretation ??
                        (dateOwner && contextOwners && contextOwners.length > 1
                          ? `Date context: ${dateOwner?.choice.label}`
                          : undefined)),
                ),
                assumptions: [
                  ...assumptions.map((value) =>
                    half !== undefined && value.startsWith("Date assumed: ")
                      ? `Date assumed: ${civil.toPlainDate()}`
                      : value.startsWith("Repeats ")
                        ? value.replace(/\S+$/, `${day}`)
                        : value,
                  ),
                  ...(season ? [season] : []),
                ],
                occurrences: 1,
              });
            }
          }
        }
      }
    }
    if (repeat)
      for (const result of results.slice(firstOwn)) quoted.set(result, repeat);
    if (zoneUnnamed) {
      results.length = firstOwn;
      ownInstants = [];
    }
    if (invalidEndpoint) {
      reject();
    } else if (endDateOwners.length) {
      contextOwnerIndex = r.index;
      contextDate = endDateOwners[0].date;
      contextOwners = endDateOwners.filter(
        (owner, index, all) =>
          all.findIndex((other) => other.date.equals(owner.date)) === index,
      );
      contextText = "";
      contextNumeric = hasNumericDate(r.end!);
      contextOrder = numericDateOrder(r.end!, options.dateOrder || "mdy");
      contextParagraph = paragraph(text, r.index + r.text.length);
    }
  }
  // Unix time in seconds, or in milliseconds as programs log it.
  for (const match of text.matchAll(
    /\b(1[4-9]\d{8}(?:\d{3})?|[2-9]\d{9}(?:\d{3})?)\b/g,
  )) {
    const instant = Temporal.Instant.fromEpochMilliseconds(
      match[0].length > 10 ? +match[0] : +match[0] * 1000,
    );
    const year = instant.toZonedDateTimeISO("UTC").year;
    if (year < 2015 || year > 2035) continue;
    results.push({
      id: `unix-${match.index}`,
      group: `unix-${match.index}`,
      original: match[0],
      sourceIndex: match.index!,
      instant: instant.toString(),
      exact: true,
      sourceZone: "UTC",
      sourceLabel: "UTC",
      assumptions: [],
      occurrences: 1,
    });
  }
  // Quote the days that a repeating time was read with, where they touch.
  for (const [result, { start, end }] of quoted) {
    const last = result.sourceIndex + result.original.length;
    const between = text.slice(
      Math.min(last, end),
      Math.max(result.sourceIndex, start),
    );
    if (between.length > 12 || /\n/.test(between)) continue;
    const from = Math.min(result.sourceIndex, start);
    result.original = text.slice(from, Math.max(last, end));
    result.sourceIndex = from;
  }
  // The same time in two places is one result, unless one of them could also
  // mean something else: "3pm UTC+8, so 3pm CST".
  const readings = new Map<string, Set<string>>();
  for (const { group, instant, dateOnly, sourceZone } of results) {
    const own = readings.get(group) ?? new Set();
    readings.set(group, own.add(`${instant || dateOnly} ${sourceZone}`));
  }
  const merged = new Map<string, TimeResult>();
  for (const r of results.sort((a, b) => a.sourceIndex - b.sourceIndex)) {
    const source = r.sourceZone === "+00:00" ? "UTC" : r.sourceZone;
    const key = `${r.instant || r.dateOnly}|${source}|${r.endpoint || ""}|${r.rangeId || ""}|${readings.get(r.group)!.size > 1 ? [...readings.get(r.group)!] : ""}`;
    const previous = merged.get(key);
    r.mentions = [
      ...(previous?.mentions ?? []),
      { index: r.sourceIndex, length: r.original.length, group: r.group },
    ];
    if (previous) {
      if (
        previous.assumptions.some((a) =>
          a.startsWith("Source timezone assumed:"),
        ) &&
        !r.assumptions.some((a) => a.startsWith("Source timezone assumed:"))
      )
        merged.set(key, {
          ...r,
          numericDate: r.numericDate || previous.numericDate,
          occurrences: previous.occurrences + 1,
        });
      else {
        previous.numericDate ||= r.numericDate;
        previous.occurrences++;
        previous.mentions = r.mentions;
      }
    } else merged.set(key, r);
  }
  if (merged.size > 200)
    throw new Error(
      "This message has more than 200 time interpretations. Convert a smaller section.",
    );
  return { results: [...merged.values()], warnings: [...new Set(warnings)] };
}

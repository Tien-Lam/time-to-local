import { clockAt } from "./pick";
import { targetRepeats } from "./presentation";
import { formatResult, formatter } from "./time";
import type { ConversionOptions, TimeResult } from "./types";
import { BARE_DAY_ENDS, DAY_OF_MONTH_ENDS } from "./wording-patterns";
import { explicitZones, zoneName } from "./zones";

/** A stretch of the message, as sent or with its time converted. */
export type Passage =
  | { kind: "text"; text: string }
  /** Left as sent: its time has several readings, or none, or the message names
   * another day that it may be on. */
  | { kind: "open"; text: string; dayUnclear?: boolean }
  | {
      kind: "converted";
      text: string;
      /** What the sender wrote here. */
      original: string;
      /** The first moment given, which decides how the passage looks. */
      instant: string;
    };

interface Span {
  start: number;
  end: number;
  /** What is read here. Entries of one group are alternatives. */
  entries: { result: TimeResult; group: string }[];
  /** Whether replacing these words alone keeps the message true. */
  safe: boolean;
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY =
  "(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:days?)?\\b";
const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const MONTH_DAY = `(?:${MONTH}[ \\t]?\\d{1,2}(?:st|nd|rd|th)?(?![\\d:.]|[ \\t]?[ap]m)|(?<![\\d:.])\\d{1,2}(?:st|nd|rd|th)?[ \\t](?:of[ \\t])?${MONTH})`;
const DATE_WORD = `(?:${WEEKDAY}|${MONTH_DAY}|\\b(?:today|tonight|tomorrow|yesterday)\\b)`;
const HAS_DATE = new RegExp(`${DATE_WORD}|\\d`, "i");
const HAS_DATE_WORD = new RegExp(DATE_WORD, "i");
const DATE_FIRST = new RegExp(
  `^[ \\t]*,?[ \\t]*(?:(?:(?:on|this|next)[ \\t])?${DATE_WORD}|\\((?:on[ \\t])?${DATE_WORD}[^()]{0,12}\\))`,
  "i",
);
const WEEKDAY_LAST = new RegExp(`\\b${WEEKDAY},[ \\t]*$`, "i");
const CLOCK = /\d[:.]\d\d|\d[ \t]?[ap]\.?m\b|noon|midnight|midday/i;
const DATE_LAST = new RegExp(
  `(?:${DATE_WORD}|\\b(?:week|month))[ \\t]*[,:–—-]?[ \\t]*(?:(?:at|from|by)[ \\t]*)?$`,
  "i",
);
const REPEATS = `(?:every|each)[ \\t](?:other|second|\\d|day|night|morning|evening|week|month|${WEEKDAY})|weekly|bi-?weekly|fortnightly|monthly|alternat\\w+`;
const REPEATS_BEFORE = new RegExp(
  `\\b(?:(?:${REPEATS})\\b|(?:first|second|third|fourth|last|1st|2nd|3rd|4th)[ \\t]${WEEKDAY})[^.!?\\n]{0,30}$`,
  "i",
);
const REPEATS_AFTER = new RegExp(`^[^.!?\\n]{0,4}\\b(?:${REPEATS})\\b`, "i");
/** Repeats that the next date alone cannot stand for. */
const SOME_WEEKS =
  /\b(?:every[ \t]other|every[ \t](?:\d+|two|three|four)[ \t]weeks|alternat\w+|bi-?weekly|fortnightly)\b/i;
/** "Hi April, 8pm" and "8pm EST may change" give no date. */
const LONE_MONTH = new RegExp(
  `(?<!\\d(?:st|nd|rd|th)?[ \\t./-]?(?:of[ \\t])?)\\b${MONTH}(?![ \\t./-]*(?:the[ \\t])?\\d)`,
  "i",
);
/** "First Monday of May" gives a date without its number. */
const PLACE_IN_MONTH = new RegExp(
  `\\b(?:first|second|third|fourth|last|1st|2nd|3rd|4th)[ \\t]${WEEKDAY}[ \\t](?:of|in)[ \\t](?:${MONTH})`,
  "i",
);
/** "Date: Friday", on a line of its own below the time. */
const DATE_LINE = new RegExp(
  `^[^\\p{L}\\d]*(?:\\p{L}+[ \\t]*[:–—-])?[^\\p{L}\\d]*(?:${DATE_WORD}|\\d{4}-\\d\\d-\\d\\d|\\d{1,2}[/.]\\d{1,2}\\b)`,
  "iu",
);
const DOTTED_DATE = /\b\d{1,2}\.[ \t]?\d{1,2}\.[ \t]*$/;
/** "8pm sharp EST": the timezone stands apart from its time. */
const namesZone = (text: string) =>
  (text.match(/\b[A-Z]{2,5}\b/g) ?? []).some(
    (word) => !/^[AP]M$/.test(word) && !!explicitZones(word)?.length,
  );
/** A day that is not simply today, which a time without its date assumes. */
const OTHER_DAY = new RegExp(
  `\\b(?:${WEEKDAY}|tomorrow\\b|yesterday\\b)|${MONTH_DAY}|\\b(?:on[ \\t]the[ \\t]\\d{1,2}(?:st|nd|rd|th)\\b(?=${DAY_OF_MONTH_ENDS})|the[ \\t]\\d{1,2}(?:st|nd|rd|th)\\b(?=${BARE_DAY_ENDS}))|\\b\\d{4}-\\d\\d-\\d\\d\\b`,
  "i",
);
/** "Saturday or Sunday 8pm", "April 10 and 11 at 8pm": one of several days. */
const DAYS_BEFORE = new RegExp(
  `(?:${WEEKDAY}[ \\t]*(?:or|and|&|/)|\\d(?:st|nd|rd|th)?[ \\t]*(?:and|or|&|/|,)[ \\t]*\\d{1,2}(?:st|nd|rd|th)?[ \\t]*(?:at|from|[,:–—-])|\\d(?:st|nd|rd|th)[ \\t]*(?:and|or|&|/|,))[ \\t]*$`,
  "i",
);
const DAYS_AFTER = new RegExp(
  `^[ \\t]*(?:and|or|&|/)[ \\t]*(?:on[ \\t])?${DATE_WORD}`,
  "i",
);
/** "Boss 2 - 9pm" is no range, and "24/7, reset 9pm" gives no date. */
const COUNTED =
  /\b(?:act|boss|chapter|day|ep|episode|game|group|level|map|match|part|phase|room|round|season|session|set|stage|team|tier|top|wave|week)[ \t]$/i;
const MISREAD = /\b24\/7\b|\blast[ \t]night\b/i;
/** "15 minutes before" counts from something other than now. */
const COUNTS =
  /\d[ \t]*(?:s|m|h|d|secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?)\b/i;
const FROM_NOW = /^in\b|\bago\b|\bfrom now\b/i;
const DATE_AT_END = new RegExp(`(?<=\\S.*)${DATE_WORD}$`, "i");
const REPEATS_WITHIN = new RegExp(`\\b(?:${REPEATS})\\b`, "i");
/** Text that names something rather than giving a time. */
const NAMES =
  /(?:[a-z][a-z\d+.-]*:\/\/|www\.)\S+|(?<![\p{L}\p{N}])#[\p{L}\p{N}_-]+|[\w.+-]+@[\w-]+\.\w+/giu;
/** "raid-8pm" or "8pm-raid", and "3 or 4pm", which this would half convert. */
const PART_BEFORE =
  /[\p{L}\p{N}][-_.=]?$|(?:^|[^\d:./-])\d{1,2}(?::\d\d)?[ \t]*(?:[/&–-]|\b(?:or|and|to|through)\b)[ \t]*$/iu;
const PART_AFTER =
  /^(?:[-_]?[\p{L}\p{N}]|[ \t]*\([ \t]*\d{1,2}(?::\d\d)?[ \t][A-Z]{2,4}\b|[ \t]*[/|][ \t]*(?:[A-Z]{2,5}\b(?!:)|\d{1,2}(?![\d:.]|[ \t]?[ap]\.?m)))/u;

/** Whether today was taken because the time gives no day, and nothing else. */
const dayUnclear = (result: TimeResult | undefined) =>
  !!result?.instant &&
  result.assumptions.some((value) => value.startsWith("Date assumed: ")) &&
  !result.assumptions.some((value) =>
    value.startsWith("Source timezone assumed: "),
  );
const repeating = ({ assumptions }: TimeResult) =>
  assumptions.some((value) => value.startsWith("Repeats "));

/** Whether the days a quote names are the ones its times fall on. A quote that
 * says more than was read ("from Friday 7pm to Saturday 8pm") must stay. */
function daysAgree(quote: string, results: readonly TimeResult[]): boolean {
  const dates = results.flatMap(({ instant, sourceZone, assumptions }) => {
    if (!instant) return [];
    const date = new Date(`${clockAt(instant, sourceZone)}Z`);
    // "Friday night at midnight" and "24:00 on Friday" end that Friday.
    return assumptions.some((value) => value.startsWith("Next day after "))
      ? [date, new Date(date.getTime() - 864e5)]
      : [date];
  });
  const weekdays = quote.match(new RegExp(`\\b${WEEKDAY}`, "gi")) ?? [];
  const days = quote.match(new RegExp(MONTH_DAY, "gi")) ?? [];
  return (
    weekdays.every((word) =>
      dates.some(
        (date) => WEEKDAYS[date.getUTCDay()] === word.slice(0, 3).toLowerCase(),
      ),
    ) &&
    days.every((word) =>
      dates.some((date) => date.getUTCDate() === +word.match(/\d+/)![0]),
    )
  );
}

/** The line that gives the time, where the others only head it with a date.
 * The date can stay, as the converted time brings its own. */
function clockLine(quote: string): { start: number; end: number } | undefined {
  let start = 0;
  const lines = quote.split("\n").map((text) => {
    const line = { start, end: start + text.trimEnd().length, text };
    start += text.length + 1;
    return line;
  });
  const timed = lines.filter(({ text }) => CLOCK.test(text));
  if (
    timed.length === 1 &&
    lines.every(
      (line) =>
        line === timed[0] ||
        !line.text.trim() ||
        HAS_DATE_WORD.test(line.text) ||
        /\b\d{4}\b/.test(line.text),
    )
  )
    return timed[0];
}

/** Whether every opening bracket closes again. */
const balanced = (text: string) =>
  text.split("(").length === text.split(")").length;

/** Each place that gives a time. Overlapping quotes share one. */
function spans(message: string, results: readonly TimeResult[]): Span[] {
  const names = [...message.matchAll(NAMES)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
  const found = results
    .flatMap((result) =>
      (result.mentions ?? []).map(({ index, length, group }): Span => {
        let [start, end] = [index, index + length];
        // Discord's own timestamp is one token.
        const token = message.slice(end).match(/^(?::[a-zA-Z])?>/)?.[0];
        if (token && message.slice(start - 3, start) === "<t:") {
          start -= 3;
          end += token.length;
        }
        return { start, end, entries: [{ result, group }], safe: true };
      }),
    )
    .filter(
      ({ start, end, entries }) =>
        start >= 0 &&
        end <= message.length &&
        // "Now" says no clock time, so none belongs in its place.
        /\d|noon|midnight|midday/i.test(message.slice(start, end)) &&
        !(
          entries[0].result.exact &&
          COUNTS.test(message.slice(start, end)) &&
          !FROM_NOW.test(message.slice(start, end))
        ) &&
        !names.some((name) => start < name.end && end > name.start),
    )
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Span[] = [];
  for (const span of found) {
    const previous = merged.at(-1);
    if (previous && span.start < previous.end) {
      previous.end = Math.max(previous.end, span.end);
      previous.entries.push(...span.entries);
    } else merged.push(span);
  }
  for (const span of merged) {
    // "(Saturday 1am GMT)" keeps the brackets around it.
    if (/^\([^()]*\)$/.test(message.slice(span.start, span.end))) {
      span.start++;
      span.end--;
    }
    const quote = message.slice(span.start, span.end);
    const read = span.entries.map(({ result }) => result);
    if (read.some((result) => repeating(result) || result.edited)) continue;
    if (
      LONE_MONTH.test(quote.replace(PLACE_IN_MONTH, "")) ||
      !daysAgree(quote, read)
    )
      span.safe = false;
    if (!quote.includes("\n")) continue;
    const line = clockLine(quote);
    if (line) {
      span.end = span.start + line.end;
      span.start += line.start;
    } else span.safe = false;
  }
  const zoned = results.some(
    ({ exact, assumptions }) =>
      !exact &&
      !assumptions.some((value) =>
        value.startsWith("Source timezone assumed: "),
      ),
  );
  merged.forEach((span, index) => {
    const quote = message.slice(span.start, span.end);
    const before = message
      .slice(merged[index - 1]?.end ?? 0, span.start)
      .replace(/^[^]*\n/, "");
    const after = message
      .slice(span.end, merged[index + 1]?.start)
      .replace(/\n[^]*$/, "");
    const read = span.entries.map(({ result }) => result);
    const next = merged[index + 1];
    if (
      PART_BEFORE.test(before) ||
      PART_AFTER.test(after) ||
      MISREAD.test(before + quote + after) ||
      /^[ \t]*week(?:day|end)\b/i.test(after) ||
      /^[ \t]*(?:my|your|our|their|local)[ \t]time\b/i.test(after) ||
      (/^\d{1,2}[ \t]*[-–—]/.test(quote) && COUNTED.test(before)) ||
      !balanced(quote)
    )
      span.safe = false;
    if (
      SOME_WEEKS.test(quote) ||
      SOME_WEEKS.test(before.match(/[^.!?]{0,40}$/)![0]) ||
      SOME_WEEKS.test(after.match(/^[^.!?]{0,40}/)![0])
    )
      span.safe = false;
    const assumed = (what: string) =>
      read.some(({ assumptions }) =>
        assumptions.some((value) => value.startsWith(`${what} assumed: `)),
      );
    // "8pm EST. Be there by 7:30pm" hardly means the reader's own timezone.
    if (
      assumed("Source timezone") &&
      (zoned || namesZone(before) || namesZone(after))
    )
      span.safe = false;
    if (read.some((result) => repeating(result) || result.edited)) return;
    // "Friday we raid at 8pm": the parser took today, and the words say not.
    const namesDay = (text: string) => OTHER_DAY.test(text.replace(/_/g, " "));
    if (
      assumed("Date") &&
      !HAS_DATE_WORD.test(quote) &&
      (namesDay(message.slice(0, span.start)) ||
        DOTTED_DATE.test(before) ||
        message
          .slice(span.end)
          .split(/\n[ \t]*\n/)[0]
          .split("\n")
          .slice(1)
          .some((line) => DATE_LINE.test(line)) ||
        namesDay(message.slice(span.end).match(/^[^.!?\n]*/)![0]))
    )
      span.safe = false;
    if (
      DAYS_BEFORE.test(before) ||
      DAYS_AFTER.test(after) ||
      REPEATS_BEFORE.test(before) ||
      /\b(?:every|each)[ \t]$/i.test(before) ||
      REPEATS_AFTER.test(after) ||
      REPEATS_WITHIN.test(quote) ||
      DATE_FIRST.test(after) ||
      (DATE_LAST.test(before) &&
        // "Not Tuesday, Wednesday 3pm ET" names each day by itself.
        !(WEEKDAY_LAST.test(before) && HAS_DATE_WORD.test(quote)))
    )
      span.safe = false;
    // "8pm EST Friday", newline, "9pm EST": the next quote took this one's day.
    // "8pm EST, Saturday: boss 9pm EST": that day heads what follows it.
    if (
      DATE_AT_END.test(quote) &&
      (/^[ \t]*:/.test(after) ||
        (/,[^,]*$/.test(quote) && /^[ \t]*\p{L}/u.test(after)))
    ) {
      span.safe = false;
      if (next) next.safe = false;
    }
    const dateless = (span: Span) =>
      !HAS_DATE_WORD.test(message.slice(span.start, span.end)) &&
      span.entries.some(({ result }) =>
        result.assumptions.some((value) => value.startsWith("Date assumed: ")),
      );
    if (
      next &&
      dateless(span) &&
      /^[ \t]*,?[ \t]*$/.test(message.slice(span.end, next.start)) &&
      DATE_FIRST.test(message.slice(next.start, next.end))
    )
      span.safe = next.safe = false;
  });
  // "7am PST (10am EST) on Friday": a day after the bracket is for all of it.
  merged.forEach((span, index) => {
    if (balanced(message.slice(span.start, span.end))) return;
    for (const earlier of merged.slice(0, index))
      if (
        !message.slice(earlier.end, span.start).includes("\n") &&
        !HAS_DATE_WORD.test(message.slice(earlier.start, earlier.end))
      )
        earlier.safe = false;
  });
  return merged;
}

/** "Sydney time", and "UTC" or an offset as it stands. */
export function clockName(zone: string): string {
  const name = zoneName(zone);
  return /^UTC/.test(name) ? name : `${name} time`;
}

/**
 * The message with its times in the target timezone. Nothing is guessed: a time
 * stays as it was sent while it has several readings, or none, and where the
 * words around it say more than was read, such as "every other Friday".
 */
export function rewriteMessage(
  message: string,
  results: readonly TimeResult[],
  options: ConversionOptions,
  /** The reading in use where a time has several. Undefined leaves it open. */
  choose: (alternatives: TimeResult[]) => TimeResult | undefined = () =>
    undefined,
): Passage[] {
  const locale = options.locale || "en-AU";
  const clock = (result: TimeResult) => {
    const { time, zone } = formatResult(result, options);
    // Only the offset tells the two apart when clocks move back.
    return targetRepeats(result, options.targetZone)
      ? `${time} ${zone.split(" ")[0]}`
      : time;
  };
  const day = (result: TimeResult) => {
    const fixed = /^[+-]/.test(options.targetZone);
    const { date } = formatResult(result, options);
    // The short date a sentence needs. Another year is worth its space.
    const instant = new Date(result.instant!);
    if (fixed) return date;
    const year = (at: Date) =>
      formatter("en", {
        year: "numeric",
        calendar: "gregory",
        timeZone: options.targetZone,
      }).format(at);
    return formatter(locale, {
      weekday: "long",
      day: "numeric",
      month: "short",
      ...(year(instant) ===
      year(new Date(options.now ?? new Date().toISOString()))
        ? {}
        : { year: "numeric" }),
      timeZone: options.targetZone,
    })
      .format(instant)
      .replace(",", "");
  };
  const passages: Passage[] = [];
  let from = 0;
  let said: string | undefined;
  const plain = (end: number) => {
    if (end > from)
      passages.push({ kind: "text", text: message.slice(from, end) });
  };
  for (const span of spans(message, results)) {
    const original = message.slice(span.start, span.end);
    plain(span.start);
    // Another line, or another day named in between, makes a time without its
    // date read as that day's.
    const between = message.slice(from, span.start);
    if (/\n/.test(between) || HAS_DATE.test(between)) said = undefined;
    from = span.end;
    // Alternatives share a group, so each group must settle on one reading.
    const groups = new Map<string, TimeResult[]>();
    for (const { result, group } of span.entries)
      groups.set(group, [...(groups.get(group) ?? []), result]);
    const settled = [...groups.values()].map((entries) =>
      entries.length === 1 ? entries[0] : choose(entries),
    );
    if (!span.safe || settled.some((result) => !result?.instant)) {
      passages.push({
        kind: "open",
        text: original,
        ...(!span.safe &&
        settled.every(dayUnclear) &&
        !HAS_DATE_WORD.test(original)
          ? { dayUnclear: true }
          : {}),
      });
      said = undefined;
      continue;
    }
    const moments = (settled as TimeResult[]).filter(
      (result, index, all) =>
        all.findIndex((other) => other.instant === result.instant) === index,
    );
    const parts = moments.map((result, index) => {
      const date = day(result);
      const time = `${clock(result)}${date === said ? "" : ` ${date}`}`;
      const joint =
        index === 0
          ? ""
          : result.endpoint === "end" &&
              moments[index - 1].rangeId === result.rangeId
            ? " to "
            : " / ";
      said = date;
      return joint + time;
    });
    // "Every Monday" is more than its next date, so those words stay.
    const repeats = moments.some(repeating);
    if (repeats) passages.push({ kind: "text", text: `${original}, next ` });
    passages.push({
      kind: "converted",
      text: parts.join(""),
      original,
      instant: moments[0].instant!,
    });
  }
  plain(message.length);
  return passages;
}

/**
 * The message to paste elsewhere. Every converted time names its timezone, as
 * words left from the original ("all times EST") could otherwise claim it.
 */
export function rewrittenText(
  passages: readonly Passage[],
  targetZone: string,
): string {
  return passages
    .map((passage) =>
      passage.kind === "converted"
        ? `${passage.text} (${clockName(targetZone)})`
        : passage.text,
    )
    .join("");
}

import {
  REPEATING,
  abbreviations,
  clockEnd,
  gap,
  rule,
} from "./wording-patterns";
import type { Rewriter } from "./wording-patterns";

/** Days that a time repeats on: "Mon-Fri", "every Tuesday", "daily". */
export interface Repeat {
  start: number;
  end: number;
  /** Sunday is 0. */
  days: Set<number>;
  /** Written after its time: "9am-5pm ET Mon-Fri". */
  trailing: boolean;
}

const NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const day =
  "(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:days?)?(?![a-z])(?:\\.(?=[ \\t]?(?:[\\d,–&/:(-]|and\\b|to\\b|at\\b[ \\t]\\d|thr|mon|tue|wed|thu|fri|sat|sun)))?";
const every = "(?:(?:every|each)[ \\t])?";
const days = `(?:${[
  `${every}${day}[ \\t]?(?:-|–|—|to|through|thru|till?)[ \\t]?${every}${day}`,
  `${every}${day}(?:[ \\t]?[/+&][ \\t]?${every}${day})+`,
  `${every}${day}(?:,[ \\t]?${every}${day}){0,6},?[ \\t]?(?:and[ \\t]|&[ \\t]?)${every}${day}`,
  `${every}${day}(?:[ \\t]?[,/+][ \\t]?${every}${day})+`,
  `(?:every|each)[ \\t]${day}`,
  "every[ \\t]?day|each[ \\t]day|daily|nightly|(?:7|seven)[ \\t]days[ \\t]a[ \\t]week",
  "(?:every[ \\t]|each[ \\t])week(?:day|end)|weekdays|weekends",
].join("|")})`;
const hour = "\\d{1,2}(?::\\d\\d){0,2}";
const clock = `(?:(?:${hour}[ \\t]?(?:-|–|to)[ \\t]?)?(?:\\d{1,2}(?::\\d\\d){1,2}|${hour}[ \\t]?[ap]\\.?m\\b)|noon\\b|midnight\\b)`;
const DAYS = rule(`(?<![\\w-])${days}(?![\\w-])`);
// "9am-5pm ET Mon-Fri", "15:00 UTC (daily)".
const AFTER_CLOCK = rule(
  `${clockEnd}(?:${gap}\\(?(?:${abbreviations})\\)?)?(?<comma>,?)[ \\t]{1,2}(?:on[ \\t])?\\(?$`,
  "i",
);
// "3pm London Fridays", "9am UTC+8 daily".
const PLACE_NAME =
  /(?:[ \t]\(?(?![AP]\.?M\b)[A-Z][\w/+:-]*\)?){1,3}(?:[ \t]time)?(?=,?[ \t]{1,2}(?:on[ \t])?\(?$)/;
// "Mon-Fri 9am-5pm", "Every Tuesday at 7pm", "Mon-Fri:" above its times.
const BEFORE_CLOCK = rule(
  `^(?<between>[ \\t]{0,2}[,:(–|-]?[ \\t]{0,3}\\n?[ \\t]{0,3})(?<at>(?:(?:at|from|between|@)[ \\t]?)?)(?<clock>${clock})`,
  "i",
);
// "Fri 5pm-9pm" ahead of "Sat-Sun 11am" on one line.
const COLUMN = rule(
  `(?<![\\w-])${day}[ \\t]?[,:]?[ \\t]{1,2}(?:at[ \\t])?${clock}`,
  "i",
);
const EXPLICIT =
  /every|each|daily|nightly|weekdays|weekends|days a week|days\b.*days\b/i;
const NOT_REPEATING =
  /(?:\b(?:last|next|past)|(?:\b(?:closed|closes|shut|busy|away|unavailable|can't|cannot|can’t|not|don't|don’t|won't|won’t|except|no|moved|moving|changed|shifted|switched|rescheduled|postponed|pushed)\b[^\n.;,]{0,16}))[ \t]$/i;

/** Whether the days are ones that a time repeats on, and on which side of it. */
function placeOf(
  written: string,
  before: string,
  after: string,
  columns: boolean,
): "leading" | "trailing" | undefined {
  const explicit = EXPLICIT.test(written);
  if (!explicit && NOT_REPEATING.test(before)) return;
  const first = before.replace(PLACE_NAME, "").match(AFTER_CLOCK);
  const next = after.match(BEFORE_CLOCK)?.groups;
  const joined = /\b(?:to|through|thru|till?)\b|[-–—]/i.test(written);
  if (first && !(next && first.groups!.comma)) {
    if (next && /^[ \t]*$/.test(next.between)) {
      // "Mon-Fri 9am Sat-Sun 10am" goes on as it began.
      if (columns) return "leading";
      // "8pm ET Friday, Saturday 2pm ET" is two events.
      return explicit || joined || written.endsWith(".")
        ? "trailing"
        : undefined;
    }
    return /^[ \t]?(?:[-–&\d]|\/(?![ \t]?\d))/.test(after)
      ? undefined
      : "trailing";
  }
  if (!next || explicit) return next && "leading";
  if (joined) {
    // "Friday to Sunday 11:59pm" is a period with an end.
    const single = !/^(?:11:59|23:59|midnight)/i.test(next.clock)
      ? /\b(?:to|till?)\b/i.test(written) &&
        !/^mon.*\b(?:fri|sat|sun)[a-z]*\.?$/i.test(written) &&
        !next.at &&
        !/[:\n]/.test(next.between) &&
        !/^[^\n]{0,24}?[ \t]?(?:-|–|—|\bto\b|\buntil\b)[ \t]?\d/.test(
          after.slice(next.between.length + next.at.length),
        )
      : true;
    return single ? undefined : "leading";
  }
  // "Tuesday, Wednesday 3pm works" names two days, but no list of them.
  const pair = /^[a-z]*day,[ \t]?[a-z]*day$/i.test(written);
  return pair ? undefined : "leading";
}

function daysOf(phrase: string): Set<number> {
  const written = phrase.toLowerCase();
  if (/weekday/.test(written)) return new Set([1, 2, 3, 4, 5]);
  if (/weekend/.test(written)) return new Set([0, 6]);
  const named = [...written.matchAll(rule(day))].map(([name]) =>
    NAMES.indexOf(name.slice(0, 3)),
  );
  if (!named.length) return new Set([0, 1, 2, 3, 4, 5, 6]);
  if (named.length > 2 || !/[-–—]|\b(?:to|through|thru|till?)\b/.test(written))
    return new Set(named);
  const [from, to] = named;
  const length = ((to - from + 7) % 7) + 1;
  return new Set(Array.from({ length }, (_, i) => (from + i) % 7));
}

/** Take the repeating days out of a reworded message, before it is parsed. */
export function repeatingDays(message: Rewriter): Repeat[] {
  const repeats: Repeat[] = [];
  const { text } = message;
  message.blank(DAYS, (match, end) => {
    const start = match.index!;
    const last = repeats.at(-1);
    const line = text
      .slice(Math.max(0, start - 200), start)
      .replace(/^[^]*\n/, "");
    const place = placeOf(
      match[0],
      text.slice(Math.max(0, start - 50), start),
      text.slice(end, end + 60),
      COLUMN.test(line) ||
        (!!last && !last.trailing && last.end > start - line.length),
    );
    if (!place) return false;
    const trailing = place === "trailing";
    repeats.push({ start, end, days: daysOf(match[0]), trailing });
    if (!trailing) return REPEATING;
    // "9am daily\n- 3pm Friday": the next item's dash is not a range's.
    return /^[^\n\w]*\n\s*[-–—]/.test(text.slice(end, end + 20)) ? "•" : true;
  });
  return repeats;
}

import { abbreviations, clockEnd, gap, rule } from "./wording-patterns";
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
  "(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:days?)?(?![a-z])\\.?";
const every = "(?:(?:every|each)[ \\t])?";
const days = `(?:${[
  `${every}${day}[ \\t]?(?:-|–|—|to|through|thru|till?)[ \\t]?${every}${day}`,
  `${every}${day}(?:[ \\t]?(?:,[ \\t]?(?:and[ \\t]|&[ \\t]?)?|&[ \\t]?|/|\\+[ \\t]?|and[ \\t])${every}${day})+`,
  `(?:every|each)[ \\t]${day}`,
  "every[ \\t]?day|each[ \\t]day|daily|nightly|(?:7|seven)[ \\t]days[ \\t]a[ \\t]week",
  "(?:every[ \\t]|each[ \\t])week(?:day|end)|weekdays|weekends",
].join("|")})`;
const hour = "\\d{1,2}(?::\\d\\d){0,2}";
const clock = `(?:(?:${hour}[ \\t]?(?:-|–|to)[ \\t]?)?(?:\\d{1,2}(?::\\d\\d){1,2}|${hour}[ \\t]?[ap]\\.?m\\b)|noon\\b|midnight\\b)`;
// "Mon-Fri 9am-5pm", "Every Tuesday at 7pm", "Mon-Fri:" above its times.
const LEADING = rule(
  `(?<![\\w-])(?<days>${days})(?=[ \\t]{0,2}[,:(–|-]?[ \\t]{0,3}\\n?[ \\t]{0,3}(?:(?:at|from|between|@)[ \\t]?)?${clock})`,
);
// "9am-5pm ET Mon-Fri", "15:00 UTC (daily)".
const TRAILING = rule(
  `(?<keep>${clockEnd}(?:${gap}\\(?(?:${abbreviations})\\)?)?,?[ \\t]{1,2}(?:on[ \\t])?\\(?)(?<days>${days})(?![ \\t]?[-–/&\\d])`,
);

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
  for (const [pattern, trailing] of [
    [LEADING, false],
    [TRAILING, true],
  ] as const)
    message.blank(pattern, (match, end) => {
      const start = match.index! + (match.groups!.keep?.length ?? 0);
      repeats.push({
        start,
        end,
        days: daysOf(match.groups!.days),
        trailing,
      });
      return true;
    });
  return repeats.sort((a, b) => a.start - b.start);
}

import { REGIONAL } from "./abbreviations";
import { daySpellings, monthSpellings } from "./calendar-words";
import { COUNTRIES } from "./gazetteer";
import { AMBIGUOUS, FIXED, ZONE_NAMES } from "./zones";

export interface Wording {
  text: string;
  /** Positions in the reworded text where a clock was marked "next day". */
  nextDays: number[];
  /** The written span behind a span of the reworded text. */
  written(start: number, end: number): { index: number; text: string };
}

export class Rewriter implements Wording {
  private spans: [number, number][];
  nextDays: number[] = [];
  constructor(
    private readonly source: string,
    public text = source,
  ) {
    this.spans = Array.from({ length: source.length }, (_, i) => [i, i + 1]);
  }
  /**
   * Replace each match with what `reword` returns, or leave it if undefined. A
   * leading group named "keep" is context that the rule needs but must not own.
   */
  replace(
    pattern: RegExp,
    reword: (match: RegExpMatchArray) => string | undefined,
  ): void {
    let text = "",
      from = 0;
    const spans: [number, number][] = [];
    for (const match of this.text.matchAll(pattern)) {
      let replacement = reword(match);
      const start = match.index! + (match.groups?.keep?.length ?? 0);
      const end = match.index! + match[0].length;
      if (replacement === undefined || start === end) continue;
      // An offset or IANA name would absorb punctuation written against it.
      if (
        replacement.length > 1 &&
        /[\d/][^ ]*$/.test(replacement) &&
        /[\w/+\-−:]/.test(this.text[end] ?? "")
      )
        replacement += " ";
      const written: [number, number] = [
        this.spans[start][0],
        this.spans[end - 1][1],
      ];
      text += this.text.slice(from, start) + replacement;
      for (let i = from; i < start; i++) spans.push(this.spans[i]);
      for (let i = 0; i < replacement.length; i++) spans.push(written);
      from = end;
    }
    if (!from) return;
    for (let i = from; i < this.text.length; i++) spans.push(this.spans[i]);
    this.text = text + this.text.slice(from);
    this.spans = spans;
  }
  /** Blank out next-day marks and note where they were. Run after all rules. */
  mark(pattern: RegExp): void {
    this.text = this.text.replace(pattern, (whole, ...rest) => {
      const { keep = "" } = rest.at(-1) as Record<string, string | undefined>;
      this.nextDays.push((rest.at(-3) as number) + keep.length);
      return keep + " ".repeat(whole.length - keep.length);
    });
  }
  /**
   * Blank out each match that `accept` takes, keeping every position. A mark that
   * it returns stands in the first one, for the parser to see what was there.
   */
  blank(
    pattern: RegExp,
    accept: (match: RegExpMatchArray, end: number) => boolean | string,
  ): void {
    for (const match of this.text.matchAll(pattern)) {
      const end = match.index! + match[0].length;
      const accepted = accept(match, end);
      if (!accepted) continue;
      const mark = accepted === true ? "" : accepted;
      const start = match.index! + (match.groups?.keep?.length ?? 0);
      this.text =
        this.text.slice(0, start) +
        mark +
        this.text.slice(start + mark.length, end).replace(/[^\n]/g, " ") +
        this.text.slice(end);
      // An emptied line must not become a paragraph break.
      const line = this.text.lastIndexOf("\n", end - 1) + 1;
      const next = this.text.indexOf("\n", end);
      if (!this.text.slice(line, next < 0 ? undefined : next).trim())
        this.text = `${this.text.slice(0, line)}·${this.text.slice(line + 1)}`;
    }
  }
  written(start: number, end: number) {
    const index = this.spans[start]?.[0] ?? this.source.length;
    return {
      index,
      text: this.source.slice(index, this.spans[end - 1]?.[1] ?? index),
    };
  }
}

// Longest first, so "Central European Summer Time" wins over a shorter name.
/** Stands where repeating days were, so that no other date takes their time. */
export const REPEATING = "\uE000";
export const alternatives = (words: string[]) =>
  words
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"))
    .join("|");
export const names = alternatives(Object.keys(ZONE_NAMES));
export const countries = alternatives(Object.keys(COUNTRIES));
export const abbreviations = alternatives(
  Object.keys({ ...FIXED, ...AMBIGUOUS, ...REGIONAL }),
);
export const isAbbreviation = new RegExp(`^(?:${abbreviations})$`);
export const calendarWord = `(?:${daySpellings}|${monthSpellings})\\b`;
export const gap = "[ \\t]{0,3}";
export const clockEnd =
  "(?:\\d[ \\t]?[ap]\\.?m\\b\\.?|\\d[:.]\\d\\d\\b|\\b\\d{4}[ \\t]hours|\\bnoon\\b|\\bmidnight\\b)";
// Also the end of a date that itself follows a clock: "12pm - April 22, 2026".
export const clockOrDateEnd = `${clockEnd}(?:[^\\n;()\\[\\]]{1,40}\\b\\d{4}\\b)?`;
export const offset = "(?:UTC|GMT)[ \\t]?[+-]\\d{1,2}(?::?[0-5]\\d)?";

/** What may follow "the 20th" where it is a day, unlike "the 20th century". */
export const DAY_OF_MONTH_ENDS =
  "[ \\t]*(?:$|[\\n,.;:!?)@]|(?:at|from|after|before|by|between|until|to|and|on|in|for)\\b|\\d|noon\\b|midnight\\b)";

/** What follows "the 20th" where nothing else says that it is a day: "the 2nd
 * and final call" and "the 3rd in the series" count something. */
export const BARE_DAY_ENDS =
  "[ \\t]*(?:$|[\\n,.;:!?)@]|(?:(?:at|from)[ \\t]+)?(?:\\d{1,2}(?::\\d\\d|[ \\t]?[ap]\\.?m\\b|[ \\t][A-Z]{2,4}\\b)|noon\\b|midnight\\b))";

export const iana = "(?:[A-Z][A-Za-z0-9_+-]*/)+[A-Za-z0-9_+-]+";
export const weekday = `(?:${daySpellings})\\b`;
export const month = `(?:${monthSpellings})\\b\\.?`;
/** A date with its month written out, or an ISO date. */
export const writtenDate =
  `(?:${weekday}\\.?,?[ \\t]{0,2})?(?:${month}[ \\t]\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?[ \\t]\\d{4}\\b)?|` +
  `\\d{1,2}(?:st|nd|rd|th)?[ \\t](?:of[ \\t])?${month}(?:,?[ \\t]\\d{4}\\b)?|\\d{4}-\\d\\d-\\d\\d\\b)`;

/** "next Friday", or a numeric date with its year. */
export const laterDate = `(?:(?:this|next|coming)[ \\t]${weekday}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b)`;

export type Rule = [RegExp, (match: RegExpMatchArray) => string | undefined];
export const rule = (pattern: string, flags = "gi") =>
  new RegExp(pattern, flags);

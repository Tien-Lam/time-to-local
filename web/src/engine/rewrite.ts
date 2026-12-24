import { formatResult } from "./time";
import type { ConversionOptions, TimeResult } from "./types";
import { zoneName } from "./zones";

/** A stretch of the message, as sent or with its time converted. */
export type Passage =
  | { kind: "text"; text: string }
  /** Left as sent: its time has several readings, or none. */
  | { kind: "open"; text: string }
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
  results: TimeResult[];
}

/** Each place that gives a time. Overlapping quotes share one. */
function spans(message: string, results: readonly TimeResult[]): Span[] {
  const found = results
    .flatMap((result) =>
      (result.mentions ?? []).map(({ index, length }) => ({
        start: index,
        end: index + length,
        results: [result],
      })),
    )
    .filter(({ start, end }) => start >= 0 && end <= message.length)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Span[] = [];
  for (const span of found) {
    const previous = merged.at(-1);
    if (previous && span.start < previous.end) {
      previous.end = Math.max(previous.end, span.end);
      previous.results.push(...span.results);
    } else merged.push(span);
  }
  return merged;
}

/** "Sydney time", and "UTC" or an offset as it stands. */
export function clockName(zone: string): string {
  const name = zoneName(zone);
  return /^UTC/.test(name) ? name : `${name} time`;
}

/**
 * The message with its times in the target timezone. Nothing is guessed: a time
 * that still has several readings, or none, stays as it was sent.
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
  const clock = (result: TimeResult) => formatResult(result, options).time;
  const day = (result: TimeResult) => {
    const fixed = /^[+-]/.test(options.targetZone);
    const { date } = formatResult(result, options);
    // The short date a sentence needs. Another year is worth its space.
    const instant = new Date(result.instant!);
    if (fixed) return date;
    const year = (at: Date) =>
      new Intl.DateTimeFormat("en", {
        year: "numeric",
        calendar: "gregory",
        timeZone: options.targetZone,
      }).format(at);
    return new Intl.DateTimeFormat(locale, {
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
    from = span.end;
    // Alternatives share a group, so each group must settle on one reading.
    const groups = new Map<string, TimeResult[]>();
    for (const result of new Set(span.results))
      groups.set(result.group, [...(groups.get(result.group) ?? []), result]);
    const settled = [...groups.values()].map((entries) =>
      entries.length === 1 ? entries[0] : choose(entries),
    );
    if (settled.some((result) => !result?.instant)) {
      passages.push({ kind: "open", text: original });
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
    const repeats = moments.some((result) =>
      result.assumptions.some((value) => value.startsWith("Repeats ")),
    );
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

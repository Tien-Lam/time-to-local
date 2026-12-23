import type { Temporal as TemporalTypes } from "@js-temporal/polyfill";
import { temporal as Temporal } from "./temporal";
import { civilInstants } from "./time";
import type { TimeResult } from "./types";

/** Corrected source readings, keyed by result group (one detected mention). */
export type Edits = Readonly<Record<string, string>>;

// These describe how the replaced reading was found, so they end with it.
const READING =
  /^(?:Date assumed|Year assumed|Reference date used|Date from message context|Date context timezone): /;

/** The date, or date and time, as read in the source timezone. */
export function sourceCivil(result: TimeResult): string {
  return (
    result.edited?.civil ??
    result.dateOnly ??
    Temporal.Instant.from(result.instant!)
      .toZonedDateTimeISO(result.sourceZone)
      .toPlainDateTime()
      .toString()
  );
}

function sourceDate(civil: string): TemporalTypes.PlainDate {
  return Temporal.PlainDate.from(civil);
}

function addDays(civil: string, days: number): string {
  return civil.includes("T")
    ? Temporal.PlainDateTime.from(civil).add({ days }).toString()
    : Temporal.PlainDate.from(civil).add({ days }).toString();
}

/** A label without the parts that depend on the reading being replaced. */
function lastingInterpretation(result: TimeResult): string | undefined {
  return (
    result.interpretation
      ?.split(" · ")
      .filter(
        (part) =>
          !part.endsWith("occurrence (clocks move back)") &&
          !part.startsWith("Date context: "),
      )
      .join(" · ") || undefined
  );
}

function editGroup(entries: TimeResult[], civil: string): TimeResult[] {
  // One reading per source timezone: choosing a date settles date alternatives,
  // while the timezone stays ambiguous.
  const zones = entries.filter(
    (entry, index) =>
      entries.findIndex((other) => other.sourceZone === entry.sourceZone) ===
      index,
  );
  return zones.flatMap((entry) => {
    const { numericDate: _, instant: __, dateOnly, ...rest } = entry;
    const interpretation = lastingInterpretation(entry);
    const base = {
      ...rest,
      interpretation,
      edited: { civil, from: sourceCivil(entry) },
      assumptions: [
        ...entry.assumptions.filter((value) => !READING.test(value)),
        `${dateOnly ? "Date" : "Date and time"} edited: ${civil.replace("T", " ")}`,
      ],
    };
    const id = `${entry.group}-edited-${entry.sourceZone}`;
    if (dateOnly) return [{ ...base, id, dateOnly: civil }];
    const { instants, nonexistent } = civilInstants(
      Temporal.PlainDateTime.from(civil),
      entry.sourceZone,
    );
    if (nonexistent) return [{ ...base, id }];
    return instants.map((instant, index) => ({
      ...base,
      id: `${id}-${index}`,
      instant,
      interpretation:
        instants.length > 1
          ? `${interpretation ? interpretation + " · " : ""}${index === 0 ? "First" : "Second"} occurrence (clocks move back)`
          : interpretation,
    }));
  });
}

/**
 * Replace detected readings with the user's corrections. The parser's results
 * stay intact, so removing an edit restores them. Moving a range's start to
 * another day moves its end too, until the end has its own correction.
 */
export function applyEdits(results: TimeResult[], edits: Edits): TimeResult[] {
  if (!Object.keys(edits).length) return results;
  const groups = new Map<string, TimeResult[]>();
  for (const result of results)
    groups.set(result.group, [...(groups.get(result.group) ?? []), result]);
  const shifts = new Map<string, number>();
  for (const [group, [first]] of groups)
    if (first.rangeId && first.endpoint === "start" && edits[group])
      shifts.set(
        first.rangeId,
        sourceDate(sourceCivil(first)).until(sourceDate(edits[group])).days,
      );
  return [...groups].flatMap(([group, entries]) => {
    const [first] = entries;
    const shift =
      first.endpoint === "end" ? (shifts.get(first.rangeId ?? "") ?? 0) : 0;
    const civil =
      edits[group] ??
      (shift ? addDays(sourceCivil(first), shift) : sourceCivil(first));
    // An untouched reading keeps its alternatives and explanations.
    if (
      (!edits[group] && !shift) ||
      entries.every((entry) => sourceCivil(entry) === civil)
    )
      return entries;
    return editGroup(entries, civil);
  });
}

import type { Temporal as TemporalTypes } from "@js-temporal/polyfill";
import { temporal as Temporal } from "./temporal";
import { civilInstants } from "./time";
import type { TimeResult } from "./types";

/** The parts of a reading the user chose, in its source timezone. */
export interface Edit {
  date?: string;
  time?: string;
}

/** Corrections keyed by result group (one detected mention). */
export type Edits = Readonly<Record<string, Edit>>;

// These describe how a date was found, so they end when another is chosen.
const DATE_PROVENANCE =
  /^(?:Date assumed|Year assumed|Reference date used|Date from message context|Date context timezone): |^(?:Date moved to|Next day after) /;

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

const DATE_CONTEXT = "Date context: ";
const OCCURRENCE = /(?: · )?(?:First|Second) occurrence \(clocks move back\)$/;

/** A label without the parts that depend on what is being replaced. */
function lastingInterpretation(
  result: TimeResult,
  newDate: boolean,
): string | undefined {
  const label = result.interpretation?.replace(OCCURRENCE, "");
  return (newDate && label?.startsWith(DATE_CONTEXT)) || !label
    ? undefined
    : label;
}

/** Which reading of an ambiguous date heading this alternative uses. */
function dateContext(result: TimeResult): string | undefined {
  const label = result.interpretation?.replace(OCCURRENCE, "");
  return label?.startsWith(DATE_CONTEXT) ? label : undefined;
}

function corrected(entry: TimeResult, edit: Edit, shift: number): string {
  const civil = sourceCivil(entry);
  const date = edit.date ?? sourceDate(civil).add({ days: shift }).toString();
  return entry.dateOnly ? date : `${date}T${edit.time ?? civil.slice(11)}`;
}

function editGroup(
  entries: TimeResult[],
  edit: Edit,
  shiftOf: (entry: TimeResult) => number,
): TimeResult[] {
  const readings = new Map<string, TimeResult>();
  // Only the chosen parts are shared. Changing the time keeps alternative
  // dates, and changing either keeps alternative timezones.
  for (const entry of entries) {
    const key = `${entry.sourceZone}-${corrected(entry, edit, shiftOf(entry))}`;
    if (!readings.has(key)) readings.set(key, entry);
  }
  return [...readings].flatMap(([key, entry]) => {
    const { numericDate, instant: _, dateOnly, ...rest } = entry;
    const shift = shiftOf(entry);
    const newDate = !!edit.date || !!shift;
    const civil = corrected(entry, edit, shift);
    const interpretation = lastingInterpretation(entry, newDate);
    const [what, value] = !newDate
      ? ["Time", civil.slice(11)]
      : edit.time
        ? ["Date and time", civil.replace("T", " ")]
        : ["Date", civil.slice(0, civil.indexOf("T") + 1 || undefined)];
    const base = {
      ...rest,
      ...(newDate || !numericDate ? {} : { numericDate }),
      interpretation,
      edited: { civil, from: sourceCivil(entry) },
      assumptions: [
        ...entry.assumptions.filter(
          (value) => !newDate || !DATE_PROVENANCE.test(value),
        ),
        `${what} edited: ${value.replace(/T$/, "")}`,
      ],
    };
    const id = `${entry.group}-edited-${key}`;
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
 * another day moves its end too, until the end has a date of its own.
 */
export function applyEdits(results: TimeResult[], edits: Edits): TimeResult[] {
  if (!Object.keys(edits).length) return results;
  const groups = new Map<string, TimeResult[]>();
  for (const result of results)
    groups.set(result.group, [...(groups.get(result.group) ?? []), result]);
  const starts = new Map<string, { date: string; entries: TimeResult[] }>();
  for (const [group, entries] of groups) {
    const { rangeId, endpoint } = entries[0];
    const date = edits[group]?.date;
    if (rangeId && endpoint === "start" && date)
      starts.set(rangeId, { date, entries });
  }
  return [...groups].flatMap(([group, entries]) => {
    const edit = edits[group] ?? {};
    const shiftOf = (entry: TimeResult) => {
      const start = starts.get(entry.rangeId ?? "");
      if (!start || entry.endpoint !== "end" || edit.date) return 0;
      // Alternative starts can fall on different days, so each end follows its
      // own. A range across timezones has no counterpart to look for.
      const zone = start.entries.filter(
        (other) => other.sourceZone === entry.sourceZone,
      );
      const own =
        zone.find((other) => dateContext(other) === dateContext(entry)) ??
        zone[0] ??
        start.entries[0];
      return sourceDate(sourceCivil(own)).until(sourceDate(start.date)).days;
    };
    // A reading put back as it was keeps its explanations.
    return entries.every(
      (entry) => corrected(entry, edit, shiftOf(entry)) === sourceCivil(entry),
    )
      ? entries
      : editGroup(entries, edit, shiftOf);
  });
}

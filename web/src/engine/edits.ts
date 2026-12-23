import type { Temporal as TemporalTypes } from "@js-temporal/polyfill";
import { temporal as Temporal } from "./temporal";
import { civilInstants } from "./time";
import type { TimeResult } from "./types";
import { seasonNote, zoneName } from "./zones";

/** The parts of a reading the user chose. */
export interface Edit {
  date?: string;
  time?: string;
  /** The source timezone. The written date and time are then read there. */
  zone?: string;
}

/** Corrections keyed by result group (one detected mention). */
export type Edits = Readonly<Record<string, Edit>>;

// These describe how a date was found, so they end when another is chosen.
const DATE_PROVENANCE =
  /^(?:Date assumed|Year assumed|Reference date used|Date from message context|Date context timezone): |^(?:Date moved to|Next day after|Repeats|Listed after|Time assumed:) | on this date, an hour /;

// These describe how a timezone was found, so they end the same way.
const ZONE_PROVENANCE =
  /^(?:Source timezone assumed|Timezone from message context): |^City interpreted as /;

// This depends on the date and the timezone, so each edit works it out again.
const SEASON_NOTE = / on this date, an hour /;
const TIME_PROVENANCE = /^Time assumed: /;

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
const HALF = /(?: · )?(?:Starting|Read as) [ap]m\b/;
const OCCURRENCE = /(?: · )?(?:First|Second) occurrence \(clocks move back\)$/;

/** A label without the parts that depend on what is being replaced. */
function lastingInterpretation(
  result: TimeResult,
  newDate: boolean,
  newTime: boolean,
): string | undefined {
  const label = result.interpretation
    ?.replace(OCCURRENCE, "")
    .replace(newTime ? HALF : "", "");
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

/** A timezone's offset outside summer time, which is the smaller of the two. */
function standardOffset(zone: string, year: number): number {
  return Math.min(
    ...[1, 7].map(
      (month) =>
        Temporal.PlainDate.from({ year, month, day: 1 }).toZonedDateTime(zone)
          .offsetNanoseconds,
    ),
  );
}

/** The alternatives a chosen timezone leaves open. */
function inZone(entries: TimeResult[], zone: string): TimeResult[] {
  // Choosing the city behind one meaning of CST also settles which "today" the
  // message meant. Any other timezone replaces them all.
  const same = entries.filter((entry) => {
    if (!entry.instant) return false;
    const read = Temporal.Instant.from(entry.instant).toZonedDateTimeISO(
      entry.sourceZone,
    );
    // CST names a standard offset, which Chicago does not use in summer.
    return [
      read.withTimeZone(zone).offsetNanoseconds,
      standardOffset(zone, read.year),
    ].includes(read.offsetNanoseconds);
  });
  const open = same.length ? same : entries;
  const dates = new Set(open.map((entry) => sourceCivil(entry)));
  return open.map((entry) => ({
    ...entry,
    // Keep the clock as written, since the instant belongs to the old timezone.
    edited: { civil: sourceCivil(entry), from: sourceCivil(entry) },
    sourceZone: zone,
    sourceLabel: zoneName(zone),
    interpretation:
      dates.size > 1
        ? (dateContext(entry) ??
          `${DATE_CONTEXT}${
            entry.interpretation &&
            !entry.sourceLabel.includes(entry.interpretation)
              ? `${entry.sourceLabel} · ${entry.interpretation}`
              : entry.sourceLabel
          }`)
        : undefined,
    assumptions: [
      ...entry.assumptions.filter((value) => !ZONE_PROVENANCE.test(value)),
      // The reference date still belongs to the timezone it was read in.
      ...(entry.assumptions.some((value) =>
        /^(?:Reference date used|Date assumed): /.test(value),
      ) &&
      !entry.assumptions.some((value) =>
        value.startsWith("Date context timezone: "),
      )
        ? [`Date context timezone: ${entry.sourceLabel}`]
        : []),
      `Timezone edited: ${zoneName(zone)}`,
    ],
  }));
}

function editGroup(
  detected: TimeResult[],
  edit: Edit,
  /** Days each detected alternative moves, by result ID. */
  shifts: ReadonlyMap<string, number>,
  followsStart: boolean,
): TimeResult[] {
  const entries = edit.zone ? inZone(detected, edit.zone) : detected;
  const readings = new Map<string, TimeResult>();
  // Only the chosen parts are shared. Changing the time keeps alternative
  // dates, and changing either keeps alternative timezones.
  for (const entry of entries) {
    const key = `${entry.sourceZone}-${corrected(entry, edit, shifts.get(entry.id)!)}`;
    if (!readings.has(key)) readings.set(key, entry);
  }
  return [...readings].flatMap(([key, entry]) => {
    const { numericDate, instant: _, dateOnly, ...rest } = entry;
    const shift = shifts.get(entry.id)!;
    const newDate = !!edit.date || !!shift;
    const civil = corrected(entry, edit, shift);
    const interpretation = lastingInterpretation(entry, newDate, !!edit.time);
    const note = newDate
      ? edit.time
        ? `Date and time edited: ${civil.replace("T", " ")}`
        : `Date edited: ${civil.split("T")[0]}`
      : edit.time && `Time edited: ${civil.slice(11)}`;
    const base = {
      ...rest,
      ...(newDate || !numericDate ? {} : { numericDate }),
      interpretation,
      edited: {
        civil,
        from: sourceCivil(entry),
        ...(followsStart ? { followsStart } : {}),
      },
      assumptions: [
        ...entry.assumptions.filter(
          (value) =>
            !(newDate && DATE_PROVENANCE.test(value)) &&
            !(edit.time && TIME_PROVENANCE.test(value)) &&
            !SEASON_NOTE.test(value),
        ),
        ...(note ? [note] : []),
      ],
    };
    const id = `${entry.group}-edited-${key}`;
    if (dateOnly) return [{ ...base, id, dateOnly: civil }];
    const { instants, nonexistent } = civilInstants(
      Temporal.PlainDateTime.from(civil),
      entry.sourceZone,
    );
    if (nonexistent) return [{ ...base, id }];
    const seasonal = (instant: string) =>
      seasonNote({ zone: entry.sourceZone, label: entry.sourceLabel }, instant);
    return instants.map((instant, index) => ({
      ...base,
      assumptions: [...base.assumptions, seasonal(instant) ?? []].flat(),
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
 * another day moves its end too, until the end has a date of its own. The end
 * likewise shares the start's new timezone when the message gave them the same.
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
  const zones = (entries: TimeResult[]) =>
    [...new Set(entries.map((entry) => entry.sourceZone))].join();
  const sharedZone = (
    [{ rangeId, endpoint, exact }]: TimeResult[],
    own: string,
  ) => {
    if (!rangeId || endpoint !== "end" || exact) return;
    for (const [group, entries] of groups)
      if (
        entries[0].rangeId === rangeId &&
        entries[0].endpoint === "start" &&
        zones(entries) === own
      )
        return edits[group]?.zone;
  };
  return [...groups].flatMap(([group, entries]) => {
    const shared = edits[group]?.zone
      ? undefined
      : sharedZone(entries, zones(entries));
    const edit = { ...edits[group], zone: edits[group]?.zone ?? shared };
    const shiftOf = (entry: TimeResult) => {
      const start = starts.get(entry.rangeId ?? "");
      if (!start || entry.endpoint !== "end" || entry.exact || edit.date)
        return 0;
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
    // Pair ends with starts as detected, before a new timezone relabels them.
    const shifts = new Map(
      entries.map((entry) => [entry.id, shiftOf(entry)] as const),
    );
    // A reading put back as it was keeps its explanations.
    return !edit.zone &&
      entries.every(
        (entry) =>
          corrected(entry, edit, shifts.get(entry.id)!) === sourceCivil(entry),
      )
      ? entries
      : editGroup(entries, edit, shifts, !!shared);
  });
}

import { temporal as Temporal } from "./temporal";
import { formatResult, copyText } from "./time";
import { sourcePlaces } from "./places";
import { zoneName } from "./zones";
import type { ConversionOptions, TimeResult } from "./types";

export interface ResultGroup {
  id: string;
  entries: TimeResult[];
  range: boolean;
  ambiguous: boolean;
}

export function resultGroups(results: TimeResult[]): ResultGroup[] {
  const groups = new Map<string, TimeResult[]>();
  for (const result of results) {
    const id = result.rangeId || result.group;
    const entries = groups.get(id) || [];
    entries.push(result);
    groups.set(id, entries);
  }
  return [...groups].map(([id, entries]) => ({
    id,
    entries,
    range: !!entries[0].rangeId,
    ambiguous:
      new Set(entries.map((entry) => entry.group)).size < entries.length,
  }));
}

export function resultSummary(groups: ResultGroup[]): string {
  if (!groups.length) return "Ready";
  const ranges = groups.filter((group) => group.range).length;
  const times = groups.length - ranges;
  const ambiguous = groups.filter((group) => group.ambiguous).length;
  const parts = [
    ...(times ? [`${times} ${times === 1 ? "time" : "times"}`] : []),
    ...(ranges ? [`${ranges} ${ranges === 1 ? "range" : "ranges"}`] : []),
  ];
  return `${parts.join(", ")}${ambiguous ? " · choose an interpretation" : " converted"}`;
}

/** Never combine alternatives into an invented range. */
export function rangePair(
  group: ResultGroup,
): [TimeResult, TimeResult] | undefined {
  if (!group.range || group.ambiguous || group.entries.length !== 2) return;
  const start = group.entries.find((entry) => entry.endpoint === "start");
  const end = group.entries.find((entry) => entry.endpoint === "end");
  if (start?.instant && end?.instant) return [start, end];
}

/** Whether an edit left a range ending before it starts. */
export function endsBeforeStart(group: ResultGroup): boolean {
  if (!group.range || !group.entries.some((entry) => entry.edited))
    return false;
  const instants = (endpoint: "start" | "end", zone?: string) =>
    group.entries.flatMap((entry) =>
      entry.endpoint === endpoint &&
      entry.instant &&
      (!zone || entry.sourceZone === zone)
        ? [Date.parse(entry.instant)]
        : [],
    );
  return group.entries.some((entry) => {
    if (entry.endpoint !== "start" || !entry.instant) return false;
    // Alternatives pair up by timezone; a range across zones has only one end.
    const same = instants("end", entry.sourceZone);
    const ends = same.length ? same : instants("end");
    return ends.length > 0 && Math.max(...ends) < Date.parse(entry.instant);
  });
}

export function copyRangeText(
  pair: [TimeResult, TimeResult],
  options: ConversionOptions,
): string {
  const [start, end] = pair.map((entry) => formatResult(entry, options));
  const interval =
    start.date === end.date && start.zone === end.zone
      ? `${start.time}–${end.time} · ${start.date} · ${start.zone}`
      : `${start.time} · ${start.date} · ${start.zone} → ${end.time} · ${end.date} · ${end.zone}`;
  // Keep both sources, original excerpts and assumptions when they differ.
  return `${interval}\n${[...new Set(pair.map((entry) => copyText(entry, options).split("\n").slice(1).join("\n")))].join("\n")}`;
}

export function humanDate(
  date: string,
  locale = "en-AU",
  long = false,
): string {
  return Temporal.PlainDate.from(date).toLocaleString(
    locale,
    long
      ? { dateStyle: "long" }
      : { weekday: "short", day: "numeric", month: "short", year: "numeric" },
  );
}

/** What the source label leaves out: its meaning, places and UTC offset. */
export function sourceDetails(result: TimeResult): string[] {
  const { sourceLabel, sourceZone, interpretation, instant } = result;
  if (!instant) return [];
  const { offset } =
    Temporal.Instant.from(instant).toZonedDateTimeISO(sourceZone);
  const places = sourcePlaces(sourceLabel, sourceZone, instant);
  return [
    ...(interpretation && !sourceLabel.includes(interpretation)
      ? [interpretation]
      : []),
    ...(places.length ? [places.join(", ")] : []),
    ...(/^UTC(?:$|[+-])/.test(sourceLabel) ? [] : [`UTC${offset}`]),
  ];
}

export function sourceDescription(result: TimeResult): string {
  return [result.sourceLabel, ...sourceDetails(result)].join(" · ");
}

function contextZone(result: TimeResult): string | undefined {
  return result.assumptions
    .find((value) => value.startsWith("Date context timezone: "))
    ?.slice("Date context timezone: ".length);
}

export function referenceSummary(
  result: TimeResult,
  locale: string,
): string | undefined {
  const date = referenceDate(result);
  return date
    ? `Reference: ${humanDate(date, locale)} in ${contextZone(result) ?? (result.dateOnly ? zoneName(result.sourceZone) : result.sourceLabel)}`
    : undefined;
}

/** What a reader should know without opening the details. */
function cautions(result: TimeResult, locale: string): string[] {
  // "New York is on EDT on this date, an hour ahead of EST".
  const season = result.assumptions
    .find((value) => value.includes(" on this date, an hour "))
    ?.split(",")[0];
  // "Listed after 23:00, so it may mean the next day".
  const late = result.assumptions.some((value) =>
    value.endsWith("so it may mean the next day"),
  )
    ? "May mean the next day"
    : undefined;
  const date = assumedSummary(result, locale) ?? countedFrom(result, locale);
  return [date, season, late].filter((value) => value !== undefined);
}

export function assumptionSummary(result: TimeResult, locale: string): string {
  return detailsSummary([result], locale);
}

/** One line for a whole result, saying what its entries share only once. */
export function detailsSummary(entries: TimeResult[], locale: string): string {
  return (
    [...new Set(entries.flatMap((entry) => cautions(entry, locale)))].join(
      " · ",
    ) || "Details"
  );
}

/** Whether clocks move back so that this converted time is shown twice. */
export function targetRepeats(result: TimeResult, zone: string): boolean {
  if (!result.instant) return false;
  const clock = Temporal.Instant.from(result.instant)
    .toZonedDateTimeISO(zone)
    .toPlainDateTime();
  const [earlier, later] = (["earlier", "later"] as const).map(
    (disambiguation) =>
      clock.toZonedDateTime(zone, { disambiguation }).epochMilliseconds,
  );
  return earlier !== later;
}

/** Whether the message gave no timezone, so a default stands in for it. */
export function assumesZone(result: TimeResult): boolean {
  return result.assumptions.some((value) =>
    value.startsWith("Source timezone assumed:"),
  );
}

/** "Tomorrow" in an older message counts from the wrong day. */
function countedFrom(result: TimeResult, locale: string): string | undefined {
  const date = referenceDate(result);
  return date && `Counted from ${humanDate(date, locale)}`;
}

function referenceDate(result: TimeResult): string | undefined {
  return result.assumptions
    .find((value) => value.startsWith("Reference date used: "))
    ?.slice(21);
}

/** The day taken for a time that came without one. */
export const assumedDate = (result: TimeResult): string | undefined =>
  result.assumptions
    .find((value) => value.startsWith("Date assumed: "))
    ?.slice(14);

const repeated = /^Repeats (.+): next on (\d{4}-\d\d-\d\d)$/;
function assumedSummary(
  result: TimeResult,
  locale: string,
): string | undefined {
  const repeat = result.assumptions
    .map((value) => value.match(repeated))
    .find((match) => match);
  if (repeat)
    return `Next of ${repeat[1]}: ${humanDate(repeat[2], locale)} in ${result.sourceLabel}`;
  const date = assumedDate(result);
  if (date)
    // A corrected timezone did not choose the date.
    return `Assuming ${humanDate(date, locale)} in ${(result.edited && contextZone(result)) || result.sourceLabel}`;
}

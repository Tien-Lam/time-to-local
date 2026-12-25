import { temporal as Temporal } from "./temporal";
import { civilInstants, formatResult } from "./time";
import type { ConversionOptions, TimeResult } from "./types";
import { offsetMinutes, zoneName } from "./zones";

/** The clock in a timezone at one moment, to the minute. */
export function clockAt(instant: string, zone: string): string {
  return Temporal.Instant.from(instant)
    .toZonedDateTimeISO(zone)
    .toPlainDateTime()
    .round({ smallestUnit: "minute", roundingMode: "floor" })
    .toString();
}

/** The same clock some minutes earlier or later, into another day if need be. */
export function shiftClock(civil: string, minutes: number): string {
  return Temporal.PlainDateTime.from(civil).add({ minutes }).toString();
}

/** A time on the source clock. Undefined elsewhere means the present. */
export interface PickedTime {
  civil: string;
  /** The moment meant, where the clock alone would leave two. */
  instant?: string;
  /** Which of two results it was picked from. */
  slot?: number;
}

/**
 * The moment a clock is moved to from another one. Moving on through a change
 * of the clocks never turns back: a skipped time lands past the gap, and a
 * repeated one is the first of the two on the way.
 */
export function momentAt(clock: string, zone: string, from: string): string {
  const target = Temporal.PlainDateTime.from(clock);
  const forward = clock > clockAt(from, zone);
  const { instants } = civilInstants(target, zone);
  if (!instants.length)
    return target
      .toZonedDateTime(zone, { disambiguation: forward ? "later" : "earlier" })
      .toInstant()
      .toString();
  const start = Date.parse(from);
  return forward
    ? (instants.find((instant) => Date.parse(instant) > start) ??
        instants.at(-1)!)
    : (instants.filter((instant) => Date.parse(instant) < start).at(-1) ??
        instants[0]);
}

/** A chosen date and time in words, without converting it. */
export function describeClock(
  civil: string,
  options: ConversionOptions,
): { time: string; date: string } {
  const dateOnly = !civil.includes("T");
  return formatResult(
    {
      id: "",
      group: "",
      original: "",
      sourceIndex: 0,
      ...(dateOnly ? { dateOnly: civil } : { instant: `${civil}Z` }),
      sourceZone: "UTC",
      sourceLabel: "",
      assumptions: [],
      occurrences: 1,
    },
    { ...options, targetZone: "UTC" },
  );
}

/**
 * Every moment at which clocks in the source timezone show the chosen time:
 * none when they skip it, and two when they move back over it.
 */
export function pickedTimes(
  civil: string,
  options: ConversionOptions,
): TimeResult[] {
  const { instants } = civilInstants(
    Temporal.PlainDateTime.from(civil),
    options.sourceZone,
  );
  const { time, date } = describeClock(civil, options);
  return instants.map((instant, index) => ({
    id: `picked-${index}`,
    group: "picked",
    original: `${time} · ${date}`,
    sourceIndex: 0,
    instant,
    sourceZone: options.sourceZone,
    sourceLabel: zoneName(options.sourceZone),
    ...(instants.length > 1
      ? {
          interpretation: `${index ? "Second" : "First"} occurrence (clocks move back)`,
        }
      : {}),
    assumptions: [],
    occurrences: 1,
  }));
}

/** "Sydney is 9 hours 30 minutes ahead of London" at that moment. */
export function zoneDifference(
  from: string,
  to: string,
  instant: string,
): string {
  const minutes = offsetMinutes(to, instant) - offsetMinutes(from, instant);
  const names = [zoneName(to), zoneName(from)];
  if (!minutes)
    return names[0] === names[1]
      ? "Both timezones are the same"
      : `${names[0]} and ${names[1]} have the same time`;
  const part = (value: number, unit: string) =>
    value ? [`${value} ${unit}${value === 1 ? "" : "s"}`] : [];
  const size = Math.abs(minutes);
  return `${names[0]} is ${[
    ...part(Math.floor(size / 60), "hour"),
    ...part(Math.round((size % 60) * 100) / 100, "minute"),
  ].join(" ")} ${minutes > 0 ? "ahead of" : "behind"} ${names[1]}`;
}

import { useMemo, useRef, useState } from "react";
import { parseDate, parseTime } from "@internationalized/date";
import type { DateTimePart } from "./DateTimeChoice";
import { Wheel } from "./Wheel";

/** Days on either side. The list moves along when a choice nears its end. */
const REACH = 60;

/**
 * The date and time on wheels, as phones have them. Anything further away than
 * the next weeks is quicker to type or to find in the calendar.
 */
export function DateTimeWheels({
  civil,
  seconds,
  locale,
  hour12,
  onChange,
}: {
  civil: string;
  seconds?: boolean;
  locale: string;
  /** Undefined follows the locale. */
  hour12: boolean | undefined;
  onChange: (part: DateTimePart) => void;
}) {
  const date = parseDate(civil.slice(0, 10));
  const timeText = civil.slice(11);
  const time = timeText ? parseTime(timeText) : undefined;
  const [middle, setMiddle] = useState(date);
  const apart = date.compare(middle);
  if (Math.abs(apart) > REACH / 2) setMiddle(date);
  const middleText = middle.toString();
  const days = useMemo(() => {
    const name = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
    return Array.from({ length: REACH * 2 + 1 }, (_, day) =>
      name.format(
        parseDate(middleText)
          .add({ days: day - REACH })
          .toDate("UTC"),
      ),
    );
  }, [middleText, locale]);
  const lists = useMemo(() => {
    const clock = new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      timeZone: "UTC",
      ...(hour12 === undefined ? {} : { hour12 }),
    });
    const resolved = clock.resolvedOptions();
    const number = (value: number, digits: number) =>
      value.toLocaleString(locale, {
        minimumIntegerDigits: digits,
        useGrouping: false,
      });
    const period = (hour: number) =>
      clock
        .formatToParts(Date.UTC(2000, 0, 1, hour))
        .find(({ type }) => type === "dayPeriod")?.value ??
      (hour < 12 ? "AM" : "PM");
    return {
      // All 24 hours turn together, so passing noon changes am to pm.
      hours: Array.from({ length: 24 }, (_, hour) =>
        resolved.hour12
          ? // Japanese counts 0 to 11 where most languages count 12, 1 to 11.
            number(hour % 12 || (resolved.hourCycle === "h11" ? 0 : 12), 1)
          : number(hour, 2),
      ),
      sixty: Array.from({ length: 60 }, (_, value) => number(value, 2)),
      periods: resolved.hour12 ? [period(9), period(21)] : undefined,
    };
  }, [locale, hour12]);
  // Two wheels can come to rest before the next render. Build on the newest
  // time so the second does not undo the first.
  const newest = useRef(time);
  newest.current = time;
  const change = (part: {
    hour?: number;
    minute?: number;
    second?: number;
  }) => {
    // Hidden milliseconds belong to a detected time, not this one.
    newest.current = newest.current!.set({ millisecond: 0, ...part });
    onChange({ time: newest.current.toString() });
  };
  return (
    <div className="wheels" aria-hidden="true">
      <Wheel
        name="date"
        items={days}
        index={REACH + (Math.abs(apart) > REACH / 2 ? 0 : apart)}
        onChange={(day) =>
          onChange({ date: middle.add({ days: day - REACH }).toString() })
        }
      />
      {time && (
        <>
          <Wheel
            name="hour"
            items={lists.hours}
            index={time.hour}
            cyclic
            onChange={(hour) => change({ hour })}
          />
          <Wheel
            name="minute"
            items={lists.sixty}
            index={time.minute}
            cyclic
            onChange={(minute) => change({ minute })}
          />
          {seconds && (
            <Wheel
              name="second"
              items={lists.sixty}
              index={time.second}
              cyclic
              onChange={(second) => change({ second })}
            />
          )}
          {lists.periods && (
            <Wheel
              name="period"
              items={lists.periods}
              index={time.hour < 12 ? 0 : 1}
              onChange={(period) =>
                change({ hour: (newest.current!.hour % 12) + period * 12 })
              }
            />
          )}
        </>
      )}
    </div>
  );
}

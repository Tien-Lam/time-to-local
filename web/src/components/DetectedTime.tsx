import { useMemo, useRef, type ReactNode } from "react";
import { sourceCivil } from "../engine/edits";
import { temporal as Temporal } from "../engine/temporal";
import { formatResult } from "../engine/time";
import type { ConversionOptions, TimeResult } from "../engine/types";
import { ActionButton } from "./ui/ActionButton";
import { ControlIcon } from "./ui/ControlIcon";
import { Wheel, type WheelItem } from "./Wheel";
import "./DetectedTime.css";

/** The source reading in the same format as the converted time. */
function describe(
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

function wheelOrder(locale: string) {
  const parts = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
    .formatToParts(0)
    .map((part) => part.type);
  const fields = (["day", "month", "year"] as const).filter((field) =>
    parts.includes(field),
  );
  return fields.length === 3
    ? fields.sort((a, b) => parts.indexOf(a) - parts.indexOf(b))
    : (["day", "month", "year"] as const);
}

function DateTimeWheels({
  civil,
  seconds,
  options,
  onChange,
}: {
  civil: string;
  seconds: boolean;
  options: ConversionOptions;
  onChange: (civil: string) => void;
}) {
  const locale = options.locale || "en-AU";
  const dateOnly = !civil.includes("T");
  const date = Temporal.PlainDate.from(civil);
  const time = dateOnly ? undefined : Temporal.PlainTime.from(civil);
  const clock = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        hour: "numeric",
        timeZone: "UTC",
        ...(options.hourCycle && options.hourCycle !== "auto"
          ? { hour12: options.hourCycle === "12" }
          : {}),
      }),
    [locale, options.hourCycle],
  );
  const twelveHour = !!clock.resolvedOptions().hour12;
  const lists = useMemo(() => {
    const number = (value: number, digits = 1) =>
      value.toLocaleString(locale, {
        minimumIntegerDigits: digits,
        useGrouping: false,
      });
    const part = (hour: number, type: "hour" | "dayPeriod") =>
      clock
        .formatToParts(Date.UTC(2000, 0, 1, hour))
        .find((value) => value.type === type)?.value ?? "";
    const sixty = Array.from({ length: 60 }, (_, value) => ({
      text: number(value, 2),
      value,
    }));
    return {
      number,
      months: Array.from({ length: 12 }, (_, month) => ({
        text: new Intl.DateTimeFormat(locale, {
          month: "short",
          timeZone: "UTC",
        }).format(Date.UTC(2000, month, 1)),
        value: month + 1,
      })),
      // All 24 hours turn together, so passing noon changes am to pm.
      hours: Array.from({ length: 24 }, (_, hour) => ({
        text: twelveHour ? number(hour % 12 || 12) : number(hour, 2),
        value: twelveHour ? hour % 12 || 12 : hour,
        period: twelveHour ? Math.floor(hour / 12) : 0,
      })),
      periods: [
        { text: part(9, "dayPeriod") || "AM", value: 0 },
        { text: part(21, "dayPeriod") || "PM", value: 1 },
      ],
      sixty,
    };
  }, [locale, clock, twelveHour]);
  const days: WheelItem[] = Array.from(
    { length: date.daysInMonth },
    (_, day) => ({ text: lists.number(day + 1), value: day + 1 }),
  );
  const firstYear = useRef(Math.min(1970, date.year)).current;
  const lastYear = Math.max(2100, date.year);
  const years: WheelItem[] = Array.from(
    { length: lastYear - firstYear + 1 },
    (_, year) => ({
      text: lists.number(firstYear + year),
      value: firstYear + year,
    }),
  );

  // Two wheels can come to rest before the next render. Build on the newest
  // reading so the second does not undo the first.
  const newest = useRef(civil);
  newest.current = civil;
  function change(value: string) {
    newest.current = value;
    onChange(value);
  }
  function changeDate(fields: { day?: number; month?: number; year?: number }) {
    change(
      dateOnly
        ? Temporal.PlainDate.from(newest.current).with(fields).toString()
        : Temporal.PlainDateTime.from(newest.current).with(fields).toString(),
    );
  }
  function changeTime(fields: {
    hour?: number;
    minute?: number;
    second?: number;
  }) {
    // Hidden milliseconds belong to the detected time, not the chosen one.
    change(
      Temporal.PlainDateTime.from(newest.current)
        .with({ millisecond: 0, ...fields })
        .toString(),
    );
  }

  const dateWheels = {
    day: (
      <Wheel
        key="day"
        label="Day"
        items={days}
        index={date.day - 1}
        cyclic
        onChange={(day) => changeDate({ day: day + 1 })}
      />
    ),
    month: (
      <Wheel
        key="month"
        label="Month"
        items={lists.months}
        index={date.month - 1}
        cyclic
        onChange={(month) => changeDate({ month: month + 1 })}
      />
    ),
    year: (
      <Wheel
        key="year"
        label="Year"
        items={years}
        index={date.year - firstYear}
        onChange={(year) => changeDate({ year: firstYear + year })}
      />
    ),
  };
  return (
    <div className="wheels">
      <div className="wheel-group" role="group" aria-label="Date">
        {wheelOrder(locale).map((field) => dateWheels[field])}
      </div>
      {time && (
        <div className="wheel-group" role="group" aria-label="Time">
          <Wheel
            label="Hour"
            items={lists.hours}
            index={time.hour}
            cyclic
            onChange={(hour) => changeTime({ hour })}
          />
          <Wheel
            label="Minute"
            items={lists.sixty}
            index={time.minute}
            cyclic
            onChange={(minute) => changeTime({ minute })}
          />
          {seconds && (
            <Wheel
              label="Second"
              items={lists.sixty}
              index={time.second}
              cyclic
              onChange={(second) => changeTime({ second })}
            />
          )}
          {twelveHour && (
            <Wheel
              label="AM or PM"
              items={lists.periods}
              index={time.hour < 12 ? 0 : 1}
              onChange={(period) =>
                changeTime({
                  hour:
                    (Temporal.PlainDateTime.from(newest.current).hour % 12) +
                    period * 12,
                })
              }
            />
          )}
        </div>
      )}
    </div>
  );
}

/** Shows how one mention was read and lets the user correct it in place. */
export function DetectedTime({
  children,
  entries,
  options,
  open,
  resettable,
  onOpenChange,
  onEdit,
}: {
  /** The source timezone, shown beside the reading. */
  children: ReactNode;
  /** Every interpretation of one mention. */
  entries: TimeResult[];
  options: ConversionOptions;
  open: boolean;
  resettable: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (civil: string | undefined) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [first] = entries;
  const civil = sourceCivil(first);
  const panel = `edit-${first.group}`;
  const { time, date } = describe(civil, options);
  const reading = `${time ? time + " · " : ""}${date}`;
  const settled = entries.every((entry) => sourceCivil(entry) === civil);
  const detected = Temporal.PlainDateTime.from(first.edited?.from ?? civil);
  const what = first.dateOnly ? "date" : "date and time";
  return (
    <div
      className="detected-time"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        onOpenChange(false);
        trigger.current?.focus();
      }}
    >
      <div className="detected-reading">
        {children}
        <ActionButton
          ref={trigger}
          type="button"
          variant="outline"
          className="detected-trigger"
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          aria-label={
            settled ? `Edit ${what}: ${reading}` : `Edit ${what}: several dates`
          }
          onPress={() => onOpenChange(!open)}
        >
          <span>{settled ? reading : "Several dates"}</span>
          <ControlIcon name="edit" />
        </ActionButton>
        {/* Undo edit says so while open; adding this would move the wheels. */}
        {first.edited && !open && (
          <span className="detected-label">Edited</span>
        )}
      </div>
      {open && (
        <div
          className="detected-editor"
          id={panel}
          role="group"
          aria-label={`Edit ${what} in ${first.sourceLabel}`}
        >
          <DateTimeWheels
            civil={civil}
            seconds={!!(detected.second || detected.millisecond)}
            options={options}
            onChange={onEdit}
          />
          <div className="detected-actions">
            {resettable && (
              <ActionButton
                type="button"
                className="muted"
                onPress={() => {
                  onEdit(undefined);
                  trigger.current?.focus();
                }}
              >
                Undo edit
              </ActionButton>
            )}
            <ActionButton
              type="button"
              className="detected-done"
              onPress={() => {
                onOpenChange(false);
                trigger.current?.focus();
              }}
            >
              Done
            </ActionButton>
          </div>
        </div>
      )}
    </div>
  );
}

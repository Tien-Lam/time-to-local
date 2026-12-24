import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { sourceCivil, type Edit } from "../engine/edits";
import { temporal as Temporal } from "../engine/temporal";
import { formatResult } from "../engine/time";
import type { ConversionOptions, TimeResult } from "../engine/types";
import { resolveZone } from "../engine/zones";
import { ZoneChoice } from "./Choices";
import { ActionButton } from "./ui/ActionButton";
import { ControlIcon } from "./ui/ControlIcon";
import { Wheel, type WheelItem } from "./Wheel";
import "./DetectedTime.css";

/** Wheels and their label count Gregorian days, whatever the locale prefers. */
function gregorian(options: ConversionOptions): string {
  return new Intl.Locale(options.locale || "en-AU", {
    calendar: "gregory",
  }).toString();
}

/** The source reading in the same format as the converted time. */
export function describeReading(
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
    { ...options, locale: gregorian(options), targetZone: "UTC" },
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
  detected,
  options,
  onChange,
}: {
  civil: string;
  /** The reading Undo edit returns to. */
  detected: string;
  options: ConversionOptions;
  onChange: (edit: Edit) => void;
}) {
  const locale = gregorian(options);
  const original = Temporal.PlainDateTime.from(detected);
  const seconds = !!(original.second || original.millisecond);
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
  // Japanese counts 0 to 11 where most languages count 12, 1 to 11.
  const zeroHour = clock.resolvedOptions().hourCycle === "h11";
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
      hours: Array.from({ length: 24 }, (_, hour) => {
        const value = twelveHour ? hour % 12 || (zeroHour ? 0 : 12) : hour;
        return {
          text: number(value, twelveHour ? 1 : 2),
          value,
          period: twelveHour ? Math.floor(hour / 12) : 0,
        };
      }),
      periods: [
        { text: part(9, "dayPeriod") || "AM", value: 0 },
        { text: part(21, "dayPeriod") || "PM", value: 1 },
      ],
      sixty,
    };
  }, [locale, clock, twelveHour, zeroHour]);
  const days: WheelItem[] = Array.from(
    { length: date.daysInMonth },
    (_, day) => ({ text: lists.number(day + 1), value: day + 1 }),
  );
  // Undo must land on a row too, so the detected year is always listed.
  const firstYear = Math.min(1970, date.year, original.year);
  const lastYear = Math.max(2100, date.year, original.year);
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
  function changeDate(fields: { day?: number; month?: number; year?: number }) {
    const next = Temporal.PlainDate.from(newest.current)
      .with(fields)
      .toString();
    newest.current = next + newest.current.slice(next.length);
    onChange({ date: next });
  }
  function changeTime(fields: {
    hour?: number;
    minute?: number;
    second?: number;
  }) {
    // Hidden milliseconds belong to the detected time, not the chosen one.
    newest.current = Temporal.PlainDateTime.from(newest.current)
      .with({ millisecond: 0, ...fields })
      .toString();
    onChange({ time: newest.current.slice(11) });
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

/** Replaces the detected timezone. Empty means as detected. */
function DetectedZone({
  id,
  followsStart,
  current,
  zone,
  onChange,
}: {
  id: string;
  /** This range end uses the timezone chosen for its start. */
  followsStart: boolean;
  /** Every source label in use. */
  current: string;
  zone: string | undefined;
  onChange: (zone: string | undefined) => void;
}) {
  const [text, setText] = useState(zone ?? "");
  const resolved = resolveZone(text, "");
  /** In use before typing began. Unfinished text must not leave its own. */
  const before = useRef(zone);
  return (
    <div
      className="detected-zone"
      onFocus={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          before.current = zone;
      }}
    >
      <label htmlFor={id}>Timezone</label>
      <ZoneChoice
        id={id}
        label="Timezone of this time"
        value={text}
        onChange={(next) => {
          setText(next);
          // "Lahore" passes through "la", so text that names no timezone goes
          // back to the one in use before it.
          const choice = resolveZone(next, "") ?? before.current;
          if ((choice || undefined) !== zone) onChange(choice || undefined);
        }}
        placeholder={followsStart ? "Same as start" : "As detected"}
        describedBy={resolved === undefined ? `${id}-help` : undefined}
        invalid={resolved === undefined}
        triggerLabel="Show timezones for this time"
      />
      {resolved === undefined && (
        <span className="field-note" id={`${id}-help`}>
          Still using {current}. Choose a timezone or city from the list.
        </span>
      )}
    </div>
  );
}

/** The page scrolls, except across a fold, where its root element does. */
function scrollerOf(element: HTMLElement | null): Element {
  for (let node = element?.parentElement; node; node = node.parentElement)
    if (
      node !== document.body &&
      /auto|scroll/.test(getComputedStyle(node).overflowY)
    )
      return node;
  return document.scrollingElement ?? document.documentElement;
}

/** Shows how one mention was read and lets the user correct it in place. */
export function DetectedTime({
  children,
  entries,
  options,
  open,
  resettable,
  zone,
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
  /** The timezone chosen for this mention, if any. */
  zone: string | undefined;
  onOpenChange: (open: boolean) => void;
  onEdit: (edit: Edit | undefined) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // An edit can add or settle alternatives above the editor. Keep the editor
  // under the finger or pointer, by scrolling after a wheel turns and with gaps
  // where the page cannot scroll. Scrolling would dismiss the timezone
  // suggestions, so that field uses only the gaps.
  const held = useRef<{ top: number; page: number; scroll: boolean }>(
    undefined,
  );
  const gaps = useRef({ above: 0, below: 0 });
  const triggerTop = () => trigger.current?.getBoundingClientRect().top ?? 0;
  function hold(scroll: boolean) {
    const page = scrollerOf(root.current).scrollTop;
    held.current = { top: triggerTop(), page, scroll };
  }
  function edit(value: Edit | undefined, scroll: boolean) {
    hold(scroll);
    onEdit(value);
  }
  useLayoutEffect(() => {
    const setGap = (side: "above" | "below", height: number) => {
      gaps.current[side] = Math.max(0, height);
      root.current?.style.setProperty(
        `--held-${side}`,
        `${gaps.current[side]}px`,
      );
    };
    const before = held.current;
    held.current = undefined;
    if (!open) {
      if (gaps.current.above) setGap("above", 0);
      if (gaps.current.below) setGap("below", 0);
      return;
    }
    if (!before) return;
    const scroller = scrollerOf(root.current);
    // Measured within the page, which may have scrolled itself on shrinking.
    const moved = () =>
      triggerTop() + scroller.scrollTop - before.top - before.page;
    if (moved() > 1 && gaps.current.above)
      setGap("above", gaps.current.above - moved());
    // Scrolling reaches no further up than the top of the page.
    const up = before.scroll ? before.page : 0;
    if (moved() < -1 - up) setGap("above", gaps.current.above - moved() - up);
    const page = before.page + (before.scroll ? moved() : 0);
    const scroll = () => {
      if (Math.abs(page - scroller.scrollTop) > 1)
        scroller.scrollTo({ top: page, behavior: "instant" });
    };
    scroll();
    // The first gap can go to filling the screen, and only the next to scrolling.
    for (let tries = 0; tries < 3; tries++) {
      const missing = page - scroller.scrollTop;
      if (missing <= 1) break;
      setGap("below", gaps.current.below + missing);
      scroll();
    }
    // An open timezone list follows its field on resize, but not when it moves.
    window.dispatchEvent(new Event("resize"));
  }, [entries, open]);
  const [resets, setResets] = useState(0);
  const [first] = entries;
  const civil = sourceCivil(first);
  const panel = `edit-${first.group}`;
  const { time, date } = describeReading(civil, options);
  const reading = `${time ? time + " · " : ""}${date}`;
  const settled = entries.every((entry) => sourceCivil(entry) === civil);
  const what = first.dateOnly
    ? "date"
    : first.exact
      ? "date and time"
      : "date, time and timezone";
  return (
    <div
      className="detected-time"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // The first Escape belongs to an open timezone list.
        if (
          event.target instanceof Element &&
          event.target.getAttribute("aria-expanded") === "true" &&
          event.target !== trigger.current
        )
          return;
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
          className="detected-trigger"
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          aria-label={
            settled ? `Edit ${what}: ${reading}` : `Edit ${what}: several dates`
          }
          onPress={() => {
            // Another editor above can close as this one opens.
            if (!open) hold(true);
            onOpenChange(!open);
          }}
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
            detected={first.edited?.from ?? civil}
            options={options}
            onChange={(value) => edit(value, true)}
          />
          {!first.dateOnly && !first.exact && (
            <DetectedZone
              // Undo edit also clears unfinished text.
              key={resets}
              id={`zone-${first.group}`}
              followsStart={!!first.edited?.followsStart}
              current={[
                ...new Set(entries.map((entry) => entry.sourceLabel)),
              ].join(" or ")}
              zone={zone}
              onChange={(zone) => edit({ zone }, false)}
            />
          )}
          <div className="detected-actions">
            {resettable && (
              <ActionButton
                type="button"
                className="muted"
                onPress={() => {
                  edit(undefined, true);
                  setResets((count) => count + 1);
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

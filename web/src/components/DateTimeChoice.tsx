import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
} from "react";
import { parseDate, parseDateTime, parseTime } from "@internationalized/date";
import {
  DateInput,
  DatePicker,
  Group,
  Label,
} from "react-aria-components/DatePicker";
import { TimeField } from "react-aria-components/TimeField";
import { I18nProvider } from "react-aria-components/I18nProvider";
import type { ConversionOptions } from "../engine/types";
import { DateTimeWheels } from "./DateTimeWheels";
import { SteppedSegment } from "./SteppedSegment";
import { CalendarButton, CalendarPopover } from "./CalendarPopover";
import "./DateChoice.css";
import "./DateTimeChoice.css";

/** What was changed: the date, the time, or both when a step passes midnight. */
export interface DateTimePart {
  date?: string;
  time?: string;
}

export interface DateTimeChoiceProps {
  /** "2026-04-09", or with a time, "2026-04-09T15:00:00". */
  civil: string;
  /** Offer seconds too. */
  seconds?: boolean;
  /** Dates are Gregorian, whatever calendar this locale prefers. */
  locale: string;
  hourCycle: ConversionOptions["hourCycle"];
  onChange: (part: DateTimePart) => void;
  /** Steps the moment, where one is known, instead of only the clock. */
  onStep?: (minutes: number) => void;
}

/** A year is typed one digit at a time, and "2" is not yet a year. The end
 * leaves room for other timezones and range ends before five-digit years. */
const isYear = (year: number) => year >= 1000 && year <= 9000;

/** Meetings start on the quarter hour. Any other minute can be typed. */
const MINUTES = 15;

// The CSS that holds the space while loading asks the same.
const TOUCH = "(pointer: coarse)";
function onTouchChange(notify: () => void) {
  const query = matchMedia(TOUCH);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

/** The part of a date or time that an event belongs to. */
const partOf = (target: EventTarget | null) =>
  target instanceof HTMLElement ? target.dataset.type : undefined;

/** The last day of the month, where the field shows a day past it. The field
 * itself corrects such a date only when it is left. */
function correctedDate(field: Element): string | undefined {
  const [year, month, day] = ["year", "month", "day"].map((type) => {
    const part = field.querySelector(
      `[role="spinbutton"][data-type="${type}"]`,
    );
    return part?.hasAttribute("data-placeholder")
      ? 0
      : Number(part?.getAttribute("aria-valuenow"));
  });
  if (!isYear(year) || !month || !day) return;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day > last
    ? new Date(Date.UTC(year, month - 1, last)).toISOString().slice(0, 10)
    : undefined;
}

/** Whether focus is leaving a field with some of its parts still empty. */
function leavesUnfinished(event: FocusEvent<Element>): boolean {
  const field = event.currentTarget;
  return (
    !field.contains(event.relatedTarget) &&
    !!field.querySelector("[data-placeholder]")
  );
}

/**
 * One date and time: typed part by part with a keyboard or number keypad, or
 * picked from a calendar. A mouse also gets arrows on every part, and a finger
 * the wheels it knows from its phone.
 */
export function DateTimeChoice({
  civil,
  seconds,
  locale,
  hourCycle,
  onChange,
  onStep,
}: DateTimeChoiceProps) {
  const [open, setOpen] = useState(false);
  // An unfinished part goes back to the value in use when its field is left.
  const [dateReset, setDateReset] = useState(0);
  const [timeReset, setTimeReset] = useState(0);
  const [typed, setTypedState] = useState<string>();
  // Leaving the field can change it just before the blur handler looks.
  const newestTyped = useRef(typed);
  const setTyped = (value: string | undefined) => {
    newestTyped.current = value;
    setTypedState(value);
  };
  const dateFocused = useRef(false);
  // The fields drop unfinished typing when given another object, even an equal
  // one, so other updates on the page must not make new ones.
  const dateText = typed ?? civil.slice(0, 10);
  const timeText = civil.slice(11);
  const date = useMemo(() => parseDate(dateText), [dateText]);
  const time = useMemo(
    () => (timeText ? parseTime(timeText) : undefined),
    [timeText],
  );
  function resetDate() {
    setTyped(undefined);
    setDateReset((count) => count + 1);
  }
  const touch = useSyncExternalStore(
    onTouchChange,
    () => matchMedia(TOUCH).matches,
  );
  function step(type: string, direction: 1 | -1) {
    const now = parseDateTime(civil).set({ millisecond: 0 });
    const day = civil.slice(0, 10);
    if (type === "day" || type === "month" || type === "year") {
      const next = parseDate(day).add({ [`${type}s`]: direction });
      if (!isYear(next.year)) return;
      // Typing that is not a date yet gives way to the one in use.
      setTyped(undefined);
      return onChange({ date: next.toString() });
    }
    // The same day's morning or afternoon.
    if (type === "dayPeriod")
      return onChange({
        time: now
          .set({ hour: (now.hour + 12) % 24 })
          .toString()
          .slice(11),
      });
    const past = now.minute % MINUTES;
    const minutes =
      type === "hour"
        ? 60 * direction
        : direction > 0
          ? MINUTES - past
          : -(past || MINUTES);
    if (type !== "second" && onStep) return onStep(minutes);
    const next = now
      .add(type === "second" ? { seconds: direction } : { minutes })
      .toString();
    onChange({
      // A day that did not change can still be one of two readings.
      ...(next.slice(0, 10) === day ? {} : { date: next.slice(0, 10) }),
      time: next.slice(11),
    });
  }
  const root = useRef<HTMLDivElement>(null);
  // Typing that the fields take one part at a time, read as a whole here.
  const digits = useRef("");
  const typedWhole = (event: InputEvent) => {
    const part = partOf(event.target);
    const field = (event.target as Element).closest(".date-input");
    if (part === "day" || part === "month" || part === "year") {
      // The field has the digit once this event is over.
      setTimeout(() => {
        const corrected = field?.isConnected && correctedDate(field);
        // It keeps what was typed: "31" can still be followed by its month.
        if (!corrected || corrected === civil.slice(0, 10)) return;
        setTyped(dateText);
        onChange({ date: corrected });
      });
      return;
    }
    // "2 30 15" ends in seconds, which are no part of such a time.
    if (part === "second" || !/^\d$/.test(event.data ?? "")) {
      digits.current = "";
      return;
    }
    // "1530" is a time on a 24-hour clock, also where the field counts to 12.
    const typed =
      part === "hour" && digits.current.length > 1 ? "" : digits.current;
    digits.current = typed || part === "hour" ? typed + event.data : "";
    const [, hour, minute] =
      digits.current.match(/^(1[3-9]|2[0-3]|00)([0-5]\d)$/) ?? [];
    if (hour) onChange({ time: `${hour}:${minute}:00` });
    if (digits.current.length > 3) digits.current = "";
  };
  const whole = useRef(typedWhole);
  whole.current = typedWhole;
  useEffect(() => {
    // React has no event for it. The parts listen first, being further in.
    const listen = (event: InputEvent) => whole.current(event);
    const field = root.current;
    field?.addEventListener("beforeinput", listen);
    return () => field?.removeEventListener("beforeinput", listen);
  }, []);
  const arrows = touch ? undefined : step;
  const weekday = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    timeZone: "UTC",
  }).format(date.toDate("UTC"));
  return (
    <I18nProvider locale={locale}>
      <div
        className="date-time"
        ref={root}
        onPointerDown={() => {
          digits.current = "";
        }}
        onKeyDown={({ key }) => {
          // Phone keyboards do not say which key it was, also for a digit.
          if (key.length > 1 && key !== "Unidentified" && key !== "Process")
            digits.current = "";
        }}
      >
        <DatePicker
          className="date-choice date-time-date"
          value={date}
          onChange={(next) => {
            if (!next) return;
            const value = next.toString();
            if (isYear(next.year)) {
              setTyped(undefined);
              onChange({ date: value });
            } else if (dateFocused.current) setTyped(value);
            // Leaving the field can settle its parts into such a year.
            else resetDate();
          }}
          granularity="day"
          isOpen={open}
          onOpenChange={setOpen}
        >
          <div className="date-time-label">
            <Label className="date-choice-label">Date</Label>
            <span>{weekday}</span>
          </div>
          <Group
            className="date-choice-control"
            onFocus={() => {
              dateFocused.current = true;
            }}
            onBlur={(event) => {
              if (event.currentTarget.contains(event.relatedTarget)) return;
              dateFocused.current = false;
              if (newestTyped.current || leavesUnfinished(event)) resetDate();
            }}
          >
            <DateInput key={dateReset} className="date-input choice-trigger">
              {(segment) => (
                <SteppedSegment segment={segment} onStep={arrows} />
              )}
            </DateInput>
            <CalendarButton label="Choose date" />
          </Group>
          <CalendarPopover open={open} />
        </DatePicker>
        {time && (
          <TimeField
            key={timeReset}
            className="date-choice date-time-time"
            value={time}
            onChange={(next) => {
              // Hidden milliseconds belong to a detected time, not this one.
              if (next)
                onChange({ time: next.set({ millisecond: 0 }).toString() });
            }}
            granularity={seconds ? "second" : "minute"}
            hourCycle={
              hourCycle === "12" ? 12 : hourCycle === "24" ? 24 : undefined
            }
            onBlur={(event) => {
              if (leavesUnfinished(event)) setTimeReset((count) => count + 1);
            }}
          >
            <Label className="date-choice-label">Time</Label>
            <div className="date-choice-control">
              <DateInput className="date-input choice-trigger">
                {(segment) => (
                  <SteppedSegment segment={segment} onStep={arrows} />
                )}
              </DateInput>
            </div>
          </TimeField>
        )}
        {touch && (
          <DateTimeWheels
            civil={civil}
            seconds={seconds}
            locale={locale}
            hour12={
              hourCycle && hourCycle !== "auto" ? hourCycle === "12" : undefined
            }
            onChange={onChange}
          />
        )}
      </div>
    </I18nProvider>
  );
}

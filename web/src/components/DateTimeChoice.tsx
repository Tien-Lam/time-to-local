import {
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
  const arrows = touch ? undefined : step;
  const weekday = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    timeZone: "UTC",
  }).format(date.toDate("UTC"));
  return (
    <I18nProvider locale={locale}>
      <div className="date-time">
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

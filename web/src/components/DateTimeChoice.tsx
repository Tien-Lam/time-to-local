import { useMemo, useRef, useState, type FocusEvent } from "react";
import { parseDate, parseTime } from "@internationalized/date";
import {
  DateInput,
  DatePicker,
  DateSegment,
  Group,
  Label,
} from "react-aria-components/DatePicker";
import { TimeField } from "react-aria-components/TimeField";
import { I18nProvider } from "react-aria-components/I18nProvider";
import type { ConversionOptions } from "../engine/types";
import { DaySlider } from "./DaySlider";
import { CalendarButton, CalendarPopover } from "./CalendarPopover";
import "./DateChoice.css";
import "./DateTimeChoice.css";

export interface DateTimeChoiceProps {
  /** "2026-04-09", or with a time, "2026-04-09T15:00:00". */
  civil: string;
  /** Offer seconds too. */
  seconds?: boolean;
  /** Dates are Gregorian, whatever calendar this locale prefers. */
  locale: string;
  hourCycle: ConversionOptions["hourCycle"];
  onChange: (part: { date: string } | { time: string }) => void;
  /** Leaves out the slider, where something else sweeps the day. */
  sliderless?: boolean;
}

/** A year is typed one digit at a time, and "2" is not yet a year. The end
 * leaves room for other timezones and range ends before five-digit years. */
const isYear = (year: number) => year >= 1000 && year <= 9000;

/** Whether focus is leaving a field with some of its parts still empty. */
function leavesUnfinished(event: FocusEvent<Element>): boolean {
  const field = event.currentTarget;
  return (
    !field.contains(event.relatedTarget) &&
    !!field.querySelector("[data-placeholder]")
  );
}

/**
 * One date and time, set in whichever way suits the hand: typed part by part
 * with a number keypad or arrow keys, picked from a calendar, or dragged along
 * the day. Every way changes the same value at once.
 */
export function DateTimeChoice({
  civil,
  seconds,
  locale,
  hourCycle,
  onChange,
  sliderless,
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
  const clock = (hour: number, minute?: number) =>
    new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      ...(minute === undefined ? {} : { minute: "2-digit" }),
      ...(hourCycle && hourCycle !== "auto"
        ? { hour12: hourCycle === "12" }
        : {}),
      timeZone: "UTC",
    }).format(Date.UTC(2000, 0, 1, hour, minute ?? 0));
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
                <DateSegment
                  className="date-choice-segment"
                  segment={segment}
                />
              )}
            </DateInput>
            <CalendarButton label="Choose date" />
          </Group>
          <CalendarPopover open={open} />
        </DatePicker>
        {time && (
          <>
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
                    <DateSegment
                      className="date-choice-segment"
                      segment={segment}
                    />
                  )}
                </DateInput>
              </div>
            </TimeField>
            {!sliderless && (
              <DaySlider
                label="Time of day"
                minutes={time.hour * 60 + time.minute}
                text={clock(time.hour, time.minute)}
                hours={[0, 6, 12, 18].map((hour) => clock(hour))}
                onChange={(minutes) =>
                  onChange({
                    time: time
                      .set({
                        hour: Math.floor(minutes / 60),
                        minute: minutes % 60,
                        second: 0,
                        millisecond: 0,
                      })
                      .toString(),
                  })
                }
              />
            )}
          </>
        )}
      </div>
    </I18nProvider>
  );
}

import { CalendarButton, CalendarPopover } from "./CalendarPopover";
import { useContext, useEffect, useMemo, useState } from "react";
import { parseDate, toCalendar } from "@internationalized/date";
import {
  DateInput,
  DatePicker,
  DateSegment,
  Group,
  Label,
  type DateSegmentProps,
} from "react-aria-components/DatePicker";
import { DateFieldStateContext } from "react-aria-components/DateField";
import "./DateChoice.css";

// Every control built on React Aria's date fields loads as this one file.
export { DateTimeChoice } from "./DateTimeChoice";

export interface DateChoiceProps {
  id: string;
  label: string;
  value: string;
  describedBy?: string;
  onChange: (value: string) => void;
  onValidityChange?: (valid: boolean) => void;
}

function ReferenceDateSegment({
  segment,
  onValidityChange,
}: Pick<DateSegmentProps, "segment"> &
  Pick<DateChoiceProps, "onValidityChange">) {
  const state = useContext(DateFieldStateContext);
  const segments = state?.segments.filter((part) => part.isEditable) ?? [];
  const blank = segments.every((part) => part.isPlaceholder);
  const complete = segments.every((part) => !part.isPlaceholder);
  const committed = state?.value && toCalendar(state.value, state.calendar);
  const matchesCommitted = segments
    .filter((part) => ["year", "month", "day"].includes(part.type))
    .every(
      (part) =>
        committed &&
        part.value === committed[part.type as "year" | "month" | "day"],
    );
  const valid =
    (blank && !committed) ||
    (complete && !!committed && matchesCommitted && !state?.isInvalid);

  useEffect(() => {
    if (segment.type === "year") onValidityChange?.(valid);
  }, [onValidityChange, segment.type, valid]);

  return <DateSegment className="date-choice-segment" segment={segment} />;
}

export function DateChoice({
  id,
  label,
  value,
  describedBy,
  onChange,
  onValidityChange,
}: DateChoiceProps) {
  const date = useMemo(() => (value ? parseDate(value) : null), [value]);
  const [isOpen, setIsOpen] = useState(false);
  const [inputReset, setInputReset] = useState(0);

  function clearDate() {
    // Reset partial segments too, even when the committed value is already empty.
    setInputReset((version) => version + 1);
    setIsOpen(false);
    onValidityChange?.(true);
    onChange("");
  }

  return (
    <DatePicker
      className="date-choice"
      aria-describedby={describedBy}
      value={date}
      onChange={(nextDate) => onChange(nextDate?.toString() ?? "")}
      granularity="day"
      isOpen={isOpen}
      onOpenChange={setIsOpen}
    >
      <Label className="date-choice-label">{label}</Label>
      <Group id={id} className="date-choice-control">
        <DateInput key={inputReset} className="date-input choice-trigger">
          {(segment) => (
            <ReferenceDateSegment
              segment={segment}
              onValidityChange={onValidityChange}
            />
          )}
        </DateInput>
        {value && (
          <button
            className="date-choice-clear-button"
            type="button"
            aria-label="Clear reference date"
            onClick={clearDate}
          >
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
              <path d="m6 6 8 8M14 6l-8 8" />
            </svg>
          </button>
        )}
        <CalendarButton label="Choose reference date" />
      </Group>
      <CalendarPopover open={isOpen}>
        <button
          className="calendar-clear-choice"
          type="button"
          aria-label="Clear reference date"
          onClick={clearDate}
        >
          Use today automatically
        </button>
      </CalendarPopover>
    </DatePicker>
  );
}

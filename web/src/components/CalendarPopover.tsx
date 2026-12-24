import type { ReactNode } from "react";
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
} from "react-aria-components/DatePicker";
import { Dialog } from "react-aria-components/Dialog";
import { Heading } from "react-aria-components/Heading";
import { ResizeSafePopover } from "./ResizeSafePopover";

/** The button that opens the calendar, inside a DatePicker's field. */
export function CalendarButton({ label }: { label: string }) {
  return (
    <Button className="date-choice-calendar-button" aria-label={label}>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <rect x="3" y="4.5" width="14" height="13" rx="2" />
        <path d="M6.5 2.5v4M13.5 2.5v4M3 8.5h14" />
      </svg>
    </Button>
  );
}

function Navigation({ slot, path }: { slot: string; path: string }) {
  return (
    <Button slot={slot} className="calendar-navigation">
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <path d={path} />
      </svg>
    </Button>
  );
}

/** The month shown by every DatePicker. */
export function CalendarPopover({
  open,
  children,
}: {
  open: boolean;
  /** Further actions below the month. */
  children?: ReactNode;
}) {
  return (
    <ResizeSafePopover
      className="choice-popover calendar-popover"
      inert={!open}
      aria-hidden={!open}
      placement="bottom start"
      offset={8}
      containerPadding={12}
      shouldFlip
    >
      <Dialog className="calendar-dialog">
        <Calendar className="date-choice-calendar">
          <header className="calendar-header">
            <Navigation slot="previous" path="m12 5-5 5 5 5" />
            <Heading className="calendar-heading" />
            <Navigation slot="next" path="m8 5 5 5-5 5" />
          </header>
          <CalendarGrid className="calendar-grid">
            <CalendarGridHeader>
              {(day) => (
                <CalendarHeaderCell className="calendar-weekday">
                  {day}
                </CalendarHeaderCell>
              )}
            </CalendarGridHeader>
            <CalendarGridBody>
              {(day) => <CalendarCell date={day} className="calendar-day" />}
            </CalendarGridBody>
          </CalendarGrid>
        </Calendar>
        {children}
      </Dialog>
    </ResizeSafePopover>
  );
}

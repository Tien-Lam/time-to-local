import type { ComponentProps } from "react";
import { DateSegment } from "react-aria-components/DatePicker";
import { ControlIcon } from "./ui/ControlIcon";

type Segment = ComponentProps<typeof DateSegment>["segment"];

/**
 * One part of a date or time between arrows that turn it, for a mouse. The part
 * is a spin button of its own, which keyboards and screen readers use, so the
 * arrows are neither a tab stop nor announced again.
 */
export function SteppedSegment({
  segment,
  onStep,
}: {
  segment: Segment;
  /** Undefined leaves out the arrows. */
  onStep: ((type: Segment["type"], direction: 1 | -1) => void) | undefined;
}) {
  const part = (
    <DateSegment className="date-choice-segment" segment={segment} />
  );
  if (!onStep || segment.type === "literal") return part;
  const arrow = (direction: 1 | -1) => (
    // Not a button: the field moves on to the next focusable part as it is typed.
    <span
      className="part-arrow"
      data-step={direction}
      aria-hidden="true"
      // The field would otherwise take the press to choose a part itself.
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => {
        event.stopPropagation();
        event.preventDefault();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onStep(segment.type, direction);
      }}
    >
      <ControlIcon name="chevron" size={18} />
    </span>
  );
  return (
    <span className="date-part" data-part={segment.type}>
      {arrow(1)}
      {part}
      {arrow(-1)}
    </span>
  );
}

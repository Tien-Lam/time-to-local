import { useRef } from "react";

const STEP = 15;
const LAST_STEP = 24 * 60 - STEP;

/** Sweeps the day in quarter hours, from any minute. */
export function DaySlider({
  label,
  minutes,
  text,
  hours,
  onChange,
}: {
  label: string;
  minutes: number;
  text: string;
  /** Labels for midnight, 6, noon and 18. */
  hours?: string[];
  onChange: (minutes: number) => void;
}) {
  // A finger that lands here may be starting to scroll the page. Browsers move
  // the thumb at once, so its value waits for a sideways drag or a tap.
  const press = useRef<{ x: number; waiting: boolean; value?: number }>(
    undefined,
  );
  const cancelled = useRef(false);
  const move = (value: number) => {
    // A pointer names a place. Keys and screen readers step from where it is.
    const snap = press.current
      ? Math.round
      : value > minutes
        ? Math.ceil
        : Math.floor;
    // The day's last minutes are past the last step, which must not pull back.
    const next = Math.min(
      snap(value / STEP) * STEP,
      press.current ? LAST_STEP : Math.max(LAST_STEP, minutes),
    );
    if (press.current) press.current.value = undefined;
    if (next !== minutes) onChange(next);
  };
  return (
    <div className="day-slider">
      <input
        type="range"
        aria-label={label}
        aria-valuetext={text}
        min={0}
        max={24 * 60 - 1}
        value={minutes}
        onPointerDown={(event) => {
          cancelled.current = false;
          if (event.button !== 0) return;
          press.current = {
            x: event.clientX,
            waiting: event.pointerType === "touch",
          };
        }}
        onPointerMove={(event) => {
          if (press.current && Math.abs(event.clientX - press.current.x) > 6)
            press.current.waiting = false;
        }}
        onPointerUp={() => {
          // A tap, or one that drifted too little for the thumb to follow.
          const value = press.current?.value;
          if (value !== undefined) move(value);
          // Firefox reports the final place just after this event.
          const ended = press.current;
          if (ended) ended.waiting = false;
          setTimeout(() => {
            if (press.current === ended) press.current = undefined;
          });
        }}
        onPointerCancel={() => {
          cancelled.current = !!press.current?.waiting;
          press.current = undefined;
        }}
        onKeyDown={() => {
          cancelled.current = false;
          press.current = undefined;
        }}
        onChange={(event) => {
          const value = Number(event.target.value);
          if (cancelled.current) return;
          if (press.current?.waiting) press.current.value = value;
          else move(value);
        }}
      />
      {hours && (
        <div className="day-slider-hours" aria-hidden="true">
          {hours.map((hour) => (
            <span key={hour}>{hour}</span>
          ))}
        </div>
      )}
    </div>
  );
}

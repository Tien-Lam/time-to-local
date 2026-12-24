import { ControlIcon } from "./ui/ControlIcon";

export type CopyState =
  { id: string; state: "success" | "failure" } | undefined;

/** The label of a Copy button, which reports how copying went. */
export function CopyFeedback({
  id,
  state,
  label = "Copy",
}: {
  id: string;
  state: CopyState;
  label?: string;
}) {
  return state?.id === id && state.state === "success" ? (
    <>
      <ControlIcon name="check" className="copy-check" size="1em" /> Copied
    </>
  ) : state?.id === id && state.state === "failure" ? (
    "Retry"
  ) : (
    label
  );
}

/** A converted clock time, with a smaller am or pm. */
export function HeroTime({ time }: { time: string }) {
  return (
    <div className="hero-time">
      {time
        .split(/(\s+[ap]m)$/i)
        .filter(Boolean)
        .map((part, index) => (
          <span
            className={index === 0 ? "time-number" : "clock-suffix"}
            key={index}
          >
            {part}
          </span>
        ))}
    </div>
  );
}

/** "+1 day", when the converted time falls on another date. */
export function DayShift({ days }: { days: number }) {
  return days === 0 ? null : (
    <span className="day-shift">
      {days > 0 ? "+" : ""}
      {days} day{Math.abs(days) !== 1 ? "s" : ""}
    </span>
  );
}

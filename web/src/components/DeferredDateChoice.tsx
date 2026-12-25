import { useEffect, useState } from "react";
import type { DateChoiceProps } from "./DateChoice";
import type { DateTimeChoiceProps } from "./DateTimeChoice";
import { ActionButton } from "./ui/ActionButton";
import { dateControlUrl } from "virtual:date-control-url";
// Keep styling available even if the dynamic JS request fails or is retried.
import "./DateChoice.css";
import "./DateTimeChoice.css";

type DateControls = typeof import("./DateChoice");
let loadedControls: DateControls | undefined;

/** Loads the date and time fields on first use, with an explicit retry. */
function useDateControls() {
  const [controls, setControls] = useState(() => loadedControls);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (controls) return;
    let active = true;
    setFailed(false);
    const timeout = setTimeout(() => {
      if (!active) return;
      active = false;
      setFailed(true);
    }, 12_000);
    const url = new URL(dateControlUrl, location.href);
    // Chromium caches a rejected module load. A user-requested retry needs a
    // distinct URL for the same immutable file; no message/date enters it.
    if (attempt) url.searchParams.set("date-control-retry", String(attempt));
    const load = import(/* @vite-ignore */ url.href) as Promise<DateControls>;
    void load.then(
      (module) => {
        clearTimeout(timeout);
        loadedControls = module;
        if (active) setControls(module);
      },
      () => {
        clearTimeout(timeout);
        if (active) setFailed(true);
      },
    );
    return () => {
      clearTimeout(timeout);
      active = false;
    };
  }, [controls, attempt]);
  return {
    controls,
    failed,
    retry: () => setAttempt((value) => value + 1),
  };
}

function Pending({
  label,
  failed,
  retry,
}: {
  label: string;
  failed: boolean;
  retry: () => void;
}) {
  return (
    <div className="date-choice">
      <span className="date-choice-label">{label}</span>
      <div className="date-choice-control date-choice-pending">
        <p role="status">
          {failed ? "Unable to load dates." : "Loading date controls…"}
        </p>
        {failed && (
          <ActionButton
            type="button"
            aria-label="Retry date controls"
            className="date-choice-retry"
            onPress={retry}
          >
            Retry
          </ActionButton>
        )}
      </div>
    </div>
  );
}

export function DeferredDateChoice(props: DateChoiceProps) {
  const { controls, ...state } = useDateControls();
  return controls ? (
    <controls.DateChoice {...props} />
  ) : (
    <Pending label={props.label} {...state} />
  );
}

export function DeferredDateTimeChoice(props: DateTimeChoiceProps) {
  const { controls, ...state } = useDateControls();
  // An overnight range on the last day of 9999 ends in a five-digit year.
  if (/^[+-]/.test(props.civil))
    return <p className="field-note">This date is too far away to edit.</p>;
  if (controls) return <controls.DateTimeChoice {...props} />;
  const timed = props.civil.includes("T");
  return (
    <div
      className="date-time date-time-pending"
      data-timed={timed && !props.sliderless}
    >
      <Pending label={timed ? "Date and time" : "Date"} {...state} />
    </div>
  );
}

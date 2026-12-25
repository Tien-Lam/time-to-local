import { useEffect, useRef, useState } from "react";
import {
  clockAt,
  describeClock,
  pickedTimes,
  shiftClock,
  zoneDifference,
  type PickedTime,
} from "../engine/pick";
import { formatResult } from "../engine/time";
import type { ConversionOptions, TimeResult } from "../engine/types";
import { resolveZone, zoneName } from "../engine/zones";
import type { Preferences } from "../platform/preferences";
import { ZoneChoice } from "./Choices";
import {
  CopyFeedback,
  DayShift,
  HeroTime,
  type CopyState,
} from "./ConvertedTime";
import type { DateTimePart } from "./DateTimeChoice";
import { DeferredDateTimeChoice } from "./DeferredDateChoice";
import { gregorian } from "./DetectedTime";
import { Sky } from "./Sky";
import { minuteOf } from "./skyline";
import { SegmentedChoice } from "./SegmentedChoice";
import { ActionButton } from "./ui/ActionButton";
import { ControlIcon } from "./ui/ControlIcon";
import "./SimpleConverter.css";

type Choices = Pick<Preferences, "pickFrom" | "pickTo" | "hourCycle">;

function ZoneField({
  id,
  label,
  value,
  device,
  typing,
  onTyping,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  device: string;
  typing: boolean;
  onTyping: (typing: boolean) => void;
  onChange: (value: string) => void;
}) {
  const known = typing || resolveZone(value, device) !== undefined;
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <ZoneChoice
        id={id}
        label={`${label} timezone`}
        value={value}
        onChange={onChange}
        placeholder={`${zoneName(device)} (your timezone)`}
        invalid={!known}
        onTypingChange={onTyping}
        triggerLabel={`Show timezones to convert ${label.toLowerCase()}`}
      />
    </>
  );
}

/** "Second occurrence", of an hour that the clocks move back over. */
const occurrence = (result: TimeResult) =>
  result.interpretation!.split(" (")[0];

/** Converts one chosen date and time, without a message to read it from. */
export function SimpleConverter({
  picked,
  onPick,
  choices,
  onChoose,
  device,
  locale,
  copyState,
  onCopy,
  onTypingZone,
}: {
  /** Undefined follows the present. */
  picked: PickedTime | undefined;
  onPick: (time: PickedTime | undefined) => void;
  choices: Choices;
  onChoose: (choices: Partial<Choices>) => void;
  device: string;
  locale: string;
  copyState: CopyState;
  onCopy: (result: TimeResult, options: ConversionOptions) => void;
  onTypingZone: (key: "pickFrom" | "pickTo", typing: boolean) => void;
}) {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    if (picked !== undefined) return;
    // Keep up with the clock, except under someone's typing.
    const refresh = () => {
      if (!document.activeElement?.closest(".simple-converter .date-time"))
        setNow(new Date().toISOString());
    };
    const timer = setInterval(refresh, 5_000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [picked]);
  // Everything waits in place while a timezone's name is being typed.
  const [typing, setTyping] = useState<"from" | "to">();
  const namedFrom = resolveZone(choices.pickFrom, device);
  const namedTo = resolveZone(choices.pickTo, device);
  const lastFrom = useRef(namedFrom ?? device);
  const lastTo = useRef(namedTo ?? device);
  // "Catania" passes through "CAT", which is not a choice.
  if (namedFrom && typing !== "from") lastFrom.current = namedFrom;
  if (namedTo && typing !== "to") lastTo.current = namedTo;
  const type = (side: "from" | "to", active: boolean) => {
    onTypingZone(side === "from" ? "pickFrom" : "pickTo", active);
    setTyping((now) => (active ? side : now === side ? undefined : now));
  };
  const shownFrom = namedFrom ?? lastFrom.current;
  const from = namedFrom ?? (typing === "from" ? lastFrom.current : undefined);
  const to = namedTo ?? (typing === "to" ? lastTo.current : undefined);
  const civil = picked?.civil ?? clockAt(now, shownFrom);
  const options: ConversionOptions = {
    sourceZone: shownFrom,
    targetZone: to ?? device,
    hourCycle: choices.hourCycle,
    // The result counts in the same calendar as the fields.
    locale: gregorian(locale),
  };
  const isPicked = ({ instant }: Pick<TimeResult, "instant">) =>
    !!picked?.instant && Date.parse(instant!) === Date.parse(picked.instant);
  const results =
    from && to
      ? pickedTimes(civil, options).filter(
          // The present moment is known, even in an hour that repeats.
          ({ instant }, _, all) =>
            all.length < 2 ||
            (picked
              ? // Another timezone can leave the moment behind.
                !all.some(isPicked) || isPicked({ instant })
              : Math.abs(Date.parse(instant!) - Date.parse(now)) < 60_000),
        )
      : [];
  const repeats = results.length > 1;
  const clock = describeClock(civil, options);
  const here =
    results.length === 1 &&
    formatResult(results[0], {
      ...options,
      targetZone: options.sourceZone,
    });
  // Two wheels can come to rest before the next render.
  const newest = useRef(civil);
  newest.current = civil;
  function change({ date, time }: DateTimePart) {
    newest.current = `${date ?? newest.current.slice(0, 10)}T${time ?? newest.current.slice(11)}`;
    onPick({ civil: newest.current });
  }
  return (
    <div className="workspace simple-converter">
      <section className="input-panel" aria-labelledby="pick-title">
        <h2 id="pick-title" className="sr-only">
          Date and time
        </h2>
        <ActionButton
          type="button"
          className="pick-now"
          onPress={() => {
            setNow(new Date().toISOString());
            onPick(undefined);
          }}
        >
          Now
        </ActionButton>
        <DeferredDateTimeChoice
          civil={civil}
          locale={options.locale!}
          hourCycle={choices.hourCycle}
          onChange={change}
          onStep={(minutes) => {
            // Through the hour that repeats, rather than over it.
            if (results.length !== 1)
              return onPick({ civil: shiftClock(civil, minutes) });
            const instant = new Date(
              Date.parse(results[0].instant!) + minutes * 60_000,
            ).toISOString();
            onPick({ civil: clockAt(instant, options.sourceZone), instant });
          }}
        />
      </section>
      <section className="zone-panel" aria-labelledby="zones-title">
        <h2 id="zones-title" className="sr-only">
          Timezones
        </h2>
        <div className="zone-pair">
          <ZoneField
            id="pick-from"
            label="From"
            value={choices.pickFrom}
            device={device}
            typing={typing === "from"}
            onTyping={(next) => type("from", next)}
            onChange={(pickFrom) => onChoose({ pickFrom })}
          />
          <ZoneField
            id="pick-to"
            label="To"
            value={choices.pickTo}
            device={device}
            typing={typing === "to"}
            onTyping={(next) => type("to", next)}
            onChange={(pickTo) => onChoose({ pickTo })}
          />
          <ActionButton
            type="button"
            variant="iconAction"
            className="swap-zones"
            aria-label="Swap timezones"
            onPress={() => {
              // The same moment, now read from the other side. A repeated or
              // skipped time names no one moment, so its clock stays instead.
              if (picked !== undefined && results.length === 1)
                onPick({
                  civil: clockAt(results[0].instant!, options.targetZone),
                  instant: results[0].instant!,
                });
              onChoose({ pickFrom: choices.pickTo, pickTo: choices.pickFrom });
            }}
          >
            <ControlIcon name="swap" size={20} />
          </ActionButton>
        </div>
      </section>
      <section className="result-panel" aria-labelledby="picked-title">
        <div className="skies">
          <div className="result picked-source">
            <Sky
              minute={minuteOf(civil)}
              place={0}
              span={2}
              ground={here && <span>{here.zone}</span>}
            >
              <div className="result-output">
                <p className="sky-city">{zoneName(shownFrom)}</p>
                <HeroTime time={clock.time} />
                <p className="result-date">{clock.date}</p>
                {!repeats && results[0]?.interpretation && (
                  <p className="range-label">{occurrence(results[0])}</p>
                )}
              </div>
            </Sky>
          </div>
          <h2 id="picked-title" className="sr-only">
            {to ? `In ${zoneName(to)}` : "Converted time"}
          </h2>
          {results.map((result, index) => {
            const shown = formatResult(result, options);
            const there = clockAt(result.instant!, options.targetZone);
            return (
              <div className="result picked-result" key={index}>
                <Sky
                  minute={minuteOf(there)}
                  place={index * 2 + 2}
                  span={2}
                  ground={
                    <ActionButton
                      type="button"
                      variant="primary"
                      className="sky-copy"
                      data-copy-state={
                        copyState?.id === result.id ? copyState.state : "idle"
                      }
                      aria-label={`Copy ${shown.time} · ${shown.date} · ${shown.zone}`}
                      onPress={() => onCopy(result, options)}
                    >
                      <CopyFeedback id={result.id} state={copyState} />
                    </ActionButton>
                  }
                >
                  <div className="result-output">
                    <p className="sky-city">{zoneName(to!)}</p>
                    <HeroTime time={shown.time} />
                    <div className="result-when">
                      <p className="result-date">{shown.date}</p>
                      <DayShift days={shown.dateShift} />
                    </div>
                    {repeats && (
                      <p className="range-label">{occurrence(result)}</p>
                    )}
                  </div>
                </Sky>
              </div>
            );
          })}
        </div>
        {results.map((result) => (
          <p className="result-zone" key={result.id}>
            {repeats && `${occurrence(result)}: `}
            {formatResult(result, options).zone} ·{" "}
            {zoneDifference(from!, to!, result.instant!)}
          </p>
        ))}
        {!from || !to ? (
          <p className="message warning" role="status">
            Choose a timezone or city from the list under {from ? "To" : "From"}
            .
          </p>
        ) : (
          !results.length && (
            <p className="message warning" role="status">
              {clock.time} doesn’t exist in {zoneName(from)} on this date
              because the clocks move forward. Choose another time.
            </p>
          )
        )}
        {repeats && (
          <p className="message warning" role="status">
            This time happens twice in {zoneName(from!)}, because the clocks
            move back. Copy the one you mean.
          </p>
        )}
      </section>
      <section className="settings-panel" aria-label="Settings">
        <SegmentedChoice
          id="pick-time-format"
          label="Time format"
          value={choices.hourCycle}
          onChange={(hourCycle) => onChoose({ hourCycle })}
          options={TIME_FORMATS}
        />
      </section>
    </div>
  );
}

export const TIME_FORMATS: { id: Choices["hourCycle"]; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "12", label: "12-hour" },
  { id: "24", label: "24-hour" },
];

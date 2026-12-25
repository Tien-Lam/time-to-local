import { useEffect, useRef, useState } from "react";
import {
  clockAt,
  describeClock,
  momentAt,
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
import { DeferredDateTimeChoice } from "./DeferredDateChoice";
import { DaySlider } from "./DaySlider";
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
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  device: string;
  onChange: (value: string) => void;
}) {
  const known = resolveZone(value, device) !== undefined;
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
  const from = resolveZone(choices.pickFrom, device);
  const to = resolveZone(choices.pickTo, device);
  // The fields keep showing a date while a timezone's name is being typed.
  const lastFrom = useRef(from ?? device);
  if (from) lastFrom.current = from;
  const civil = picked?.civil ?? clockAt(now, lastFrom.current);
  const options: ConversionOptions = {
    sourceZone: lastFrom.current,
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
  const pickMoment = (instant: string, slot?: number) =>
    onPick({
      civil: clockAt(instant, options.sourceZone),
      instant,
      ...(slot === undefined ? {} : { slot }),
    });
  const sweep = (label: string, at: string, pick: (clock: string) => void) => (
    <DaySlider
      label={label}
      minutes={minuteOf(at)}
      text={describeClock(at, options).time}
      onChange={(minutes) =>
        pick(shiftClock(`${at.slice(0, 10)}T00:00:00`, minutes))
      }
    />
  );
  return (
    <div className="workspace simple-converter">
      <section className="result-panel" aria-labelledby="picked-title">
        <div className="skies">
          <div className="result picked-source">
            <Sky
              minute={minuteOf(civil)}
              place={0}
              span={2}
              ground={<span>Drag the sun or moon to change the time.</span>}
              sweep={sweep("Time of day", civil, (source) =>
                onPick({ civil: source }),
              )}
            >
              <div className="result-output">
                <p className="sky-city">{zoneName(lastFrom.current)}</p>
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
            // The sky being dragged stays when the other one goes.
            const slot = repeats ? index : (picked?.slot ?? 0);
            const shown = formatResult(result, options);
            const there = clockAt(result.instant!, options.targetZone);
            return (
              <div className="result picked-result" key={slot}>
                <Sky
                  minute={minuteOf(there)}
                  place={index * 2 + 2}
                  span={2}
                  sweep={sweep(
                    `Time in ${zoneName(to!)}${repeats ? `, ${occurrence(result).toLowerCase()}` : ""}`,
                    there,
                    (target) =>
                      pickMoment(momentAt(target, to!, result.instant!), slot),
                  )}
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
                <p className="result-zone">
                  {shown.zone} · {zoneDifference(from!, to!, result.instant!)}
                </p>
              </div>
            );
          })}
        </div>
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
      <section className="input-panel" aria-labelledby="pick-title">
        <div className="panel-heading input-heading">
          <h2 id="pick-title">Date and time</h2>
          <div>
            {[-15, 15].map((minutes) => (
              <ActionButton
                key={minutes}
                type="button"
                variant="iconAction"
                className={minutes < 0 ? "step-back" : "step-on"}
                aria-label={`15 minutes ${minutes < 0 ? "earlier" : "later"}`}
                onPress={() => {
                  // Through the hour that repeats, rather than over it.
                  if (results.length === 1)
                    pickMoment(
                      new Date(
                        Date.parse(results[0].instant!) + minutes * 60_000,
                      ).toISOString(),
                    );
                  else onPick({ civil: shiftClock(civil, minutes) });
                }}
              >
                <ControlIcon name="chevron" size={20} />
              </ActionButton>
            ))}
            <ActionButton
              type="button"
              onPress={() => {
                setNow(new Date().toISOString());
                onPick(undefined);
              }}
            >
              Now
            </ActionButton>
          </div>
        </div>
        <DeferredDateTimeChoice
          civil={civil}
          locale={options.locale!}
          hourCycle={choices.hourCycle}
          sliderless
          onChange={(part) =>
            onPick({
              civil:
                "date" in part
                  ? part.date + civil.slice(10)
                  : `${civil.slice(0, 10)}T${part.time}`,
            })
          }
        />
      </section>
      <section className="settings-panel" aria-label="Settings">
        <div className="zone-pair">
          <ZoneField
            id="pick-from"
            label="From"
            value={choices.pickFrom}
            device={device}
            onChange={(pickFrom) => onChoose({ pickFrom })}
          />
          <ZoneField
            id="pick-to"
            label="To"
            value={choices.pickTo}
            device={device}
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

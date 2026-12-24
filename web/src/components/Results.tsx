import { Fragment, useRef, type ReactNode } from "react";
import { ActionButton } from "./ui/ActionButton";
import { ControlIcon } from "./ui/ControlIcon";
import { DetectedTime, describeReading } from "./DetectedTime";
import { formatResult, rangeLabel } from "../engine/time";
import {
  assumesZone,
  detailsSummary,
  endsBeforeStart,
  rangePair,
  referenceSummary,
  sourceDescription,
  sourceDetails,
  targetRepeats,
} from "../engine/presentation";
import type { ResultGroup } from "../engine/presentation";
import type { Edit, Edits } from "../engine/edits";
import { sourceCivil } from "../engine/edits";
import type { ConversionOptions, TimeResult } from "../engine/types";

type CopyState = { id: string; state: "success" | "failure" } | undefined;

function CopyFeedback({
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

/** Where the message's time applies: its zone, places and UTC offset. */
function Source({
  result,
  shared,
}: {
  result: TimeResult;
  /** Said once, below both ends of a range. */
  shared?: boolean;
}) {
  // Beside an endpoint already labelled From or To, a second From misleads.
  const label = !shared && rangeLabel(result) ? "sr-only" : undefined;
  return (
    <div className="result-context">
      <p>
        <span className={label}>From </span>
        <span className="source-label">{result.sourceLabel}</span>
        {sourceDetails(result).map((detail) => (
          <Fragment key={detail}>
            {" · "}
            <span
              className={detail.startsWith("UTC") ? "source-offset" : undefined}
            >
              {detail}
            </span>
          </Fragment>
        ))}
        {assumesZone(result) && (
          <>
            {" · "}
            <span className="source-assumed">assumed, no timezone given</span>
          </>
        )}
      </p>
    </div>
  );
}

/** Everything that explains a result, once per result and folded away. */
function Details({
  group,
  openDetails,
  options,
  onInterpret,
  children,
}: {
  group: ResultGroup;
  openDetails: Set<string>;
  options: ConversionOptions;
  onInterpret: (field: "date-order" | "reference-date") => void;
  children?: ReactNode;
}) {
  const locale = options.locale || "en-AU";
  const { entries } = group;
  const unique = (values: (string | undefined)[]) => [
    ...new Set(values.filter((value) => value !== undefined)),
  ];
  const references = unique(
    entries.map((entry) => referenceSummary(entry, locale)),
  );
  // The reference line already gives this date and its timezone.
  const assumptions = unique(
    entries.flatMap((entry) => entry.assumptions),
  ).filter(
    (value) => !/^(?:Reference date used|Date context timezone): /.test(value),
  );
  const zones = unique(
    entries.map((entry) =>
      entry.instant ? formatResult(entry, options).zone : undefined,
    ),
  );
  const occurrences = Math.max(...entries.map((entry) => entry.occurrences));
  return (
    <details
      className="provenance"
      open={openDetails.has(group.id)}
      onToggle={(event) => {
        if (event.currentTarget.open) openDetails.add(group.id);
        else openDetails.delete(group.id);
      }}
    >
      <summary>{detailsSummary(entries, locale)}</summary>
      <div className="result-source">
        {unique(entries.map((entry) => entry.original)).map((original) => (
          <p key={original}>Original: “{original}”</p>
        ))}
      </div>
      {zones.length > 0 && (
        <p className="result-zone">Shown in {zones.join(" and ")}</p>
      )}
      {references.length > 0 && (
        <div className="reference-summary">
          {references.map((reference) => (
            <p key={reference}>{reference}</p>
          ))}
          <ActionButton
            type="button"
            className="text-button"
            onPress={() => onInterpret("reference-date")}
          >
            Change reference date
          </ActionButton>
        </div>
      )}
      {assumptions.map((value) => (
        <p className="assumption" key={value}>
          {value}
        </p>
      ))}
      {occurrences > 1 && (
        <p className="assumption">Mentioned {occurrences} times</p>
      )}
      {children}
    </details>
  );
}

export function ResultCard({
  group,
  only,
  openDetails,
  options,
  copyState,
  onCopy,
  onCopyRange,
  onInterpret,
  edits,
  editing,
  onEditingChange,
  onEdit,
}: {
  group: ResultGroup;
  /** The panel shows no other result, so this one can be larger. */
  only: boolean;
  /** Ids of the results whose details are unfolded. */
  openDetails: Set<string>;
  options: ConversionOptions;
  copyState: CopyState;
  onCopy: (result: TimeResult) => void;
  onCopyRange: (pair: [TimeResult, TimeResult], id: string) => void;
  onInterpret: (field: "date-order" | "reference-date") => void;
  edits: Edits;
  editing: string | undefined;
  onEditingChange: (group: string | undefined) => void;
  onEdit: (group: string, edit: Edit | undefined) => void;
}) {
  const pair = rangePair(group);
  // A turning wheel commits as Copy is pressed. If that reveals a second
  // interpretation, the user has not chosen one yet.
  const pressedAmbiguous = useRef(false);
  const reversed = endsBeforeStart(group);
  const rangeId = `copy-${group.id}`;
  const mentions = [...new Set(group.entries.map((entry) => entry.group))].map(
    (id) => group.entries.filter((entry) => entry.group === id),
  );
  const alternatives = Math.max(...mentions.map((mention) => mention.length));
  // Both ends of a range usually share one source, which needs saying once.
  const sharedSource =
    pair && sourceDescription(pair[0]) === sourceDescription(pair[1]);
  const copyButton = (result: TimeResult) => {
    const d = formatResult(result, options);
    const range = rangeLabel(result);
    return (
      <ActionButton
        type="button"
        // One filled button marks the one thing to do.
        variant="primary"
        className={
          only && !group.range && !group.ambiguous ? undefined : "quiet-copy"
        }
        data-copy-state={copyState?.id === result.id ? copyState.state : "idle"}
        aria-label={`Copy ${range ? range + ": " : ""}${d.time ? d.time + " · " : ""}${d.date} · ${d.zone} · ${sourceDescription(result)}`}
        onPressStart={() => {
          pressedAmbiguous.current = group.ambiguous;
        }}
        onPress={() => {
          if (group.ambiguous && !pressedAmbiguous.current) return;
          onCopy(result);
        }}
      >
        <CopyFeedback
          id={result.id}
          state={copyState}
          label={
            pair
              ? `Copy ${range.toLowerCase()}`
              : group.ambiguous
                ? "Copy this"
                : "Copy"
          }
        />
      </ActionButton>
    );
  };
  return (
    <>
      {group.ambiguous && (
        <div className="interpretation-warning warning">
          <strong className="ambiguity">
            {alternatives} possible interpretations
          </strong>
          <p>
            Confirm{" "}
            {group.entries.some((entry) =>
              /(?:Read as|Starting) [ap]m/.test(entry.interpretation ?? ""),
            )
              ? "whether the sender means am or pm"
              : "the sender’s timezone"}
            {group.entries.some((entry) =>
              entry.interpretation?.includes("clocks move back"),
            )
              ? " and which occurrence they mean"
              : ""}{" "}
            before copying.
          </p>
        </div>
      )}
      {pair && (
        <div className="range-heading">
          <strong>Time range</strong>
          <ActionButton
            type="button"
            variant="primary"
            className="range-copy"
            data-copy-state={
              copyState?.id === rangeId ? copyState.state : "idle"
            }
            aria-label={`Copy range ${pair
              .map((entry) => {
                const d = formatResult(entry, options);
                return `${d.time} · ${d.date} · ${d.zone}`;
              })
              .join(" to ")}`}
            onPress={() => onCopyRange(pair, rangeId)}
          >
            <CopyFeedback id={rangeId} state={copyState} label="Copy range" />
          </ActionButton>
        </div>
      )}
      {reversed && (
        <p className="message warning" role="status">
          This range ends before it starts. Check both dates and times.
        </p>
      )}
      <div
        // The two ends keep their columns when an edit makes one ambiguous.
        className={mentions.length === 2 ? "range-endpoints" : undefined}
        data-single={(only && !group.range && !group.ambiguous) || undefined}
      >
        {mentions.map((mention) => {
          const [first] = mention;
          const settled = mention.length === 1;
          const numeric = mention.find((entry) => entry.numericDate);
          return (
            <div className="mention" key={first.group}>
              {mention.map((result, position) => {
                const missing = !result.instant && !result.dateOnly;
                const d = missing ? undefined : formatResult(result, options);
                const range = rangeLabel(result);
                return (
                  <div className="result" key={position}>
                    {d ? (
                      <div
                        className="result-top"
                        data-precision={/\d:\d{2}:\d{2}/.test(d.time)}
                      >
                        <div className="result-output">
                          {range && <p className="range-label">{range}</p>}
                          {d.time && (
                            <div className="hero-time">
                              {d.time
                                .split(/(\s+[ap]m)$/i)
                                .filter(Boolean)
                                .map((part, index) => (
                                  <span
                                    className={
                                      index === 0
                                        ? "time-number"
                                        : "clock-suffix"
                                    }
                                    key={index}
                                  >
                                    {part}
                                  </span>
                                ))}
                            </div>
                          )}
                          <div className="result-when">
                            <p
                              className={`result-date${result.dateOnly ? " hero-date" : ""}`}
                            >
                              {d.date}
                            </p>
                            {d.dateShift !== 0 && (
                              <span className="day-shift">
                                {d.dateShift > 0 ? "+" : ""}
                                {d.dateShift} day
                                {Math.abs(d.dateShift) !== 1 ? "s" : ""}
                              </span>
                            )}
                            {/* The offset is the only thing that tells these
                                clock times apart. */}
                            {(targetRepeats(result, options.targetZone) ||
                              (pair &&
                                formatResult(pair[0], options).zone !==
                                  formatResult(pair[1], options).zone)) && (
                              <span className="target-offset">{d.zone}</span>
                            )}
                          </div>
                        </div>
                        {!pair && copyButton(result)}
                      </div>
                    ) : (
                      <p className="message warning" role="status">
                        {describeReading(sourceCivil(result), options).time}{" "}
                        doesn’t exist in {result.sourceLabel} on this date
                        because the clocks move forward. Choose another time.
                      </p>
                    )}
                    {/* One reading keeps its source beside it, below. */}
                    {!settled && <Source result={result} />}
                    {result.dateOnly && (
                      <p className="assumption">
                        A date without a time cannot be shifted between
                        timezones.
                      </p>
                    )}
                  </div>
                );
              })}
              {/* Editing can add or settle alternatives above. A fixed key and
                  place keep the open wheels mounted while that happens. */}
              <DetectedTime
                key="detected"
                entries={mention}
                options={options}
                open={editing === first.group}
                zone={edits[first.group]?.zone}
                resettable={!!first.edited && !!edits[first.group]}
                onOpenChange={(open) =>
                  onEditingChange(open ? first.group : undefined)
                }
                onEdit={(edit) => onEdit(first.group, edit)}
              >
                {settled && !sharedSource && <Source result={first} />}
              </DetectedTime>
              {numeric?.numericDate && (
                <div className="numeric-interpretation">
                  <p>
                    Read as{" "}
                    {numeric.numericDate.order === "mdy"
                      ? "month/day"
                      : "day/month"}
                  </p>
                  <ActionButton
                    type="button"
                    className="text-button"
                    onPress={() => onInterpret("date-order")}
                  >
                    Change date order
                  </ActionButton>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {sharedSource && <Source result={pair[0]} shared />}
      <Details
        group={group}
        openDetails={openDetails}
        options={options}
        onInterpret={onInterpret}
      >
        {pair && (
          <div className="endpoint-copies">
            {pair.map((entry) => (
              <Fragment key={entry.endpoint}>{copyButton(entry)}</Fragment>
            ))}
          </div>
        )}
      </Details>
    </>
  );
}

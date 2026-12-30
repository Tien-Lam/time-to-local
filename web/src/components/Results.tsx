import { Fragment } from "react";
import { ActionButton } from "./ui/ActionButton";
import {
  CopyFeedback,
  DayShift,
  HeroTime,
  type CopyState,
} from "./ConvertedTime";
import { DetectedTime, describeReading } from "./DetectedTime";
import { Sky } from "./Sky";
import { minuteOf } from "./skyline";
import { clockAt } from "../engine/pick";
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
import { withoutStrayClose } from "../engine/quote";
import type { ResultGroup } from "../engine/presentation";
import type { Edit, Edits } from "../engine/edits";
import { sourceCivil } from "../engine/edits";
import type { ConversionOptions, TimeResult } from "../engine/types";
import { zoneName } from "../engine/zones";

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

/** The time as it was read, where it was read: "4:00 pm Tokyo". */
function ReadAs({
  result,
  options,
}: {
  result: TimeResult;
  options: ConversionOptions;
}) {
  // A date has no clock to move, and "in 2 hours" is the same everywhere.
  if (!result.instant || result.exact) return null;
  const place =
    result.place?.zone === result.sourceZone
      ? result.place.name
      : result.sourceLabel.split(" · ")[0];
  return (
    <div className="sky-source">
      <p>
        <span className="sr-only">From </span>
        {describeReading(sourceCivil(result), options).time}{" "}
        <span className="sky-place">{place}</span>
      </p>
      {assumesZone(result) && (
        <span className="zone-missing">No timezone given</span>
      )}
    </div>
  );
}

/** Everything that explains a result, once per result and folded away. */
function Details({
  group,
  openDetails,
  options,
  onInterpret,
}: {
  group: ResultGroup;
  openDetails: Set<string>;
  options: ConversionOptions;
  onInterpret: (field: "date-order" | "reference-date") => void;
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
    </details>
  );
}

/** Which of several readings a sky belongs to: "If CST is China". */
function readingLabel(result: TimeResult): string {
  const [word, meaning] = result.sourceLabel.split(" · ");
  const interpretation = (result.interpretation ?? meaning ?? "")
    .replace(/ Standard\b/, "")
    .replace(" (clocks move back)", "");
  return meaning && result.interpretation === meaning
    ? `If ${word} is ${interpretation}`
    : interpretation || result.sourceLabel;
}

export function ResultCard({
  group,
  place,
  asked,
  only,
  few,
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
  /** How many skies come before this result's own. */
  place: number;
  /** A question beside the message already offers the interpretations. */
  asked: boolean;
  /** The panel shows no other result, so this one can be larger. */
  only: boolean;
  /** Two skies at most share the row, so each has room for more land. */
  few: boolean;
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
        variant="primary"
        className="sky-copy"
        data-copy-state={copyState?.id === result.id ? copyState.state : "idle"}
        aria-label={`Copy ${range ? range + ": " : ""}${d.time ? d.time + " · " : ""}${d.date} · ${d.zone} · ${sourceDescription(result)}`}
        onPress={() => onCopy(result)}
      >
        <CopyFeedback id={result.id} state={copyState} />
      </ActionButton>
    );
  };
  return (
    <>
      <div
        className="mentions"
        data-single={(only && !group.range && !group.ambiguous) || undefined}
      >
        {mentions.map((mention, mentionIndex) => {
          const before = mentions
            .slice(0, mentionIndex)
            .reduce((sum, { length }) => sum + length, place);
          const [first] = mention;
          const settled = mention.length === 1;
          const numeric = mention.find((entry) => entry.numericDate);
          return (
            <div
              className="mention"
              key={first.group}
              data-skies={Math.min(4, mention.length)}
            >
              <div className="readings">
                {mention.map((result, position) => {
                  const missing = !result.instant && !result.dateOnly;
                  const d = missing ? undefined : formatResult(result, options);
                  const range = rangeLabel(result);
                  return (
                    <div className="result" key={position}>
                      {d ? (
                        <Sky
                          minute={
                            result.instant
                              ? minuteOf(
                                  clockAt(result.instant, options.targetZone),
                                )
                              : 12 * 60
                          }
                          place={
                            only && group.entries.length === 1
                              ? undefined
                              : (before + position) * (few ? 2 : 1)
                          }
                          span={few ? 2 : 1}
                          ground={
                            <>
                              {copyButton(result)}
                              <span className="sky-quote">
                                “{withoutStrayClose(result.original)}”
                              </span>
                            </>
                          }
                        >
                          <div
                            className="result-output"
                            data-precision={/\d:\d{2}:\d{2}/.test(d.time)}
                          >
                            <ReadAs result={result} options={options} />
                            {d.time && <HeroTime time={d.time} />}
                            {result.instant && (
                              <p className="sky-city">
                                <span className="sr-only">in </span>
                                {zoneName(options.targetZone)}
                              </p>
                            )}
                            <div className="result-when">
                              <p
                                className={`result-date${result.dateOnly ? " hero-date" : ""}`}
                              >
                                {d.date}
                              </p>
                              <DayShift days={d.dateShift} />
                              {/* The offset is the only thing that tells these
                                clock times apart. */}
                              {(targetRepeats(result, options.targetZone) ||
                                (pair &&
                                  formatResult(pair[0], options).zone !==
                                    formatResult(pair[1], options).zone)) && (
                                <span className="target-offset">{d.zone}</span>
                              )}
                            </div>
                            {range && <p className="range-label">{range}</p>}
                            {!settled && (
                              <p className="reading-label">
                                {readingLabel(result)}
                              </p>
                            )}
                          </div>
                        </Sky>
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
              </div>
              {/* Editing can add or settle alternatives above. A fixed key and
                  place keep the open fields mounted while that happens. */}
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
      {group.ambiguous && !asked && (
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
      {sharedSource && <Source result={pair[0]} shared />}
      <Details
        group={group}
        openDetails={openDetails}
        options={options}
        onInterpret={onInterpret}
      />
    </>
  );
}

import type { ConversionOptions, TimeResult } from "../engine/types";
import { assumedDate, humanDate } from "../engine/presentation";
import { ActionButton } from "./ui/ActionButton";
import type { Passage } from "../engine/rewrite";
import { clockAt } from "../engine/pick";
import { minuteOf, skyAt } from "./skyline";
import "./Rewritten.css";

/** The message, with each converted time in the colour of its sky. */
export function Rewritten({
  passages,
  zone,
}: {
  passages: readonly Passage[];
  zone: string;
}) {
  const length = passages.reduce((sum, { text }) => sum + text.length, 0);
  const long = length > 600;
  const undated = passages.find(
    (passage) => passage.kind === "open" && passage.dayUnclear,
  );
  return (
    <>
      <div
        className="rewritten"
        data-length={long ? "long" : length > 220 ? "medium" : "short"}
        // A long message scrolls by itself, so the skies stay in reach.
        {...(long
          ? { tabIndex: 0, role: "group", "aria-label": "Converted message" }
          : {})}
      >
        {passages.map((passage, index) => {
          if (passage.kind === "text") return passage.text;
          if (passage.kind === "open")
            return (
              <span className="passage-open" key={index}>
                {passage.text}
              </span>
            );
          const { mark, ink } = skyAt(minuteOf(clockAt(passage.instant, zone)));
          return (
            <mark
              key={index}
              style={{ background: mark, color: ink }}
              title={`Sent as “${passage.original}”`}
            >
              {passage.text}
            </mark>
          );
        })}
      </div>
      {passages.some(({ kind }) => kind === "open") && (
        <p className="rewritten-note">
          Underlined times are as sent.
          {undated &&
            ` “${undated.text}” may be on another day. To convert it, set its date below.`}
        </p>
      )}
    </>
  );
}

const ORDERS = { mdy: "month/day", dmy: "day/month" } as const;

/** How the converted dates were read, where the message leaves that open. */
export function ReadingNotes({
  results,
  locale,
  dateOrder,
  onDateOrder,
  onDate,
}: {
  results: readonly TimeResult[];
  locale: string;
  /** In use now. The message itself can settle on the other one. */
  dateOrder: NonNullable<ConversionOptions["dateOrder"]>;
  onDateOrder: (order: "mdy" | "dmy") => void;
  onDate: () => void;
}) {
  const order = results.find(({ numericDate }) => numericDate)?.numericDate
    ?.order;
  const other = order === "mdy" ? "dmy" : "mdy";
  const days = [
    ...new Set(results.map(assumedDate).filter((day) => day !== undefined)),
  ];
  return (
    <>
      {order && (
        <p className="reading-note">
          Read as {ORDERS[order]}
          {order === dateOrder && (
            <ActionButton
              type="button"
              className="text-button"
              onPress={() => onDateOrder(other)}
            >
              Use {ORDERS[other]}
            </ActionButton>
          )}
        </p>
      )}
      {days.length > 0 && (
        <p className="reading-note">
          Assuming {days.map((day) => humanDate(day, locale)).join(" and ")}
          <ActionButton type="button" className="text-button" onPress={onDate}>
            Change date
          </ActionButton>
        </p>
      )}
    </>
  );
}

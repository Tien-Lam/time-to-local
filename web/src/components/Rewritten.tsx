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

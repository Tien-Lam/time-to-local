import type { CSSProperties, ReactNode } from "react";
import { bodyAt, hills, LAND, skyAt } from "./skyline";
import "./Sky.css";

const STARS = [
  [12, 20],
  [30, 62],
  [52, 14],
  [60, 78],
  [92, 22],
  [20, 88],
  [44, 40],
  [94, 82],
  [70, 8],
  [6, 54],
];

/** Decoration only. Its units are fixed, so skies side by side share hills. */
function Land({
  minute,
  place,
  span,
}: {
  minute: number;
  place?: number;
  span: number;
}) {
  const { far, mid, near } = skyAt(minute);
  const from = place === undefined ? 0 : place * 256;
  const to = from + (place === undefined ? 1280 : span * 256);
  return (
    <svg
      className="sky-land"
      viewBox={`${from} ${LAND.top} ${to - from} ${LAND.bottom - LAND.top}`}
      preserveAspectRatio={place === undefined ? "xMidYMax slice" : "none"}
      aria-hidden="true"
    >
      <path d={hills("far", from, to)} fill={far} />
      <path d={hills("mid", from, to)} fill={mid} />
      <path d={hills("near", from, to)} fill={near} />
    </svg>
  );
}

/**
 * The sky at a time of day, with text on it and controls on the ground below.
 * The sun and moon keep clear of the text, so it reads at every hour.
 */
export function Sky({
  minute,
  place,
  span = 1,
  children,
  ground,
  sweep,
}: {
  minute: number;
  /** Which stretch of the landscape to show. Undefined shows it all. */
  place?: number;
  /** How many stretches of it, so that wide skies keep the hills' shape. */
  span?: number;
  children: ReactNode;
  ground?: ReactNode;
  /** A slider over the sun or moon, which then follows it across the day. */
  sweep?: ReactNode;
}) {
  const colours = skyAt(minute);
  const { sun, across, up } = bodyAt(minute);
  return (
    <div
      className="sky"
      data-body={sun ? "sun" : "moon"}
      data-sweep={!!sweep || undefined}
      data-wide={place === undefined || undefined}
      style={
        {
          "--sky-ink": colours.ink,
          "--sky-label": colours.label,
          "--sky-top": colours.top,
          "--sky-middle": colours.middle,
          "--sky-horizon": colours.horizon,
          "--sky-near": colours.near,
          "--sky-across": across.toFixed(4),
          "--sky-up": up.toFixed(4),
          "--sky-day": (minute / 1439).toFixed(4),
        } as CSSProperties
      }
    >
      <div className="sky-air">
        <div className="sky-heaven">
          <div aria-hidden="true">
            {!sun &&
              STARS.map(([left, top]) => (
                <i key={left} style={{ left: `${left}%`, top: `${top}%` }} />
              ))}
            <span className="sky-body" />
          </div>
          {sweep}
        </div>
        <div className="sky-text">{children}</div>
      </div>
      <div className="sky-gap">
        <Land minute={minute} place={place} span={span} />
      </div>
      {ground && <div className="sky-ground">{ground}</div>}
    </div>
  );
}

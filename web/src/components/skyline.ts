/** The colour of the sky and land at a minute of the day. Pure numbers, so the
 * contrast of the text on them can be checked for every minute. */

type Rgb = readonly [number, number, number];

export interface SkyColours {
  /** Text on the sky, and on a highlight of this colour. */
  ink: string;
  /** Text on a label filled with the ink. */
  label: string;
  /** The sky behind text, from top to bottom. Ink reads on all of it. */
  top: string;
  middle: string;
  /** Below the text. */
  horizon: string;
  far: string;
  mid: string;
  /** The ground, which carries white text. */
  near: string;
  /** A flat colour of this sky, for the time inside a sentence. */
  mark: string;
}

const NIGHT = "#0B1238 #2A3A78 #1D2B60 #131E48 #0A1230";
const KEYS: [hour: number, colours: string][] = [
  [0, NIGHT],
  [4.5, "#111A4A #3E4688 #26306A #18224F #0C1436"],
  [6, "#4F6DB5 #FFC2A0 #9C86A8 #5C6787 #273A52"],
  [8, "#62B2EE #E2F3FA #93C3CB #5B9C86 #1F5A48"],
  [12, "#38A0EC #C4E8FB #86C0D2 #4BA179 #1C6046"],
  [16, "#55A9E6 #F6EBCB #9DC0BC #6A9F74 #285C44"],
  [18, "#6C9FDA #FFCB85 #CBA08F #8A8474 #34504A"],
  [20, "#43469A #FF8E62 #945A83 #543C6C #251F47"],
  [21.5, "#1B2460 #6A5596 #3A336F #251F52 #120F33"],
  [24, NIGHT],
];
const DARK: Rgb = [10, 26, 58];
const LIGHT: Rgb = [255, 255, 255];
/** Between these minutes the sky is light enough for dark text. */
const DAWN = 6.5 * 60;
const DUSK = 19.2 * 60;

const rgb = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];
const hex = (colour: Rgb) =>
  `#${colour.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;
const mix = (from: Rgb, to: Rgb, part: number) =>
  from.map(
    (value, index) => value + (to[index] - value) * part,
  ) as never as Rgb;

function luminance(colour: Rgb): number {
  const [red, green, blue] = colour.map((part) => {
    const value = Math.round(part) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: Rgb, other: Rgb): number {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

/** Moves a colour away from its text only as far as reading needs. */
function legible(colour: Rgb, ink: Rgb): Rgb {
  const away = ink === LIGHT ? DARK : LIGHT;
  let part = 0;
  while (part < 1 && contrast(mix(colour, away, part), ink) < 5) part += 0.02;
  return mix(colour, away, part);
}

const known = new Map<number, SkyColours>();

export function skyAt(minute: number): SkyColours {
  const at = ((Math.floor(minute) % 1440) + 1440) % 1440;
  const done = known.get(at);
  if (done) return done;
  const next = KEYS.findIndex(([hour]) => hour * 60 > at);
  const [from, to] = [KEYS[next - 1], KEYS[next]];
  const part = (at / 60 - from[0]) / (to[0] - from[0]);
  const ends = [from, to].map(([, colours]) => colours.split(" ").map(rgb));
  const [top, horizon, far, mid, near] = ends[0].map((colour, index) =>
    mix(colour, ends[1][index], part),
  );
  const ink = at < DAWN || at >= DUSK ? LIGHT : DARK;
  const colours = {
    ink: hex(ink),
    label: hex(ink === LIGHT ? DARK : LIGHT),
    top: hex(legible(top, ink)),
    middle: hex(legible(mix(top, horizon, 0.45), ink)),
    horizon: hex(horizon),
    far: hex(far),
    mid: hex(mid),
    near: hex(legible(near, LIGHT)),
    // Early and late in the day, the glow at the horizon tells the hour best.
    mark: hex(
      legible(
        mix(
          top,
          horizon,
          ink === LIGHT
            ? 0.1
            : 0.4 + 0.6 * Math.min(1, Math.abs(at - 720) / 360),
        ),
        ink,
      ),
    ),
  };
  known.set(at, colours);
  return colours;
}

/** The sun is up between these, and the moon otherwise. */
const SUNRISE = 5.3 * 60;
const SUNSET = 20.6 * 60;

/** Where the sun or moon stands: across from 0 to 1, and up from 0 to 1. */
export function bodyAt(minute: number): {
  sun: boolean;
  across: number;
  up: number;
} {
  const sun = minute >= SUNRISE && minute <= SUNSET;
  const night = 1440 - SUNSET + SUNRISE;
  const across = sun
    ? (minute - SUNRISE) / (SUNSET - SUNRISE)
    : ((minute - SUNSET + 1440) % 1440) / night;
  return { sun, across, up: Math.sin(Math.PI * across) };
}

type Hill = (x: number) => number;
const HILLS: Record<"far" | "mid" | "near", Hill> = {
  far: (x) => 384 + 24 * Math.sin(x / 140) + 13 * Math.sin(x / 57 + 1),
  mid: (x) => 426 + 18 * Math.sin(x / 190 + 2) + 7 * Math.sin(x / 45),
  near: (x) => 466 + 10 * Math.sin(x / 230 + 4),
};
export const LAND = { top: 340, bottom: 480 };

/** One range of hills between two points, which neighbouring skies continue. */
export function hills(
  range: keyof typeof HILLS,
  from: number,
  to: number,
): string {
  const height = HILLS[range];
  const points = [];
  for (let x = from; x <= to; x += 8)
    points.push(`L${x} ${height(x).toFixed(1)}`);
  const trees = [];
  if (range === "mid")
    for (let x = from + 23; x < to - 12; x += 61) {
      const foot = height(x) + 3;
      const size = 15 + ((x * 7) % 11);
      trees.push(
        `M${x - 7} ${foot.toFixed(1)}l7 -${size}l7 ${size}z`,
        `M${x + 6} ${(foot + 1).toFixed(1)}l5 -${size - 5}l5 ${size - 5}z`,
      );
    }
  return `M${from} ${LAND.bottom}${points.join("")}L${to} ${LAND.bottom}z${trees.join("")}`;
}

/** The minute of the day that a clock such as "2026-04-09T15:30" shows. */
export function minuteOf(civil: string): number {
  return Number(civil.slice(11, 13)) * 60 + Number(civil.slice(14, 16));
}

import { expect, test } from "bun:test";
import { bodyAt, hills, minuteOf, skyAt } from "../web/src/components/skyline";

// Calculated here from the WCAG definition, not with the module's own helper.
function contrast(one: string, other: string): number {
  const [a, b] = [one, other].map((colour) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const part = Number.parseInt(colour.slice(at, at + 2), 16) / 255;
      return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  });
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const between = (one: string, other: string, part: number) =>
  `#${[1, 3, 5]
    .map((at) => {
      const [a, b] = [one, other].map((colour) =>
        Number.parseInt(colour.slice(at, at + 2), 16),
      );
      return Math.round(a + (b - a) * part)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;

test("text reads on the sky, the ground and its label at every minute", () => {
  const low: string[] = [];
  for (let minute = 0; minute < 1440; minute++) {
    const sky = skyAt(minute);
    const pairs: [string, string, string][] = [
      ["label", sky.ink, sky.label],
      ["mark", sky.ink, sky.mark],
      ["ground", "#ffffff", sky.near],
      ...[0, 0.25, 0.5, 0.75, 1].map((part): [string, string, string] => [
        `sky ${part}`,
        sky.ink,
        between(sky.top, sky.middle, part),
      ]),
    ];
    for (const [name, ink, ground] of pairs)
      if (contrast(ink, ground) < 4.5) low.push(`${minute} ${name}`);
  }
  expect(low).toEqual([]);
});

test("noon has a high sun, and midnight a high moon", () => {
  expect(bodyAt(12 * 60)).toMatchObject({ sun: true });
  expect(bodyAt(13 * 60).up).toBeGreaterThan(0.99);
  expect(bodyAt(0)).toMatchObject({ sun: false });
  expect(bodyAt(60).up).toBeGreaterThan(0.95);
  for (let minute = 0; minute < 1440; minute++) {
    const { across, up } = bodyAt(minute);
    expect(across >= 0 && across <= 1 && up >= -1e-9 && up <= 1).toBe(true);
  }
});

test("the land continues from one sky into the next", () => {
  const last = hills("far", 0, 256).match(/L256 ([\d.]+)L256/)?.[1];
  const first = hills("far", 256, 512).match(/^M256 480L256 ([\d.]+)/)?.[1];
  expect(last).toBeDefined();
  expect(last).toBe(first);
});

test("reads the minute from a clock", () => {
  expect(minuteOf("2026-04-09T15:30:00")).toBe(930);
  expect(minuteOf("2026-04-09T00:05")).toBe(5);
});

import { expect, test } from "bun:test";
import { convert } from "../web/src/engine/convert";
import { placelessLabels, sourcePlaces } from "../web/src/engine/places";
import { sourceDescription } from "../web/src/engine/presentation";
import type { ConversionOptions } from "../web/src/engine/types";

const options: ConversionOptions = {
  now: "2026-04-06T12:00:00Z",
  sourceZone: "UTC",
  targetZone: "UTC",
  locale: "en-AU",
  dateOrder: "mdy",
};
const sources = (text: string, extra: Partial<ConversionOptions> = {}) =>
  convert(text, { ...options, ...extra }).results.map(sourceDescription);

const cases: [text: string, expected: string[]][] = [
  [
    "January 9, 2026 3pm PST",
    ["PST · Los Angeles, Seattle, San Francisco · UTC-08:00"],
  ],
  ["January 9, 2026 3pm EST", ["EST · New York, Miami, Toronto · UTC-05:00"]],
  // New York is on EDT in July, so these are the places really on EST.
  ["July 9, 2026 3pm EST", ["EST · Panama City, Kingston, Cancún · UTC-05:00"]],
  ["July 9, 2026 3pm PST", ["PST · UTC-08:00"]],
  ["January 9, 2026 3pm GMT", ["GMT · London, Dublin, Accra · UTC+00:00"]],
  ["July 9, 2026 3pm GMT", ["GMT · Accra, Reykjavik, Dakar · UTC+00:00"]],
  [
    "January 9, 2026 3pm CST",
    [
      "CST · US Central Standard · Chicago, Dallas, Houston · UTC-06:00",
      "CST · China Standard · Beijing, Shanghai, Shenzhen · UTC+08:00",
    ],
  ],
  [
    "July 9, 2026 3pm CST",
    [
      "CST · US Central Standard · UTC-06:00",
      "CST · China Standard · Beijing, Shanghai, Shenzhen · UTC+08:00",
    ],
  ],
  ["January 9, 2026 3pm JST", ["JST · Tokyo, Osaka · UTC+09:00"]],
  // A place needs only its offset; an offset or UTC is already complete.
  ["January 9, 2026 3pm PT", ["Los Angeles · UTC-08:00"]],
  ["July 9, 2026 3pm in Tokyo", ["Tokyo · UTC+09:00"]],
  ["January 9, 2026 3pm UTC", ["UTC"]],
  ["January 9, 2026 3pm UTC+05:30", ["UTC+05:30"]],
  ["January 9, 2026", ["Date only"]],
];
for (const [text, expected] of cases)
  test(`source description: ${text}`, () => {
    expect(sources(text)).toEqual(expected);
  });

test("an assumed source timezone shows its offset", () => {
  expect(
    sources("January 9, 2026 3pm", { sourceZone: "America/New_York" }),
  ).toEqual(["New York · UTC-05:00"]);
});

test("every abbreviation names one to three places when it is in use", () => {
  for (const label of placelessLabels) {
    const { sourceZone } = convert(
      `January 15, 2026 3pm ${label.split(" ")[0]}`,
      options,
    ).results.find((result) => result.sourceLabel === label)!;
    const counts = ["2026-01-15T12:00:00Z", "2026-07-15T12:00:00Z"].map(
      (instant) => sourcePlaces(label, sourceZone, instant).length,
    );
    expect(Math.max(...counts)).toBeLessThanOrEqual(3);
    expect([label, Math.max(...counts) > 0]).toEqual([label, true]);
  }
});

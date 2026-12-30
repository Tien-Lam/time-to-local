import { expect, test } from "bun:test";
import { convert } from "../web/src/engine/convert";
import { assumesZone } from "../web/src/engine/presentation";
import type { ConversionOptions } from "../web/src/engine/types";

const options: ConversionOptions = {
  now: "2026-12-30T01:00:00Z",
  sourceZone: "Australia/Sydney",
  targetZone: "Australia/Sydney",
  locale: "en-AU",
  dateOrder: "dmy",
};

// What someone types on a phone: a time and a place, without capitals.
for (const [text, zone, instant] of [
  ["4pm tokyo", "Asia/Tokyo", "2026-12-30T07:00:00Z"],
  ["tokyo 4pm", "Asia/Tokyo", "2026-12-30T07:00:00Z"],
  ["Tokyo time 4pm", "Asia/Tokyo", "2026-12-30T07:00:00Z"],
  ["tokyo 16:00", "Asia/Tokyo", "2026-12-30T07:00:00Z"],
  ["4pm, tokyo", "Asia/Tokyo", "2026-12-30T07:00:00Z"],
  ["4pm japan", "Asia/Tokyo", "2026-12-30T07:00:00Z"],
  ["4pm tokyo tomorrow", "Asia/Tokyo", "2026-12-31T07:00:00Z"],
  ["tokyo tomorrow 4pm", "Asia/Tokyo", "2026-12-31T07:00:00Z"],
  ["japan tomorrow 4pm", "Asia/Tokyo", "2026-12-31T07:00:00Z"],
  ["tomorrow 4pm tokyo time", "Asia/Tokyo", "2026-12-31T07:00:00Z"],
  ["4pm tokyo on friday", "Asia/Tokyo", "2027-01-01T07:00:00Z"],
  ["tomorrow tokyo 4pm", "Asia/Tokyo", "2026-12-31T07:00:00Z"],
  ["in tokyo 4pm", "Asia/Tokyo", "2026-12-30T07:00:00Z"],
  ["tokyo 4.30pm", "Asia/Tokyo", "2026-12-30T07:30:00Z"],
  ["4pm in the uk", "Europe/London", "2026-12-30T16:00:00Z"],
  ["uk 4pm", "Europe/London", "2026-12-30T16:00:00Z"],
  ["4pm et", "America/New_York", "2026-12-29T21:00:00Z"],
  ["4pm pt tomorrow", "America/Los_Angeles", "2026-12-31T00:00:00Z"],
] as const)
  test(`reads “${text}”`, () => {
    const { results, warnings } = convert(text, options);
    expect(warnings).toEqual([]);
    expect(
      results.map(({ sourceZone, instant }) => [sourceZone, instant]),
    ).toEqual([[zone, instant]]);
    // All of it gives the time, so all of it is what gets replaced.
    expect(results[0].mentions).toMatchObject([
      { index: 0, length: text.length },
    ]);
  });

for (const text of [
  "4pm nice",
  "reading 4pm",
  "chad 4pm",
  "Turkey 4pm",
  "Israel 4:15 PM",
  "3pm, Austin",
])
  test(`does not take “${text}” for a place`, () => {
    const { results } = convert(text, options);
    expect(results.map(assumesZone)).toEqual([true]);
  });

// A timezone that the message states wins over a place at the start.
for (const [text, instant] of [
  ["Dallas Sunday 4:25pm ET", "2027-01-03T21:25:00Z"],
  ["Japan Friday 4pm London", "2027-01-01T16:00:00Z"],
  ["india tomorrow 2pm GMT", "2026-12-31T14:00:00Z"],
  ["Germany tomorrow 9pm UTC+3", "2026-12-31T18:00:00Z"],
] as const)
  test(`keeps the timezone stated in “${text}”`, () => {
    const { results } = convert(text, options);
    expect(results.map(({ instant }) => instant)).toEqual([instant]);
  });

test("words that only look like a day do not move the date", () => {
  const { results } = convert("leave at 4pm london sat next to me", options);
  expect(results[0].instant).toBe("2026-12-30T16:00:00Z");
});

test("names the place as the message does", () => {
  for (const [text, name] of [
    ["7pm boston", "Boston"],
    ["7pm Mumbai", "Mumbai"],
    ["nyc 4pm", "NYC"],
    ["4pm san francisco", "San Francisco"],
    ["japan 4pm", "Japan"],
    ["4pm rio de janeiro", "Rio de Janeiro"],
    ["4pm st. louis", "St. Louis"],
    ["4pm EST", undefined],
    ["4pm", undefined],
  ] as const)
    expect([text, convert(text, options).results[0].place?.name]).toEqual([
      text,
      name,
    ]);
});

test("both ends of a range share the place that it names once", () => {
  const { results } = convert("4pm Boston to 6pm", options);
  expect(results.map(({ place }) => place?.name)).toEqual(["Boston", "Boston"]);
});

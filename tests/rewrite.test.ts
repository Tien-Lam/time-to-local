import { expect, test } from "bun:test";
import { applyChoices, questions } from "../web/src/engine/choices";
import { convert } from "../web/src/engine/convert";
import { clockBehind, shiftClock } from "../web/src/engine/pick";
import { rewriteMessage, rewrittenText } from "../web/src/engine/rewrite";
import type { ConversionOptions } from "../web/src/engine/types";

const options: ConversionOptions = {
  now: "2026-12-24T02:00:00Z",
  sourceZone: "Australia/Sydney",
  targetZone: "Australia/Sydney",
  hourCycle: "24",
  locale: "en-AU",
  dateOrder: "mdy",
};
function rewrite(message: string, targetZone = options.targetZone) {
  const chosen = { ...options, targetZone };
  const { results } = convert(message, chosen);
  return rewrittenText(rewriteMessage(message, results, chosen), targetZone);
}

// Sydney is on UTC+11 in December.
for (const [message, expected] of [
  [
    "Raid is Saturday 8pm EST, be early.",
    "Raid is 12:00 Sunday 27 Dec (Sydney time), be early.",
  ],
  // Every mention changes, and the place beside a time goes with it.
  [
    "3pm Tokyo, again 3pm Tokyo time!",
    "17:00 Thursday 24 Dec (Sydney time), again 17:00 (Sydney time)!",
  ],
  ["Friday 9am (Tokyo) ok", "11:00 Friday 25 Dec (Sydney time) ok"],
  // A place that is not the time's own stays.
  [
    "3pm EST, New York office shut",
    "07:00 Thursday 24 Dec (Sydney time), New York office shut",
  ],
  // Words that named the timezone elsewhere cannot claim the new times.
  [
    "All times EST:\nMon 9am\nTue 10am",
    "All times EST:\n01:00 Tuesday 29 Dec (Sydney time)\n02:00 Wednesday 30 Dec (Sydney time)",
  ],
  ["Fri 9pm to Sat 1am ET", "13:00 Saturday 26 Dec to 17:00 (Sydney time)"],
  ["Jan 5 2028 9am UTC", "20:00 Wednesday 5 Jan 2028 (Sydney time)"],
  // A repeating time is more than its next date.
  [
    "Every Monday 5pm UTC on Discord",
    "Every Monday 5pm UTC, next 04:00 Tuesday 29 Dec (Sydney time) on Discord",
  ],
  // Nothing is guessed.
  ["Vote by Tuesday 3pm CST.", "Vote by Tuesday 3pm CST."],
  ["Nov 1 2026 1:30am in New York", "Nov 1 2026 1:30am in New York"],
  ["Patch day is 25 December 2026", "Patch day is 25 December 2026"],
  ["No times here", "No times here"],
] as const)
  test(`rewrites “${message}”`, () => {
    expect(rewrite(message)).toBe(expected);
  });

test("names UTC and offsets without calling them a place", () => {
  expect(rewrite("Friday 3pm in Tokyo", "UTC")).toBe(
    "06:00 Friday 25 Dec (UTC)",
  );
  expect(rewrite("Friday 3pm in Tokyo", "+05:45")).toBe(
    "11:45 Fri, 25 Dec 2026 (UTC+05:45)",
  );
});

test("the passages put together again give every other character back", () => {
  const message = " A\n\n8pm EST — “quoted”\t🌙 8pm EST ";
  const { results } = convert(message, options);
  const passages = rewriteMessage(message, results, options);
  expect(
    passages
      .map((passage) =>
        passage.kind === "converted" ? passage.original : passage.text,
      )
      .join(""),
  ).toBe(message);
  expect(passages.filter(({ kind }) => kind === "converted")).toHaveLength(2);
});

test("one answer about CST settles each CST, and only that", () => {
  const message =
    "Call 9am-11am CST Friday, vote Friday 3pm CST, end Friday 9am IST";
  const { results } = convert(message, options);
  const asked = questions(results);
  expect(asked.map(({ subject }) => subject)).toEqual(["CST", "IST"]);
  expect(asked[0].options.map(({ label }) => label)).toEqual([
    "US Central",
    "China",
  ]);
  const settled = applyChoices(results, {
    [asked[0].id]: asked[0].options[1].id,
  });
  // China is on UTC+8.
  expect(
    settled.slice(0, 3).map(({ instant, endpoint }) => [endpoint, instant]),
  ).toEqual([
    ["start", "2026-12-25T01:00:00Z"],
    ["end", "2026-12-25T03:00:00Z"],
    [undefined, "2026-12-25T07:00:00Z"],
  ]);
  expect(settled).toHaveLength(5);
  expect(
    rewrittenText(
      rewriteMessage(message, settled, options),
      options.targetZone,
    ),
  ).toBe(
    "Call 12:00 Friday 25 Dec to 14:00 (Sydney time), vote 18:00 (Sydney time), end Friday 9am IST",
  );
});

test("two times that lack am or pm are asked about one by one", () => {
  const { results } = convert(
    "Raid from 9 to 11 EST tomorrow. Raid from 8 to 10 EST tomorrow.",
    options,
  );
  const asked = questions(results);
  expect(asked).toHaveLength(2);
  expect(asked[0]).toMatchObject({ places: false });
  expect(asked[0].options.map(({ label }) => label)).toEqual([
    "Starting am",
    "Starting pm",
  ]);
});

test("a mention with only one reading keeps it, whatever CST means", () => {
  const message = "Vote Friday 3pm CST, so Friday 3pm UTC+8.";
  const { results } = convert(message, options);
  const [asked] = questions(results);
  const settled = applyChoices(results, { [asked.id]: asked.options[0].id });
  expect(settled.map(({ instant }) => instant).sort()).toEqual([
    "2026-12-25T07:00:00Z",
    "2026-12-25T21:00:00Z",
  ]);
  const text = rewrittenText(
    rewriteMessage(message, settled, options),
    options.targetZone,
  );
  expect(text).toBe(
    "Vote 08:00 Saturday 26 Dec (Sydney time), so 18:00 Friday 25 Dec (Sydney time).",
  );
});

test("an unknown answer leaves every reading in place", () => {
  const { results } = convert("Friday 3pm CST", options);
  expect(applyChoices(results, { other: "x" })).toHaveLength(2);
  const [asked] = questions(results);
  expect(applyChoices(results, { [asked.id]: "x" })).toHaveLength(2);
});

test("the target clock finds the source clock, and steps cross midnight", () => {
  expect(
    clockBehind(
      "2026-12-25T10:30:00",
      "Australia/Sydney",
      "America/Los_Angeles",
    ),
  ).toBe("2026-12-24T15:30:00");
  // Sydney's clocks skip 2:30 on this date.
  expect(
    clockBehind("2026-10-04T02:30:00", "Australia/Sydney", "UTC"),
  ).toBeUndefined();
  expect(shiftClock("2026-12-31T23:50:00", 15)).toBe("2027-01-01T00:05:00");
  expect(shiftClock("2026-03-01T00:05:00", -15)).toBe("2026-02-28T23:50:00");
});

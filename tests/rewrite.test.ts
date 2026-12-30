import { expect, test } from "bun:test";
import { applyChoices, questions } from "../web/src/engine/choices";
import { convert } from "../web/src/engine/convert";
import { shiftClock } from "../web/src/engine/pick";
import { rewriteMessage, rewrittenText } from "../web/src/engine/rewrite";
import { copyText } from "../web/src/engine/time";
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
  // A place typed in lower case, as on a phone, is read and replaced too.
  [
    "Raid at 4pm tokyo, bring food",
    "Raid at 18:00 Thursday 24 Dec (Sydney time), bring food",
  ],
  ["Raid 4pm tokyo tomorrow, ok", "Raid 18:00 Friday 25 Dec (Sydney time), ok"],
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
  // Only the time's own words change.
  [
    "Raid is 8pm EST (5pm PST), be early.",
    "Raid is 12:00 Thursday 24 Dec (Sydney time) (12:00 (Sydney time)), be early.",
  ],
  [
    "Friday 3pm ET, Boston office shut",
    "07:00 Saturday 26 Dec (Sydney time), Boston office shut",
  ],
  [
    "Friday 3pm Eastern, New York office shut",
    "07:00 Saturday 26 Dec (Sydney time), New York office shut",
  ],
  ["We start at 3pm UTC", "We start at 02:00 Friday 25 Dec (Sydney time)"],
  ["Raid _3pm UTC_ ok", "Raid _02:00 Friday 25 Dec (Sydney time)_ ok"],
  [
    "Raid is now at 3pm UTC",
    "Raid is now at 02:00 Friday 25 Dec (Sydney time)",
  ],
  [
    "https://x.co/?t=8pm #raid-8pm log-2026-12-24T15:00:00Z.txt",
    "https://x.co/?t=8pm #raid-8pm log-2026-12-24T15:00:00Z.txt",
  ],
  ["At <t:1798124400:F>!", "At 02:00 Friday 25 Dec (Sydney time)!"],
  // Under a heading for another day, each time says its own.
  [
    "Friday 25 December\n- 3pm UTC: a\n- 4pm UTC: b",
    "Friday 25 December\n- 02:00 Saturday 26 Dec (Sydney time): a\n- 03:00 Saturday 26 Dec (Sydney time): b",
  ],
  [
    "Movie night 8pm EST Friday",
    "Movie night 12:00 Saturday 26 Dec (Sydney time)",
  ],
  [
    "9am Pacific Time/12pm Eastern Time",
    "04:00 Thursday 24 Dec (Sydney time)/04:00 (Sydney time)",
  ],
  [
    "Friday 8pm EST (Saturday 1am GMT)",
    "12:00 Saturday 26 Dec (Sydney time) (12:00 (Sydney time))",
  ],
  [
    "Raid 8pm EST. Saturday is the finals.",
    "Raid 12:00 Thursday 24 Dec (Sydney time). Saturday is the finals.",
  ],
  // Both of two days or times are there.
  [
    "Saturday or Sunday 8pm EST",
    "12:00 Sunday 27 Dec / 12:00 Monday 28 Dec (Sydney time)",
  ],
  [
    "Moved from Friday 7pm EST to Saturday 8pm EST",
    "Moved from 11:00 Saturday 26 Dec to 12:00 Sunday 27 Dec (Sydney time)",
  ],
  ["3 or 4pm PT", "10:00 Thursday 24 Dec (Sydney time) or 11:00 (Sydney time)"],
  // The night a time is in, and the day that it ends.
  ["Friday night at midnight EST", "16:00 Saturday 26 Dec (Sydney time)"],
  ["24:00 UTC 31 Dec 2026", "11:00 Friday 1 Jan 2027 (Sydney time)"],
  ["First Monday of March 2pm EST", "06:00 Tuesday 2 Mar 2027 (Sydney time)"],
  // A place that names no timezone keeps its words.
  [
    "Lunch at 12pm EST in the office",
    "Lunch at 04:00 Thursday 24 Dec (Sydney time) in the office",
  ],
  ["3pm EST at Starbucks", "07:00 Thursday 24 Dec (Sydney time) at Starbucks"],
  ["Noon in Rome at Mario's", "22:00 Thursday 24 Dec (Sydney time) at Mario's"],
  ["3pm UTC in Room 204", "02:00 Friday 25 Dec (Sydney time) in Room 204"],
  [
    "3pm UTC at the London office",
    "02:00 Friday 25 Dec (Sydney time) at the London office",
  ],
  [
    "3pm UTC at the Berlin lab, bring notes",
    "02:00 Friday 25 Dec (Sydney time) at the Berlin lab, bring notes",
  ],
  [
    "3pm UTC in Paris Room 2",
    "02:00 Friday 25 Dec (Sydney time) in Paris Room 2",
  ],
  [
    "3pm UTC tomorrow at 10 Downing St",
    "02:00 Saturday 26 Dec (Sydney time) at 10 Downing St",
  ],
  // What follows a time keeps its words.
  [
    "3pm UTC morning standup",
    "02:00 Friday 25 Dec (Sydney time) morning standup",
  ],
  ["3pm UTC time to raid", "02:00 Friday 25 Dec (Sydney time) time to raid"],
  [
    "3pm UTC, night crew only",
    "02:00 Friday 25 Dec (Sydney time), night crew only",
  ],
  [
    "Raid 3pm UTC\n\nAlso, Friday is a holiday",
    "Raid 02:00 Friday 25 Dec (Sydney time)\n\nAlso, Friday is a holiday",
  ],
  ["23:59 Dec 31 AoE", "22:59 Friday 1 Jan 2027 (Sydney time)"],
  [
    "Friday 8pm EST, arrive 15 minutes before. Be online by 7:30pm.",
    "12:00 Saturday 26 Dec (Sydney time), arrive 15 minutes before. Be online by 7:30pm.",
  ],
  // Words that say more than was read keep the time as sent.
  ...[
    "Friday we raid at 8pm EST",
    "Time: 8pm EST\nDate: Friday April 10",
    "⏰ 8pm EST\n📅 Saturday",
    "Sat raid 8pm EST, Sun raid 9pm EST",
    "Raid at 8pm sharp EST",
    "3pm UTC weekday call",
    "10pm EST last night was great",
    "18.4. 20:00 CET",
    "Hi April, 8pm EST works",
    "**Friday:** 8pm EST\n**Saturday:** 9pm EST",
    "8pm EST raid tomorrow",
    "April 10 and 11 at 8pm EST",
    "Boss 2 - 9pm EST Friday",
    "open 24/7, reset 00:00 UTC",
    "2pm my time (EST)",
    "8pm EST Friday\n9pm EST Saturday",
    "Every Friday night at 8pm EST",
    "See you the 28th. Backup slot 3pm UTC",
    "1st Monday of every month 7pm ET",
    "every other Friday at 5pm PT",
    "Raid 8pm EST may change",
    "Friday: raid 8pm EST, Saturday: boss 9pm EST",
  ].map((message) => [message, message] as const),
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

test("a time that another one could also mean is still asked about", () => {
  const message = "Friday 3pm UTC+8, so Friday 3pm CST";
  const { results } = convert(message, options);
  expect(questions(results).map(({ subject }) => subject)).toEqual(["CST"]);
  expect(rewrite(message)).toBe(
    "18:00 Friday 25 Dec (Sydney time), so Friday 3pm CST",
  );
});

test("an hour that repeats in the target timezone names its offset", () => {
  expect(
    rewrite(
      "Nov 1 2027 0:00 UTC. Nov 7 2027 5:30 UTC, then 6:30 UTC",
      "America/New_York",
    ),
  ).toContain("01:30 UTC-04:00");
});

test("no converted quote opens or closes a bracket alone", () => {
  for (const message of [
    "15:00 UTC (8am PDT / 11am EDT)",
    "Pull (8pm EST) sharp",
    "Lift 7:27 a.m. PST (10:27 a.m. EST / 1527 UTC) on December 17",
  ]) {
    const { results } = convert(message, options);
    for (const passage of rewriteMessage(message, results, options))
      if (passage.kind === "converted")
        expect(passage.original).toMatch(/^[^()]*$/);
  }
});

test("an unknown answer leaves every reading in place", () => {
  const { results } = convert("Friday 3pm CST", options);
  expect(applyChoices(results, { other: "x" })).toHaveLength(2);
  const [asked] = questions(results);
  expect(applyChoices(results, { [asked.id]: "x" })).toHaveLength(2);
});

test("a stepped clock passes midnight", () => {
  expect(shiftClock("2026-12-31T23:50:00", 15)).toBe("2027-01-01T00:05:00");
  expect(shiftClock("2026-03-01T00:05:00", -15)).toBe("2026-02-28T23:50:00");
});

test("a corrected time still takes its place in the message", () => {
  const message = "April 9, 2026 3pm UTC, sharp";
  const [result] = convert(message, options).results;
  const edited = {
    ...result,
    instant: "2026-04-10T15:00:00Z",
    edited: { civil: "2026-04-10T15:00:00", from: "2026-04-09T15:00:00" },
  };
  expect(rewrittenText(rewriteMessage(message, [edited], options), "UTC")).toBe(
    "01:00 Saturday 11 Apr (UTC), sharp",
  );
});

test("a time says when only its day is unclear", () => {
  const message = "Raid is Jan 8, 2027 8pm EST. Backup slot 3pm EST.";
  const { results } = convert(message, options);
  expect(
    rewriteMessage(message, results, options).filter(
      ({ kind }) => kind === "open",
    ),
  ).toEqual([{ kind: "open", text: "3pm EST", dayUnclear: true }]);
  const open = convert("Vote by Tuesday 3pm CST.", options).results;
  expect(
    rewriteMessage("Vote by Tuesday 3pm CST.", open, options),
  ).toContainEqual({ kind: "open", text: "Tuesday 3pm CST" });
});

test("copied details name each timezone once", () => {
  const copied = (message: string) =>
    copyText(convert(message, options).results[0], options).split("\n")[1];
  expect(copied("Jan 5 2027 9am UTC")).toBe("Jan 5 2027 9am UTC");
  expect(copied("Jan 5 2027 9am in Tokyo")).toBe("Jan 5 2027 9am in Tokyo");
  expect(copied("Jan 5 2027 9am ET")).toBe("Jan 5 2027 9am ET — New York");
});

test("a long message of unreadable days converts without a long wait", () => {
  const message = "Montag 3pm ".repeat(900);
  const started = performance.now();
  expect(convert(message, options).results).toEqual([]);
  expect(performance.now() - started).toBeLessThan(2000);
});

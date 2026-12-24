import { expect, test } from "bun:test";
import { convert } from "../web/src/engine/convert";
import {
  assumptionSummary,
  copyRangeText,
  detailsSummary,
  rangePair,
  referenceSummary,
  resultGroups,
  resultSummary,
  sourceDescription,
  targetRepeats,
} from "../web/src/engine/presentation";
import type { ConversionOptions } from "../web/src/engine/types";
const options: ConversionOptions = {
  now: "2026-04-06T12:00:00Z",
  sourceZone: "UTC",
  targetZone: "UTC",
  hourCycle: "24",
  locale: "en-AU",
  dateOrder: "mdy",
};

test("overlapping ranges keep both shared endpoints and their own copy context", () => {
  const result = convert(
    "April 9, 2026 9am-11am UTC; April 9, 2026 10am-11am UTC",
    options,
  );
  expect(result.results.map((entry) => entry.instant)).toEqual([
    "2026-04-09T09:00:00Z",
    "2026-04-09T11:00:00Z",
    "2026-04-09T10:00:00Z",
    "2026-04-09T11:00:00Z",
  ]);
  const groups = resultGroups(result.results);
  expect(resultSummary(groups)).toBe("2 ranges converted");
  expect(groups).toHaveLength(2);
  expect(copyRangeText(rangePair(groups[0])!, options).split("\n")[0]).toBe(
    "09:00–11:00 · Thu, 9 Apr 2026 · UTC",
  );
  expect(copyRangeText(rangePair(groups[1])!, options).split("\n")[0]).toBe(
    "10:00–11:00 · Thu, 9 Apr 2026 · UTC",
  );
});
test("range copy retains endpoint dates and both zones across DST", () => {
  const pair = rangePair(
    resultGroups(
      convert("March 8, 2026 1am-4am in New York", options).results,
    )[0],
  )!;
  expect(pair.map((entry) => entry.instant)).toEqual([
    "2026-03-08T06:00:00Z",
    "2026-03-08T08:00:00Z",
  ]);
  const copied = copyRangeText(pair, {
    ...options,
    targetZone: "America/New_York",
  });
  expect(copied.split("\n")[0]).toBe(
    "01:00 · Sun, 8 Mar 2026 · UTC-05:00 New York → 04:00 · Sun, 8 Mar 2026 · UTC-04:00 New York",
  );
  const overnight = rangePair(
    resultGroups(convert("April 9, 2026 11pm-1am UTC", options).results)[0],
  )!;
  expect(copyRangeText(overnight, options).split("\n")[0]).toBe(
    "23:00 · Thu, 9 Apr 2026 · UTC → 01:00 · Fri, 10 Apr 2026 · UTC",
  );
});
test("ambiguous endpoints cannot become an invented copyable interval", () => {
  const groups = resultGroups(
    convert("April 9, 2026 9am-11am CST", options).results,
  );
  expect(groups).toHaveLength(1);
  expect(groups[0].entries.map((entry) => entry.instant)).toEqual([
    "2026-04-09T15:00:00Z",
    "2026-04-09T01:00:00Z",
    "2026-04-09T17:00:00Z",
    "2026-04-09T03:00:00Z",
  ]);
  expect(resultSummary(groups)).toBe("1 range · choose an interpretation");
  expect(rangePair(groups[0])).toBeUndefined();
});
test("independent times stay independent and DST-fold labels retain source and offset", () => {
  const groups = resultGroups(
    convert("November 1, 2026 1:30am in New York", options).results,
  );
  expect(resultSummary(groups)).toBe("1 time · choose an interpretation");
  expect(sourceDescription(groups[0].entries[0])).toBe(
    "New York · First occurrence (clocks move back) · UTC-04:00",
  );
  expect(sourceDescription(groups[0].entries[1])).toBe(
    "New York · Second occurrence (clocks move back) · UTC-05:00",
  );
  expect(
    resultSummary(
      resultGroups(
        convert("April 9, 2026 3pm UTC\nApril 10, 2026 9am in Tokyo", options)
          .results,
      ),
    ),
  ).toBe("2 times converted");
});
test("numeric date provenance follows selected message date order without labeling ISO timestamps", () => {
  for (const [order, date, instant] of [
    ["mdy", "2026-04-09", "2026-04-09T15:00:00Z"],
    ["dmy", "2026-09-04", "2026-09-04T15:00:00Z"],
  ] as const) {
    const result = convert("04/09/2026 3pm UTC", {
      ...options,
      dateOrder: order,
    }).results[0];
    expect(result.instant).toBe(instant);
    expect(result.numericDate).toEqual({ date, order });
  }
  expect(
    convert("2026-04-09T15:00:00Z", options).results[0].numericDate,
  ).toBeUndefined();
});
test("numeric range dates belong to each endpoint and clocks do not imply date order", () => {
  for (const [dateOrder, text] of [
    ["mdy", "04/09/2026 11pm to 04/10/2026 1am UTC"],
    ["dmy", "09/04/2026 11pm to 10/04/2026 1am UTC"],
  ] as const) {
    const entries = convert(text, { ...options, dateOrder }).results;
    expect(entries.map((entry) => entry.instant)).toEqual([
      "2026-04-09T23:00:00Z",
      "2026-04-10T01:00:00Z",
    ]);
    expect(entries.map((entry) => entry.numericDate)).toEqual([
      { date: "2026-04-09", order: dateOrder },
      { date: "2026-04-10", order: dateOrder },
    ]);
  }
  for (const text of [
    "April 9, 2026 15.30 UTC",
    "April 9, 2026 15:30:04.09 UTC",
  ]) {
    expect(convert(text, options).results[0].numericDate).toBeUndefined();
  }
  expect(convert("04.09.2026 3pm UTC", options).results[0].numericDate).toEqual(
    {
      date: "2026-04-09",
      order: "mdy",
    },
  );
});
test("qualified numeric overnight ranges disclose the source date of each endpoint", () => {
  const entries = convert(
    "04/09/2026 11pm in Tokyo to 1am in Tokyo",
    options,
  ).results;
  expect(entries.map((entry) => entry.instant)).toEqual([
    "2026-04-09T14:00:00Z",
    "2026-04-09T16:00:00Z",
  ]);
  expect(entries.map((entry) => entry.numericDate)).toEqual([
    { date: "2026-04-09", order: "mdy" },
    { date: "2026-04-10", order: "mdy" },
  ]);
  const iana = convert(
    "04/09/2026 11pm America/New_York to 1am America/New_York",
    options,
  ).results;
  expect(iana.map((entry) => entry.instant)).toEqual([
    "2026-04-10T03:00:00Z",
    "2026-04-10T05:00:00Z",
  ]);
  expect(iana.map((entry) => entry.numericDate)).toEqual([
    { date: "2026-04-09", order: "mdy" },
    { date: "2026-04-10", order: "mdy" },
  ]);
});
test("DST gap recovery respects explicit message-zone precedence", () => {
  const text = "March 8, 2026 2:30am in New York";
  for (const sourceZone of ["UTC", "Asia/Tokyo"]) {
    const result = convert(text, { ...options, sourceZone });
    expect(result.results).toEqual([]);
    expect(result.warnings[0]).toBe(
      "2026-03-08 02:30:00 doesn't exist in New York because the clocks move forward. Edit the time or timezone in your message.",
    );
  }
  expect(
    convert("March 8, 2026 2:30am", {
      ...options,
      sourceZone: "America/New_York",
    }).warnings[0],
  ).toContain("change Source timezone under “No timezone or date?”");
});
test("reference summary explains the source-local day", () => {
  const result = convert("Tomorrow at 3pm PT", {
    ...options,
    now: "2026-10-11T00:30:00Z",
  }).results[0];
  expect(result.instant).toBe("2026-10-11T22:00:00Z");
  expect(referenceSummary(result, "en-AU")).toBe(
    "Reference: Sat, 10 Oct 2026 in Los Angeles",
  );
});

test("unambiguous numeric dates disclose the effective order across parser merges", () => {
  for (const [dateOrder, input, order] of [
    ["mdy", "13/04/2026", "dmy"],
    ["dmy", "04/13/2026", "mdy"],
    ["mdy", "13.04.2026", "dmy"],
    ["dmy", "04-13-2026", "mdy"],
  ] as const) {
    for (const text of [input, `${input} 3pm UTC`, `${input}\n3pm UTC`]) {
      const result = convert(text, { ...options, dateOrder }).results[0];
      expect(result.numericDate).toEqual({ date: "2026-04-13", order });
      expect(result.instant || result.dateOnly).toBe(
        text === input ? "2026-04-13" : "2026-04-13T15:00:00Z",
      );
    }
  }
  const inherited = convert(
    "13/04/2026 11pm in Tokyo to 1am in Tokyo",
    options,
  ).results;
  expect(inherited.map((entry) => entry.instant)).toEqual([
    "2026-04-13T14:00:00Z",
    "2026-04-13T16:00:00Z",
  ]);
  expect(inherited.map((entry) => entry.numericDate)).toEqual([
    { date: "2026-04-13", order: "dmy" },
    { date: "2026-04-14", order: "dmy" },
  ]);
  const endpoints = convert(
    "04/13/2026 11pm to 14/04/2026 1am UTC",
    options,
  ).results;
  expect(endpoints.map((entry) => entry.numericDate)).toEqual([
    { date: "2026-04-13", order: "mdy" },
    { date: "2026-04-14", order: "dmy" },
  ]);
});

test("deduplication retains numeric interpretation without losing explicit source context", () => {
  for (const text of [
    "April 9, 2026 3pm UTC\n04/09/2026 3pm UTC",
    "04/09/2026 3pm UTC\nApril 9, 2026 3pm UTC",
    "04/09/2026 3pm\nApril 9, 2026 3pm UTC",
    "April 9, 2026 3pm UTC\n04/09/2026 3pm",
  ]) {
    const entries = convert(text, options).results;
    expect(entries).toHaveLength(1);
    expect(entries[0].instant).toBe("2026-04-09T15:00:00Z");
    expect(entries[0].occurrences).toBe(2);
    expect(entries[0].numericDate).toEqual({
      date: "2026-04-09",
      order: "mdy",
    });
    expect(entries[0].assumptions).toEqual([]);
    const changed = convert(text, { ...options, dateOrder: "dmy" }).results;
    expect(changed.map((entry) => entry.instant).sort()).toEqual([
      "2026-04-09T15:00:00Z",
      "2026-09-04T15:00:00Z",
    ]);
  }
});

test("date-only reference summaries name the zone anchoring their day", () => {
  for (const [sourceZone, reference, date] of [
    ["America/Los_Angeles", "Sat, 10 Oct 2026", "2026-10-11"],
    ["Australia/Sydney", "Sun, 11 Oct 2026", "2026-10-12"],
  ]) {
    const result = convert("Tomorrow", {
      ...options,
      sourceZone,
      now: "2026-10-11T00:30:00Z",
    }).results[0];
    expect(result.dateOnly).toBe(date);
    expect(referenceSummary(result, "en-AU")).toBe(
      `Reference: ${reference} in ${sourceZone === "America/Los_Angeles" ? "Los Angeles" : "Sydney"}`,
    );
  }
});

test("inherited reference dates name the heading zone independently of the clock", () => {
  for (const sourceZone of ["UTC", "Asia/Tokyo"])
    for (const dateOrder of ["mdy", "dmy"] as const)
      for (const [text, now, instant, reference] of [
        [
          "JST today; UTC noon",
          "2026-04-06T22:00:00Z",
          "2026-04-07T12:00:00Z",
          "Reference: Tue, 7 Apr 2026 in JST",
        ],
        [
          "JST tomorrow; UTC noon",
          "2026-04-06T22:00:00Z",
          "2026-04-08T12:00:00Z",
          "Reference: Tue, 7 Apr 2026 in JST",
        ],
        [
          "America/New_York today; UTC noon",
          "2026-04-06T00:30:00Z",
          "2026-04-05T12:00:00Z",
          "Reference: Sun, 5 Apr 2026 in New York",
        ],
      ]) {
        const result = convert(text, { ...options, now, sourceZone, dateOrder })
          .results[0];
        expect(result.instant).toBe(instant);
        expect(result.sourceLabel).toBe("UTC");
        expect(referenceSummary(result, "en-AU")).toBe(reference);
      }
});

test("ambiguous heading reference summaries preserve each owning timezone", () => {
  const results = convert("CST today; UTC noon", {
    ...options,
    now: "2026-04-06T22:00:00Z",
  }).results;
  expect(results.map((result) => referenceSummary(result, "en-AU"))).toEqual([
    "Reference: Mon, 6 Apr 2026 in CST · US Central Standard",
    "Reference: Tue, 7 Apr 2026 in CST · China Standard",
  ]);
  expect(results.map((result) => result.sourceLabel)).toEqual(["UTC", "UTC"]);
});

test("exact now in a contextual range keeps its own reference timezone", () => {
  const results = convert("JST tomorrow; UTC noon to PDT now", {
    ...options,
    now: "2026-04-06T22:00:00.123456789Z",
  }).results;
  expect(results.map((result) => referenceSummary(result, "en-AU"))).toEqual([
    "Reference: Tue, 7 Apr 2026 in JST",
    "Reference: Mon, 6 Apr 2026 in PDT",
  ]);
});

test("native inherited range ends name the calendar owner independently of their clock", () => {
  for (const sourceZone of ["UTC", "Asia/Tokyo"])
    for (const dateOrder of ["mdy", "dmy"] as const)
      for (const [text, now, instant, reference] of [
        [
          "JST tomorrow noon to UTC midnight",
          "2026-04-06T22:00:00Z",
          "2026-04-09T00:00:00Z",
          "Reference: Tue, 7 Apr 2026 in JST",
        ],
        [
          "JST Friday noon to UTC midnight",
          "2026-04-06T22:00:00Z",
          "2026-04-11T00:00:00Z",
          "Reference: Tue, 7 Apr 2026 in JST",
        ],
        [
          "America/New_York today noon to UTC midnight",
          "2026-04-06T00:30:00Z",
          "2026-04-06T00:00:00Z",
          "Reference: Sun, 5 Apr 2026 in New York",
        ],
      ]) {
        const end = convert(text, {
          ...options,
          now,
          sourceZone,
          dateOrder,
        }).results.find((result) => result.endpoint === "end")!;
        expect(end.instant).toBe(instant);
        expect(end.sourceLabel).toBe("UTC");
        expect(referenceSummary(end, "en-AU")).toBe(reference);
      }
});

test("ambiguous native start calendars retain each inherited-end reference owner", () => {
  const ends = convert("CST today noon to UTC midnight", {
    ...options,
    now: "2026-04-06T22:00:00Z",
  }).results.filter((result) => result.endpoint === "end");
  expect(ends.map((result) => result.instant)).toEqual([
    "2026-04-07T00:00:00Z",
    "2026-04-08T00:00:00Z",
  ]);
  expect(ends.map((result) => result.sourceLabel)).toEqual(["UTC", "UTC"]);
  expect(ends.map((result) => referenceSummary(result, "en-AU"))).toEqual([
    "Reference: Mon, 6 Apr 2026 in CST · US Central Standard",
    "Reference: Tue, 7 Apr 2026 in CST · China Standard",
  ]);
});

test("a standard-time label in summer says what the region uses", () => {
  const summary = (text: string) =>
    assumptionSummary(convert(text, options).results[0], "en-AU");
  expect(summary("July 9, 2026 3pm EST")).toBe(
    "New York is on EDT on this date",
  );
  expect(summary("3pm EST")).toBe(
    "Assuming Mon, 6 Apr 2026 in EST · New York is on EDT on this date",
  );
  expect(summary("3pm ET")).toBe("Assuming Mon, 6 Apr 2026 in New York");
});

test("a time after midnight in one day's list says it may be the next day", () => {
  const { results } = convert("April 9, 2026: 11pm, 1am UTC", options);
  expect(results.map((entry) => assumptionSummary(entry, "en-AU"))).toEqual([
    "Details",
    "May mean the next day",
  ]);
});

test("a closed result names each caution it holds once", () => {
  const summary = (text: string) =>
    detailsSummary(convert(text, options).results, "en-AU");
  expect(summary("July 15, 2026 9am PST to 1pm EST")).toBe(
    "Los Angeles is on PDT on this date · New York is on EDT on this date",
  );
  expect(summary("April 9, 2026: 11pm, 1am UTC")).toBe("May mean the next day");
  expect(summary("3pm ET, 4pm ET")).toBe(
    "Assuming Mon, 6 Apr 2026 in New York",
  );
  expect(summary("April 9, 2026 3pm UTC")).toBe("Details");
});

test("a converted clock time that happens twice is recognised", () => {
  const repeats = (text: string) =>
    targetRepeats(convert(text, options).results[0], "America/New_York");
  expect(repeats("Nov 1, 2026 5:30am UTC")).toBe(true);
  expect(repeats("Nov 1, 2026 6:30am UTC")).toBe(true);
  expect(repeats("Nov 1, 2026 7:30am UTC")).toBe(false);
  // The skipped hour in March is never shown, so nothing there repeats.
  expect(repeats("March 8, 2026 7:30am UTC")).toBe(false);
});

test("a repeating time says which day is shown", () => {
  const { results } = convert("Mon-Fri 9am-5pm UTC", options);
  expect(assumptionSummary(results[0], "en-AU")).toBe(
    "Next of Mon-Fri: Mon, 6 Apr 2026 in UTC",
  );
  expect(rangePair(resultGroups(results)[0])).toBeDefined();
});

test("an hour without am or pm is a choice, not a range to copy", () => {
  const [group] = resultGroups(convert("9-5 UTC", options).results);
  expect(group.ambiguous).toBe(true);
  expect(rangePair(group)).toBeUndefined();
});

import { describe, expect, test } from "bun:test";
import { convert, MAX_INPUT } from "../web/src/engine/convert";
import { copyText, formatResult } from "../web/src/engine/time";
import { offsetZone, resolveCity } from "../web/src/engine/zones";
import fixtures from "./fixtures/temporal.json";
import type { ConversionOptions } from "../web/src/engine/types";
const options: ConversionOptions = {
  now: "2026-04-06T12:00:00Z",
  sourceZone: "UTC",
  targetZone: "Australia/Sydney",
  locale: "en-AU",
  hourCycle: "24",
  dateOrder: "mdy",
};
describe("independently specified temporal fixtures", () => {
  for (const f of fixtures)
    test(f.name, () => {
      const result = convert(f.text, {
        ...options,
        ...f,
        dateOrder: ("dateOrder" in f ? f.dateOrder : options.dateOrder) as
          "mdy" | "dmy",
      });
      expect(
        result.results.flatMap((r) => (r.instant ? [r.instant] : [])),
      ).toEqual(f.instants);
      expect(
        result.results.flatMap((r) => (r.dateOnly ? [r.dateOnly] : [])),
      ).toEqual(("dates" in f ? f.dates : []) || []);
      if (f.endpoints)
        expect(result.results.map((r) => String(r.endpoint))).toEqual(
          f.endpoints,
        );
      if ("warning" in f)
        expect(result.warnings.join("\n")).toContain(f.warning!);
      else expect(result.warnings).toEqual([]);
      if ("assumption" in f)
        expect(
          result.results.flatMap((r) => r.assumptions).join("\n"),
        ).toContain(f.assumption!);
      if ("occurrences" in f)
        expect(result.results[0].occurrences).toBe(f.occurrences!);
      if (f.sourceIndices !== undefined)
        expect(result.results.map((r) => r.sourceIndex)).toEqual(
          f.sourceIndices,
        );
      if (f.originals !== undefined)
        expect(result.results.map((r) => r.original)).toEqual(f.originals);
      if (f.assumptions !== undefined)
        expect(result.results.map((r) => r.assumptions)).toEqual(f.assumptions);
      if (f.sourceZones !== undefined)
        expect(result.results.map((r) => r.sourceZone)).toEqual(f.sourceZones);
      if (f.interpretations !== undefined)
        expect(result.results.map((r) => r.interpretation)).toEqual(
          f.interpretations.map((value: string | null) => value ?? undefined),
        );
      if (f.rangeIds !== undefined)
        expect(result.results.map((r) => r.rangeId)).toEqual(
          f.rangeIds.map((id: string | null) => id ?? undefined),
        );
    });
});
test("paragraph isolation retains mixed-message date-only suppression", () => {
  expect(
    convert("January 19, 2027", options).results.map((r) => r.dateOnly),
  ).toEqual(["2027-01-19"]);
  const results = convert(
    "Call at 8pm UTC.\n\nJanuary 19, 2027 is a separate announcement.",
    options,
  ).results;
  expect(results).toHaveLength(1);
  expect(results[0].dateOnly).toBeUndefined();
  expect(results[0].instant).toBe("2026-04-06T20:00:00Z");
});
test("formatting rolls into next day and copy includes full context", () => {
  const result = convert("April 9, 2026 3pm EST", options).results[0];
  const display = formatResult(result, options);
  expect(display.time).toBe("06:00");
  expect(display.date).toContain("10 Apr 2026");
  expect(display.dateShift).toBe(1);
  expect(copyText(result, options)).toContain("UTC+10:00");
  expect(copyText(result, options)).toContain("EST");
});
test("negative fractional offset never invents a location", () => {
  expect(offsetZone(-210)).toBe("-03:30");
  const result = convert("April 9, 2026 3pm UTC-03:30", options).results[0];
  expect(result.sourceLabel).toBe("UTC-03:30");
  expect(formatResult(result, { ...options, targetZone: "-03:30" }).zone).toBe(
    "UTC-03:30",
  );
});
test("short fuzzy city and unknown guesses are rejected", () => {
  expect(resolveCity("Tok")).toEqual({ zones: [] });
  expect(resolveCity("Atlantis")).toEqual({ zones: [] });
});
test("valid input at limit converts; arbitrary numbers stay unparsed", () => {
  const text = "April 9, 2026 3pm UTC";
  expect(
    convert(text + " ".repeat(MAX_INPUT - text.length), options).results[0]
      .instant,
  ).toBe("2026-04-09T15:00:00Z");
  for (const text of [
    "3775736000000",
    "177573600000",
    "1200000000",
    "2082758400",
    "Room 1500",
    "$15.00",
  ])
    expect(convert(text, options).results.filter((r) => r.instant)).toEqual([]);
});
test("range keeps textual identities and both endpoints", () => {
  const results = convert("April 9, 2026 11pm-1am UTC", options).results;
  expect(results.map((r) => r.endpoint)).toEqual(["start", "end"]);
  expect(results.map((r) => r.sourceIndex)).toEqual([0, 0]);
  expect(results.map((r) => r.original)).toEqual([
    "April 9, 2026 11pm-1am UTC",
    "April 9, 2026 11pm-1am UTC",
  ]);
});
test("input limit and invalid target give actionable errors", () => {
  expect(() => convert("x".repeat(MAX_INPUT + 1), options)).toThrow("10,000");
  expect(() =>
    convert("3pm UTC", { ...options, targetZone: "Atlantis" }),
  ).toThrow("valid timezone");
});
test("reference date override leaves source zone independent of target", () => {
  const result = convert("Tomorrow at 9am UTC", {
    ...options,
    referenceDate: "2026-07-01",
    targetZone: "Asia/Tokyo",
  });
  expect(result.results[0].instant).toBe("2026-07-02T09:00:00Z");
});
test("reference assumptions describe incomplete dates without claiming fully specified dates used the reference", () => {
  const fixed = { ...options, referenceDate: "2026-04-09" };
  for (const text of ["July 15, 2026 at 3pm UTC", "July 15, 2026"])
    expect(convert(text, fixed).results[0].assumptions).toEqual([]);
  expect(convert("July 15 at 3pm UTC", fixed).results[0].assumptions).toEqual([
    "Year assumed: 2026",
    "Reference date used: 2026-04-09",
  ]);
  expect(
    convert("April 9, 2026\nMeet at 3pm UTC", fixed).results[0].assumptions,
  ).toEqual(["Date from message context: 2026-04-09"]);
});
test("range reference annotations follow inherited date provenance instead of endpoint certainty", () => {
  const fullRanges = [
    {
      text: "April 9, 2026 3pm UTC to 5pm JST",
      instants: ["2026-04-09T15:00:00Z", "2026-04-09T08:00:00Z"],
    },
    {
      text: "April 9, 2026 3pm UTC to 5pm UTC",
      instants: ["2026-04-09T15:00:00Z", "2026-04-09T17:00:00Z"],
    },
    {
      text: "3pm to April 9, 2026 5pm UTC",
      instants: ["2026-04-09T15:00:00Z", "2026-04-09T17:00:00Z"],
    },
    {
      text: "April 9, 2026 3pm UTC to April 10 at 5pm JST",
      instants: ["2026-04-09T15:00:00Z", "2026-04-10T08:00:00Z"],
    },
  ];
  for (const referenceDate of ["2024-01-01", "2030-12-31"])
    for (const { text, instants } of fullRanges) {
      const results = convert(text, { ...options, referenceDate }).results;
      expect(results.map((r) => r.instant)).toEqual(instants);
      for (const result of results)
        expect(
          result.assumptions.filter((a) =>
            a.startsWith("Reference date used:"),
          ),
        ).toEqual([]);
    }
  for (const { text, instants, referenceEndpoints } of [
    {
      text: "Tomorrow at 3pm UTC to 5pm JST",
      instants: ["2024-01-02T15:00:00Z", "2024-01-02T08:00:00Z"],
      referenceEndpoints: [true, true],
    },
    {
      text: "April 9 at 3pm UTC to 5pm JST",
      instants: ["2024-04-09T15:00:00Z", "2024-04-09T08:00:00Z"],
      referenceEndpoints: [true, true],
    },
    {
      text: "April 9, 2026 3pm UTC to tomorrow at 5pm JST",
      instants: ["2026-04-09T15:00:00Z", "2024-01-02T08:00:00Z"],
      referenceEndpoints: [false, true],
    },
  ]) {
    const results = convert(text, {
      ...options,
      referenceDate: "2024-01-01",
    }).results;
    expect(results.map((r) => r.instant)).toEqual(instants);
    expect(
      results.map((r) =>
        r.assumptions.includes("Reference date used: 2024-01-01"),
      ),
    ).toEqual(referenceEndpoints);
  }
});
test("range year disclosures follow inherited explicit years across overnight and year boundaries", () => {
  const cases = [
    {
      text: "Maintenance June 26, 2027 from 10pm UTC\nto 2am UTC.",
      instants: ["2027-06-26T22:00:00Z", "2027-06-27T02:00:00Z"],
    },
    {
      text: "June 26, 2027 10pm UTC to June 27, 2027 2am UTC",
      instants: ["2027-06-26T22:00:00Z", "2027-06-27T02:00:00Z"],
    },
    {
      text: "10pm UTC to June 27, 2027 2am UTC",
      instants: ["2027-06-26T22:00:00Z", "2027-06-27T02:00:00Z"],
    },
    {
      text: "December 31, 2027 11pm UTC to January 1 at 1am UTC",
      instants: ["2027-12-31T23:00:00Z", "2028-01-01T01:00:00Z"],
    },
    {
      text: "December 31 at 11pm UTC to January 1, 2028 at 1am UTC",
      instants: ["2027-12-31T23:00:00Z", "2028-01-01T01:00:00Z"],
    },
    {
      text: "June 26, 2027 at 10pm ET to 2am ET",
      instants: ["2027-06-27T02:00:00Z", "2027-06-27T06:00:00Z"],
    },
  ];
  for (const referenceDate of ["2024-01-01", "2030-12-31"])
    for (const { text, instants } of cases) {
      const results = convert(text, { ...options, referenceDate }).results;
      expect(results.map((r) => r.instant)).toEqual(instants);
      expect(results.map((r) => r.endpoint)).toEqual(["start", "end"]);
      expect(results[0].rangeId).toBeTruthy();
      expect(results[1].rangeId).toBe(results[0].rangeId);
      expect(
        results.flatMap((r) =>
          r.assumptions.filter(
            (a) =>
              a.startsWith("Year assumed:") ||
              a.startsWith("Reference date used:"),
          ),
        ),
      ).toEqual([]);
    }
});
test("omitted and relative range years retain their reference disclosures", () => {
  for (const { text, instants, assumptions } of [
    {
      text: "June 26 at 10pm UTC to 2am UTC",
      instants: ["2024-06-26T22:00:00Z", "2024-06-27T02:00:00Z"],
      assumptions: [
        ["Year assumed: 2024", "Reference date used: 2024-01-01"],
        ["Year assumed: 2024", "Reference date used: 2024-01-01"],
      ],
    },
    {
      text: "Tomorrow at 10pm UTC to 2am UTC",
      instants: ["2024-01-02T22:00:00Z", "2024-01-03T02:00:00Z"],
      assumptions: [
        ["Reference date used: 2024-01-01"],
        ["Year assumed: 2024", "Reference date used: 2024-01-01"],
      ],
    },
    {
      text: "June 26, 2027 at 10pm UTC to tomorrow at 2am UTC",
      instants: ["2027-06-26T22:00:00Z", "2024-01-02T02:00:00Z"],
      assumptions: [[], ["Reference date used: 2024-01-01"]],
    },
  ]) {
    const results = convert(text, {
      ...options,
      referenceDate: "2024-01-01",
    }).results;
    expect(results.map((r) => r.instant)).toEqual(instants);
    expect(results.map((r) => r.assumptions)).toEqual(assumptions);
  }
});
test("ranges across a year boundary agree in day-first and month-first settings", () => {
  const overnight = ["2027-12-31T23:00:00Z", "2028-01-01T01:00:00Z"];
  const cases = [
    {
      text: "December 31 at 11pm UTC to January 1, 2028 1am UTC",
      instants: overnight,
    },
    {
      text: "December 31, 11pm UTC to January 1, 2028, 1am UTC",
      instants: overnight,
    },
    {
      text: "December 31 UTC 11pm to January 1, 2028 1am UTC",
      instants: overnight,
    },
    {
      text: "31 December at 11pm UTC to 1 January 2028 1am UTC",
      instants: overnight,
    },
    {
      text: "December 31, 2027 at 11pm UTC to January 1 at 1am UTC",
      instants: overnight,
    },
    {
      text: "December 31 at 11pm to 1am UTC on January 1, 2028",
      instants: overnight,
    },
    {
      text: "December 31 - 11pm UTC to January 1, 2028 1am UTC",
      instants: overnight,
    },
    {
      text: "December 31 at 11 to January 1, 2028 1am UTC",
      instants: ["2027-12-31T11:00:00Z", "2028-01-01T01:00:00Z"],
    },
    {
      text: "December 31 at midnight UTC to January 1, 2028 1am UTC",
      instants: ["2027-12-31T00:00:00Z", "2028-01-01T01:00:00Z"],
    },
    {
      text: "December 28 at 11pm UTC to January 12, 2028 1am UTC",
      instants: ["2027-12-28T23:00:00Z", "2028-01-12T01:00:00Z"],
    },
    // This range stays within one year; the stated year applies to both.
    {
      text: "December 30 at 11pm UTC to December 31, 2028 1am UTC",
      instants: ["2028-12-30T23:00:00Z", "2028-12-31T01:00:00Z"],
    },
    {
      text: "January 1, 2028 1am UTC to December 31 at 11pm UTC",
      instants: ["2028-01-01T01:00:00Z", "2028-12-31T23:00:00Z"],
    },
  ];
  for (const dateOrder of ["dmy", "mdy"] as const)
    for (const referenceDate of ["2024-01-01", "2030-12-31"])
      for (const { text, instants } of cases) {
        const { results, warnings } = convert(text, {
          ...options,
          dateOrder,
          referenceDate,
        });
        expect(results.map((r) => r.instant)).toEqual(instants);
        expect(results.map((r) => r.endpoint)).toEqual(["start", "end"]);
        expect(warnings).toEqual([]);
      }
});
test("29 February takes a leap year before a range supplies its stated year", () => {
  for (const dateOrder of ["dmy", "mdy"] as const)
    for (const referenceDate of ["2024-01-01", "2026-04-06", "2030-12-31"]) {
      const leap = { ...options, dateOrder, referenceDate };
      for (const text of [
        "February 29 at 11pm UTC to March 1, 2028 1am UTC",
        "Feb 29 11pm UTC to March 1, 2028 1am UTC",
        "29 February at 11pm UTC to 1 March 2028 1am UTC",
      ])
        expect(convert(text, leap).results.map((r) => r.instant)).toEqual([
          "2028-02-29T23:00:00Z",
          "2028-03-01T01:00:00Z",
        ]);
      expect(convert("February 29, 2027 at 3pm UTC", leap).results).toEqual([]);
    }
  const [result] = convert("February 29 at 3pm UTC", {
    ...options,
    dateOrder: "dmy",
    referenceDate: "2026-04-06",
  }).results;
  expect(result.instant).toBe("2028-02-29T15:00:00Z");
  expect(result.assumptions).toContain("Year assumed: 2028");
});
test("written dates name the same day in day-first and month-first settings", () => {
  for (const { text, instants } of [
    { text: "April 12 at 3pm UTC", instants: ["2026-04-12T15:00:00Z"] },
    { text: "3pm UTC on April 12", instants: ["2026-04-12T15:00:00Z"] },
    { text: "April 12, Sunday 3pm UTC", instants: ["2026-04-12T15:00:00Z"] },
    {
      text: "April 12 3pm\nApril 13 4pm",
      instants: ["2026-04-12T15:00:00Z", "2026-04-13T16:00:00Z"],
    },
    {
      text: "April 5, 3pm\nApril 12, 3pm\nApril 19, 3pm\nApril 26, 3pm",
      instants: [
        "2026-04-05T15:00:00Z",
        "2026-04-12T15:00:00Z",
        "2026-04-19T15:00:00Z",
        "2026-04-26T15:00:00Z",
      ],
    },
    {
      text: "April 12 3pm to 5pm\nApril 13 3pm to 5pm",
      instants: [
        "2026-04-12T15:00:00Z",
        "2026-04-12T17:00:00Z",
        "2026-04-13T15:00:00Z",
        "2026-04-13T17:00:00Z",
      ],
    },
  ])
    for (const dateOrder of ["dmy", "mdy"] as const)
      expect(
        convert(text, { ...options, dateOrder }).results.map((r) => r.instant),
      ).toEqual(instants);
  const dayFirst: ConversionOptions = { ...options, dateOrder: "dmy" };
  expect(convert("April 12", dayFirst).results.map((r) => r.dateOnly)).toEqual([
    "2026-04-12",
  ]);
  expect(
    convert("December 2031", dayFirst).results.map((r) => r.dateOnly),
  ).toEqual(["2031-12-01"]);
});
test("a blank line keeps a written date out of an unrelated paragraph's clock", () => {
  for (const dateOrder of ["dmy", "mdy"] as const)
    for (const { text, instant } of [
      {
        text: "The invoice covers April 25\n\n3pm UTC call",
        instant: "2026-04-06T15:00:00Z",
      },
      { text: "April 25\n\n3pm UTC", instant: "2026-04-25T15:00:00Z" },
      { text: "## April 25\n\n3pm UTC", instant: "2026-04-25T15:00:00Z" },
    ])
      expect(
        convert(text, { ...options, dateOrder }).results.map((r) => r.instant),
      ).toEqual([instant]);
});
test("a range never puts 29 February in a year without one", () => {
  for (const dateOrder of ["dmy", "mdy"] as const)
    for (const { text, instants, dates = [] } of [
      // Neither year is stated: both endpoints follow the leap day.
      {
        text: "Feb 28 11pm UTC to Feb 29 1am UTC",
        instants: ["2028-02-28T23:00:00Z", "2028-02-29T01:00:00Z"],
      },
      {
        text: "Dec 31 11pm UTC to Feb 29 1am UTC",
        instants: ["2027-12-31T23:00:00Z", "2028-02-29T01:00:00Z"],
      },
      // A stated year without 29 February keeps only the other endpoint.
      {
        text: "February 29 at 3pm UTC to March 1, 2027 1pm UTC",
        instants: ["2027-03-01T13:00:00Z"],
      },
      {
        text: "February 28, 2027 3pm UTC to February 29 5pm UTC",
        instants: ["2027-02-28T15:00:00Z"],
      },
      {
        text: "February 29 to March 1, 2027",
        instants: [],
        dates: ["2027-03-01"],
      },
      // One impossible endpoint must not lose an unrelated time.
      {
        text: "Call April 8 at 3pm UTC. Shutdown February 29 at 3pm UTC to March 1, 2027 1pm UTC",
        instants: ["2026-04-08T15:00:00Z", "2027-03-01T13:00:00Z"],
      },
    ]) {
      const { results } = convert(text, { ...options, dateOrder });
      expect(results.flatMap((r) => r.instant ?? [])).toEqual(instants);
      expect(results.flatMap((r) => r.dateOnly ?? [])).toEqual(dates);
    }
});
test("day-before-month lists keep each day with its own month", () => {
  for (const dateOrder of ["dmy", "mdy"] as const) {
    const read = (text: string) =>
      convert(text, { ...options, dateOrder }).results;
    for (const text of [
      "10 April, 11 April 3pm, 12 April 4pm",
      "10th April, 11th April 3pm, 12th April 4pm",
    ])
      expect(read(text).map((r) => r.instant)).toEqual([
        "2026-04-11T15:00:00Z",
        "2026-04-12T16:00:00Z",
      ]);
    expect(read("10 April, 11 April, 12 April").map((r) => r.dateOnly)).toEqual(
      ["2026-04-10", "2026-04-11", "2026-04-12"],
    );
  }
});
test("month-before-day lists keep each day with its own month", () => {
  for (const dateOrder of ["dmy", "mdy"] as const) {
    const read = (text: string) =>
      convert(text, { ...options, dateOrder }).results;
    for (const text of [
      "April 10\nApril 12\nMay 5",
      "April 10, April 12, May 5",
    ])
      expect(read(text).map((r) => r.dateOnly)).toEqual([
        "2026-04-10",
        "2026-04-12",
        "2026-05-05",
      ]);
    // A clock's minutes and words like "Marketing" are not list days or months.
    for (const text of [
      "Call at 15:00 April 12 Mark Smith",
      "At 3pm April 12 Marketing call",
    ])
      expect(read(text).map((r) => r.instant)).toEqual([
        "2026-04-12T15:00:00Z",
      ]);
  }
});
test("ranges with a partly stated date never lose an unrelated time", () => {
  for (const dateOrder of ["dmy", "mdy"] as const)
    for (const text of [
      "Call April 8 at 3pm UTC. Sale runs April to May 31",
      "Call April 8 at 3pm UTC. Sale runs April to 31 May",
      "Call April 8 at 3pm UTC. Sale runs February 29 to February 2026",
    ])
      expect(
        convert(text, { ...options, dateOrder }).results.map((r) => r.instant),
      ).toEqual(["2026-04-08T15:00:00Z"]);
  for (const dateOrder of ["dmy", "mdy"] as const)
    expect(
      convert("Closed February 29 until 1pm UTC", {
        ...options,
        dateOrder,
      }).results.map((r) => r.instant),
    ).toEqual(["2028-02-29T13:00:00Z"]);
});
test("a month heading does not take the day of the date after it", () => {
  for (const dateOrder of ["dmy", "mdy"] as const)
    for (const { text, instant } of [
      { text: "April\n\n12 April 3pm UTC", instant: "2026-04-12T15:00:00Z" },
      { text: "April\n12 May 3pm UTC", instant: "2026-05-12T15:00:00Z" },
      {
        text: "See you in May, 14 June at 2pm",
        instant: "2026-06-14T14:00:00Z",
      },
    ])
      expect(
        convert(text, { ...options, dateOrder }).results.map((r) => r.instant),
      ).toEqual([instant]);
});
test("the date order decides which month owns digits between two months", () => {
  const read = (text: string, dateOrder: "dmy" | "mdy") =>
    convert(text, { ...options, dateOrder }).results.map((r) => r.instant);
  expect(read("April 12 May 3pm UTC", "dmy")).toEqual(["2026-05-12T15:00:00Z"]);
  expect(read("April 12 May 5 3pm UTC", "mdy")).toEqual([
    "2026-05-05T15:00:00Z",
  ]);
  for (const word of ["Marketing", "Octopus", "Decision"])
    expect(read(`9 March 26 ${word} call at 3pm UTC`, "dmy")).toEqual([
      "2026-03-09T15:00:00Z",
    ]);
});
test("long runs of dates or numbers convert promptly", () => {
  const days = Array.from({ length: 24 }, (_, i) => i + 1);
  for (const text of [
    `April ${days.join(" ")} | April 12 May 2026 at 3pm UTC`,
    `Closed ${days.map((d) => `${d} April`).join(" ")}; reopen 10 June, 11 June`,
    `${"12 ".repeat(3000)}April 12 May`,
    "10 April, 11 May ".repeat(580),
  ])
    for (const dateOrder of ["dmy", "mdy"] as const) {
      const started = performance.now();
      convert(text, { ...options, dateOrder });
      expect(performance.now() - started).toBeLessThan(2000);
    }
});
describe("overnight ranges do not depend on the device timezone", () => {
  // January and July offsets prove that each device timezone took effect.
  for (const [device, january, july] of [
    ["Pacific/Honolulu", -600, -600],
    ["America/Los_Angeles", -480, -420],
    ["America/New_York", -300, -240],
    ["UTC", 0, 0],
    ["Europe/London", 0, 60],
    ["Asia/Kolkata", 330, 330],
    ["Asia/Tokyo", 540, 540],
    ["Australia/Sydney", 660, 600],
    ["Pacific/Kiritimati", 840, 840],
  ] as const)
    test(device, () => {
      const previous = process.env.TZ;
      try {
        process.env.TZ = device;
        expect(
          ["2027-01-01T00:00:00Z", "2027-07-01T00:00:00Z"].map(
            (instant) => 0 - new Date(instant).getTimezoneOffset(),
          ),
        ).toEqual([january, july]);
        for (const [text, start, end] of [
          [
            "May 14, 2027 11pm-1am UTC",
            "2027-05-14T23:00:00Z",
            "2027-05-15T01:00:00Z",
          ],
          [
            "May 14 11pm-1am UTC",
            "2026-05-14T23:00:00Z",
            "2026-05-15T01:00:00Z",
          ],
          [
            "11pm-1am UTC May 14, 2027",
            "2027-05-14T23:00:00Z",
            "2027-05-15T01:00:00Z",
          ],
          [
            "tomorrow 11pm-1am UTC",
            "2026-04-07T23:00:00Z",
            "2026-04-08T01:00:00Z",
          ],
          [
            "May 14, 2027 11pm-11am UTC",
            "2027-05-14T23:00:00Z",
            "2027-05-15T11:00:00Z",
          ],
          [
            "May 14, 2027 11pm-1am JST",
            "2027-05-14T14:00:00Z",
            "2027-05-14T16:00:00Z",
          ],
          [
            "May 14, 2027 11pm-1am EST",
            "2027-05-15T04:00:00Z",
            "2027-05-15T06:00:00Z",
          ],
          [
            "Dec 31, 2027 10pm-2am UTC",
            "2027-12-31T22:00:00Z",
            "2028-01-01T02:00:00Z",
          ],
          [
            "Feb 28, 2028 11pm-1am UTC",
            "2028-02-28T23:00:00Z",
            "2028-02-29T01:00:00Z",
          ],
          // A same-day range must not gain a day.
          [
            "May 14, 2027 1am-11pm UTC",
            "2027-05-14T01:00:00Z",
            "2027-05-14T23:00:00Z",
          ],
        ]) {
          const { results, warnings } = convert(text, options);
          expect([text, ...results.map((r) => r.instant)]).toEqual([
            text,
            start,
            end,
          ]);
          expect(results.map((r) => r.endpoint)).toEqual(["start", "end"]);
          expect(warnings).toEqual([]);
        }
      } finally {
        if (previous === undefined) delete process.env.TZ;
        else process.env.TZ = previous;
      }
    });
});
test("an impossible date before a clock range leaves the message's other times intact", () => {
  for (const impossible of [
    "Progress 0/5 9am-10am UTC",
    "Log 0000-00-00 09:00-10:00 UTC",
    "2027-00-14 11pm-1am UTC",
    "2027-05-00 9am-10am UTC",
    "May 0, 2027 11pm-1am UTC",
    "Feb 30, 2027 11pm-1am UTC",
  ]) {
    expect(convert(impossible, options).results).toEqual([]);
    expect(
      convert(
        `Meeting May 14, 2027 3pm UTC\n${impossible}`,
        options,
      ).results.map((r) => r.instant),
    ).toEqual(["2027-05-14T15:00:00Z"]);
  }
});
test("reworded timezones quote the message as written, at its own position", () => {
  const text =
    "Kickoff\t3pm (Central European Time), then 6:00 PM (UTC-05:00) Eastern Time (US & Canada).";
  const { results } = convert(text, options);
  expect(results.map((r) => r.original)).toEqual([
    "3pm (Central European Time)",
    "6:00 PM (UTC-05:00) Eastern Time (US & Canada)",
  ]);
  for (const result of results)
    expect(text.indexOf(result.original)).toBe(result.sourceIndex);
});

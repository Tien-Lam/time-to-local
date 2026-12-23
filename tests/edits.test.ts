import { describe, expect, test } from "bun:test";
import { convert } from "../web/src/engine/convert";
import { applyEdits, sourceCivil } from "../web/src/engine/edits";
import { rangePair, resultGroups } from "../web/src/engine/presentation";
import { copyText } from "../web/src/engine/time";
import type { ConversionOptions } from "../web/src/engine/types";

const options: ConversionOptions = {
  now: "2026-04-01T00:00:00Z",
  sourceZone: "Asia/Kathmandu",
  targetZone: "UTC",
  locale: "en-AU",
};
const read = (text: string) => convert(text, options).results;
const instants = (results: ReturnType<typeof read>) =>
  results.map((result) => result.instant);

describe("corrected readings", () => {
  test("convert from the source timezone and keep the parser's results", () => {
    const results = read("April 9, 2026 3pm in Tokyo");
    const before = structuredClone(results);
    const [edited] = applyEdits(results, {
      [results[0].group]: "2026-04-10T16:30:00",
    });
    expect(edited.instant).toBe("2026-04-10T07:30:00Z");
    expect(edited.sourceLabel).toBe(results[0].sourceLabel);
    expect(edited.edited).toEqual({
      civil: "2026-04-10T16:30:00",
      from: "2026-04-09T15:00:00",
    });
    expect(copyText(edited, options)).toContain(
      "Date and time edited: 2026-04-10 16:30:00",
    );
    expect(results).toEqual(before);
    expect(applyEdits(results, {})).toBe(results);
  });

  test("replace the explanations of the old date but keep an assumed timezone", () => {
    const results = read("tomorrow 3pm");
    expect(results[0].assumptions.join()).toContain("Reference date used");
    const [edited] = applyEdits(results, {
      [results[0].group]: "2026-05-02T15:00:00",
    });
    expect(edited.instant).toBe("2026-05-02T09:15:00Z");
    expect(edited.assumptions.join()).not.toContain("Reference date used");
    expect(edited.assumptions.join()).toContain("Source timezone assumed");
  });

  test("drop the numeric date order once the date is chosen", () => {
    const results = read("04/09/2026 3pm UTC");
    expect(results[0].numericDate?.order).toBe("mdy");
    const [edited] = applyEdits(results, {
      [results[0].group]: "2026-09-04T15:00:00",
    });
    expect(edited.instant).toBe("2026-09-04T15:00:00Z");
    expect(edited.numericDate).toBeUndefined();
  });

  test("keep an ambiguous timezone ambiguous", () => {
    const results = read("April 9, 2026 3pm CST");
    const edited = applyEdits(results, {
      [results[0].group]: "2026-04-09T16:00:00",
    });
    expect(instants(edited)).toEqual([
      "2026-04-09T22:00:00Z",
      "2026-04-09T08:00:00Z",
    ]);
    expect(resultGroups(edited)[0].ambiguous).toBe(true);
  });

  test("offer both occurrences of a repeated hour, and settle them again", () => {
    const single = read("April 5, 2026 5am Australia/Sydney");
    const repeated = applyEdits(single, {
      [single[0].group]: "2026-04-05T02:30:00",
    });
    expect(instants(repeated)).toEqual([
      "2026-04-04T15:30:00Z",
      "2026-04-04T16:30:00Z",
    ]);
    expect(repeated.map((result) => result.interpretation)).toEqual([
      "First occurrence (clocks move back)",
      "Second occurrence (clocks move back)",
    ]);
    const fold = read("April 5, 2026 2:30am Australia/Sydney");
    expect(fold).toHaveLength(2);
    const settled = applyEdits(fold, {
      [fold[0].group]: "2026-04-05T05:00:00",
    });
    expect(instants(settled)).toEqual(["2026-04-04T19:00:00Z"]);
    expect(settled[0].interpretation).toBeUndefined();
  });

  test("give a skipped hour no converted time", () => {
    const results = read("October 4, 2026 5am Australia/Sydney");
    const [edited] = applyEdits(results, {
      [results[0].group]: "2026-10-04T02:30:00",
    });
    expect(edited.instant).toBeUndefined();
    expect(edited.dateOnly).toBeUndefined();
    expect(sourceCivil(edited)).toBe("2026-10-04T02:30:00");
  });

  test("move a range's end with its start date until the end is corrected", () => {
    const results = read("April 9, 2026 11pm-1am UTC");
    const [start, end] = results;
    const moved = applyEdits(results, { [start.group]: "2026-04-11T22:00:00" });
    expect(instants(moved)).toEqual([
      "2026-04-11T22:00:00Z",
      "2026-04-12T01:00:00Z",
    ]);
    expect(rangePair(resultGroups(moved)[0])).toBeDefined();
    // Choosing the originally detected end is still the user's choice.
    const both = applyEdits(results, {
      [start.group]: "2026-04-11T22:00:00",
      [end.group]: "2026-04-10T01:00:00",
    });
    expect(instants(both)).toEqual([
      "2026-04-11T22:00:00Z",
      "2026-04-10T01:00:00Z",
    ]);
    // A new start time alone leaves the end where it was read.
    expect(
      instants(applyEdits(results, { [start.group]: "2026-04-09T21:00:00" })),
    ).toEqual(["2026-04-09T21:00:00Z", "2026-04-10T01:00:00Z"]);
  });

  test("correct a date without inventing a time", () => {
    const results = read("April 9, 2026");
    const [edited] = applyEdits(results, { [results[0].group]: "2027-01-02" });
    expect(edited.dateOnly).toBe("2027-01-02");
    expect(edited.instant).toBeUndefined();
  });
});

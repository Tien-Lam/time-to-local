import { describe, expect, test } from "bun:test";
import { convert } from "../web/src/engine/convert";
import { applyEdits, sourceCivil } from "../web/src/engine/edits";
import { resolveZone } from "../web/src/engine/zones";
import {
  assumptionSummary,
  endsBeforeStart,
  rangePair,
  resultGroups,
} from "../web/src/engine/presentation";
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
      [results[0].group]: { date: "2026-04-10", time: "16:30:00" },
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
      [results[0].group]: { date: "2026-05-02", time: "15:00:00" },
    });
    expect(edited.instant).toBe("2026-05-02T09:15:00Z");
    expect(edited.assumptions.join()).not.toContain("Reference date used");
    expect(edited.assumptions.join()).toContain("Source timezone assumed");
  });

  test("stop claiming a date was moved once another is chosen", () => {
    const results = read("April 9, 2026 10pm EST, 3am GMT");
    expect(results[1].assumptions.join()).toContain("Date moved to 2026-04-10");
    const edited = applyEdits(results, {
      [results[1].group]: { date: "2026-04-12" },
    });
    expect(instants(edited)).toEqual([
      "2026-04-10T03:00:00Z",
      "2026-04-12T03:00:00Z",
    ]);
    expect(edited[1].assumptions).toEqual(["Date edited: 2026-04-12"]);
  });

  test("drop the numeric date order once the date is chosen", () => {
    const results = read("04/09/2026 3pm UTC");
    expect(results[0].numericDate?.order).toBe("mdy");
    const [edited] = applyEdits(results, {
      [results[0].group]: { date: "2026-09-04", time: "15:00:00" },
    });
    expect(edited.instant).toBe("2026-09-04T15:00:00Z");
    expect(edited.numericDate).toBeUndefined();
  });

  test("keep an ambiguous timezone ambiguous", () => {
    const results = read("April 9, 2026 3pm CST");
    const edited = applyEdits(results, {
      [results[0].group]: { date: "2026-04-09", time: "16:00:00" },
    });
    expect(instants(edited)).toEqual([
      "2026-04-09T22:00:00Z",
      "2026-04-09T08:00:00Z",
    ]);
    expect(resultGroups(edited)[0].ambiguous).toBe(true);
  });

  test("changing only the time keeps every date alternative and its source", () => {
    const late = { ...options, now: "2026-04-08T18:00:00Z" };
    const results = convert("CST today 3pm", late).results;
    expect(instants(results)).toEqual([
      "2026-04-08T21:00:00Z",
      "2026-04-09T07:00:00Z",
    ]);
    const group = results[0].group;
    const later = applyEdits(results, { [group]: { time: "15:01:00" } });
    expect(instants(later)).toEqual([
      "2026-04-08T21:01:00Z",
      "2026-04-09T07:01:00Z",
    ]);
    expect(later[0].assumptions.join()).toContain("Reference date used");
    expect(later[0].assumptions).toContain("Time edited: 15:01:00");
    const dated = applyEdits(results, { [group]: { date: "2026-04-10" } });
    expect(instants(dated)).toEqual([
      "2026-04-10T21:00:00Z",
      "2026-04-10T07:00:00Z",
    ]);
    const numeric = read("04/09/2026 3pm UTC");
    expect(
      applyEdits(numeric, { [numeric[0].group]: { time: "16:00:00" } })[0]
        .numericDate,
    ).toEqual({ date: "2026-04-09", order: "mdy" });
  });

  test("each alternative end follows its own start to another day", () => {
    const late = { ...options, now: "2026-04-08T18:00:00Z" };
    const moved = (text: string) => {
      const results = convert(text, late).results;
      return instants(
        applyEdits(results, { [results[0].group]: { date: "2026-04-10" } }),
      );
    };
    expect(moved("CST today 3pm to 5pm")).toEqual([
      "2026-04-10T21:00:00Z",
      "2026-04-10T07:00:00Z",
      "2026-04-10T23:00:00Z",
      "2026-04-10T09:00:00Z",
    ]);
    const dated = convert("CST today; 3pm UTC", late).results;
    expect(
      applyEdits(dated, { [dated[0].group]: { date: "2026-04-10" } }).map(
        (result) => result.interpretation,
      ),
    ).toEqual([undefined]);
    // One timezone, but "today" was read in either meaning of CST.
    expect(moved("CST today; 3pm UTC to 5pm UTC")).toEqual([
      "2026-04-10T15:00:00Z",
      "2026-04-10T17:00:00Z",
    ]);
  });

  test("read the same clock in a chosen timezone", () => {
    const results = read("April 9, 2026 3pm");
    const [edited] = applyEdits(results, {
      [results[0].group]: { zone: "Asia/Tokyo" },
    });
    expect(edited.instant).toBe("2026-04-09T06:00:00Z");
    expect(edited.sourceLabel).toBe("Tokyo");
    expect(edited.assumptions).toEqual(["Timezone edited: Tokyo"]);
    const [both] = applyEdits(results, {
      [results[0].group]: { zone: "Asia/Tokyo", time: "16:00:00" },
    });
    expect(both.instant).toBe("2026-04-09T07:00:00Z");
  });

  test("settle an ambiguous timezone, and the day it implied", () => {
    const plain = read("April 9, 2026 3pm CST");
    const chosen = applyEdits(plain, {
      [plain[0].group]: { zone: "Asia/Shanghai" },
    });
    expect(instants(chosen)).toEqual(["2026-04-09T07:00:00Z"]);
    expect(resultGroups(chosen)[0].ambiguous).toBe(false);
    const late = { ...options, now: "2026-04-08T18:00:00Z" };
    const today = convert("CST today 3pm", late).results;
    const zoned = (zone: string) =>
      applyEdits(today, { [today[0].group]: { zone } });
    expect(instants(zoned("Asia/Shanghai"))).toEqual(["2026-04-09T07:00:00Z"]);
    // April is summer time in Chicago, but it is still the US meaning.
    expect(instants(zoned("America/Chicago"))).toEqual([
      "2026-04-08T20:00:00Z",
    ]);
    // London is neither meaning, so either day may still be the right one.
    const london = zoned("Europe/London");
    expect(instants(london)).toEqual([
      "2026-04-08T14:00:00Z",
      "2026-04-09T14:00:00Z",
    ]);
    expect(london.map((result) => result.interpretation)).toEqual([
      "Date context: CST · US Central Standard",
      "Date context: CST · China Standard",
    ]);
    expect(london[0].assumptions).toContain(
      "Date context timezone: CST · US Central Standard",
    );
  });

  test("share a range's new timezone only when the message shared one", () => {
    const moved = (text: string, end?: string) => {
      const results = read(text);
      return instants(
        applyEdits(results, {
          [results[0].group]: { zone: "Asia/Tokyo" },
          ...(end ? { [results.at(-1)!.group]: { zone: end } } : {}),
        }),
      );
    };
    expect(moved("April 9, 2026 9am-11am UTC")).toEqual([
      "2026-04-09T00:00:00Z",
      "2026-04-09T02:00:00Z",
    ]);
    expect(moved("April 9, 2026 9am-11am UTC", "UTC")).toEqual([
      "2026-04-09T00:00:00Z",
      "2026-04-09T11:00:00Z",
    ]);
    expect(moved("April 9, 2026 9am-11am CST")).toEqual([
      "2026-04-09T00:00:00Z",
      "2026-04-09T02:00:00Z",
    ]);
    expect(moved("April 9, 2026 3pm UTC to 5pm JST")).toEqual([
      "2026-04-09T06:00:00Z",
      "2026-04-09T08:00:00Z",
    ]);
  });

  test("pair a range's ends when its date and timezone both change", () => {
    const late = { ...options, now: "2026-04-08T18:00:00Z" };
    const results = convert("CST today 3pm to 5pm", late).results;
    const [start, end] = [results[0].group, results.at(-1)!.group];
    const moved = (edits: Parameters<typeof applyEdits>[1]) =>
      instants(applyEdits(results, edits));
    expect(
      moved({ [start]: { zone: "Asia/Shanghai", date: "2026-04-10" } }),
    ).toEqual(["2026-04-10T07:00:00Z", "2026-04-10T09:00:00Z"]);
    expect(
      moved({ [start]: { zone: "Europe/London", date: "2026-04-10" } }),
    ).toEqual(["2026-04-10T14:00:00Z", "2026-04-10T16:00:00Z"]);
    expect(
      moved({
        [start]: { date: "2026-04-10" },
        [end]: { zone: "Asia/Shanghai" },
      }).at(-1),
    ).toBe("2026-04-10T09:00:00Z");
  });

  test("never move the current instant at the end of a range", () => {
    const late = { ...options, now: "2026-04-08T18:00:00Z" };
    for (const text of ["9am UTC to now UTC", "9am UTC until now"]) {
      const results = convert(text, late).results;
      const edited = applyEdits(results, {
        [results[0].group]: { zone: "Asia/Tokyo", date: "2026-04-07" },
      });
      expect(instants(edited)).toEqual([
        "2026-04-07T00:00:00Z",
        "2026-04-08T18:00:00Z",
      ]);
    }
  });

  test("say which timezone an assumed date came from", () => {
    const results = read("3pm");
    const [edited] = applyEdits(results, {
      [results[0].group]: { zone: "Asia/Tokyo" },
    });
    expect(assumptionSummary(results[0], "en-AU")).toEndWith(
      `in ${results[0].sourceLabel}`,
    );
    expect(assumptionSummary(edited, "en-AU")).toEndWith(
      `in ${results[0].sourceLabel}`,
    );
  });

  test("keep only the notes that are still true after an edit", () => {
    const notes = (
      text: string,
      edit: Parameters<typeof applyEdits>[1][""],
    ) => {
      const results = read(text);
      return applyEdits(results, { [results[0].group]: edit })[0].assumptions;
    };
    const summer = "New York is on EDT on this date, an hour ahead of EST";
    const april = "April 9, 2026 3pm EST";
    expect(read(april)[0].assumptions).toContain(summer);
    expect(notes(april, { time: "16:00:00" })).toContain(summer);
    expect(notes(april, { zone: "Asia/Tokyo" })).toEqual([
      "Timezone edited: Tokyo",
    ]);
    expect(notes(april, { date: "2026-12-09" })).toEqual([
      "Date edited: 2026-12-09",
    ]);
    expect(notes("December 9, 2026 3pm EST", { date: "2026-07-09" })).toEqual([
      "Date edited: 2026-07-09",
      summer,
    ]);
    expect(notes("April 9, 2026 AoE", { time: "17:00:00" })).toEqual([
      "Time edited: 17:00:00",
    ]);
  });

  test("read typed offsets with their written sign", () => {
    expect(resolveZone("UTC+8", "")).toBe("+08:00");
    expect(resolveZone("gmt+8", "")).toBe("+08:00");
    expect(resolveZone("GMT −3:30", "")).toBe("-03:30");
    expect(resolveZone("UTC+", "")).toBeUndefined();
    expect(resolveZone("UTC+99", "")).toBeUndefined();
    expect(resolveZone("UTC-8 to UTC+5", "")).toBeUndefined();
    expect(resolveZone("UTC", "")).toBe("UTC");
  });

  test("mark instants that no timezone can change", () => {
    expect(read("now in Tokyo")[0].exact).toBe(true);
    for (const text of ["in 2 hours", "2 hours ago", "2 hours from now"])
      expect(read(text)[0].exact).toBe(true);
    for (const text of [
      "2 hours before 3pm CST",
      "2h after 3pm EST",
      "15 minutes before 3pm",
      "an hour before midnight EST",
    ])
      expect(read(text)[0].exact).toBeUndefined();
    expect(read("Epoch 1775736000")[0].exact).toBe(true);
    expect(read("April 9, 2026 3pm UTC")[0].exact).toBeUndefined();
  });

  test("offer both occurrences of a repeated hour, and settle them again", () => {
    const single = read("April 5, 2026 5am Australia/Sydney");
    const repeated = applyEdits(single, {
      [single[0].group]: { date: "2026-04-05", time: "02:30:00" },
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
      [fold[0].group]: { date: "2026-04-05", time: "05:00:00" },
    });
    expect(instants(settled)).toEqual(["2026-04-04T19:00:00Z"]);
    expect(settled[0].interpretation).toBeUndefined();
  });

  test("give a skipped hour no converted time", () => {
    const results = read("October 4, 2026 5am Australia/Sydney");
    const [edited] = applyEdits(results, {
      [results[0].group]: { date: "2026-10-04", time: "02:30:00" },
    });
    expect(edited.instant).toBeUndefined();
    expect(edited.dateOnly).toBeUndefined();
    expect(sourceCivil(edited)).toBe("2026-10-04T02:30:00");
  });

  test("move a range's end with its start date until the end is corrected", () => {
    const results = read("April 9, 2026 11pm-1am UTC");
    const [start, end] = results;
    const moved = applyEdits(results, {
      [start.group]: { date: "2026-04-11", time: "22:00:00" },
    });
    expect(instants(moved)).toEqual([
      "2026-04-11T22:00:00Z",
      "2026-04-12T01:00:00Z",
    ]);
    expect(rangePair(resultGroups(moved)[0])).toBeDefined();
    // Choosing the originally detected end is still the user's choice.
    const both = applyEdits(results, {
      [start.group]: { date: "2026-04-11", time: "22:00:00" },
      [end.group]: { date: "2026-04-10", time: "01:00:00" },
    });
    expect(instants(both)).toEqual([
      "2026-04-11T22:00:00Z",
      "2026-04-10T01:00:00Z",
    ]);
    // A new start time alone leaves the end where it was read.
    expect(
      instants(
        applyEdits(results, {
          [start.group]: { date: "2026-04-09", time: "21:00:00" },
        }),
      ),
    ).toEqual(["2026-04-09T21:00:00Z", "2026-04-10T01:00:00Z"]);
  });

  test("notice a range that ends before it starts, even when ambiguous", () => {
    for (const zone of ["UTC", "CST"]) {
      const results = read(`April 9, 2026 9am-11am ${zone}`);
      const edited = (time: string) =>
        endsBeforeStart(
          resultGroups(
            applyEdits(results, { [results[0].group]: { time } }),
          )[0],
        );
      expect(edited("13:00:00")).toBe(true);
      expect(edited("10:00:00")).toBe(false);
    }
  });

  test("correct a date without inventing a time", () => {
    const results = read("April 9, 2026");
    const [edited] = applyEdits(results, {
      [results[0].group]: { date: "2027-01-02" },
    });
    expect(edited.dateOnly).toBe("2027-01-02");
    expect(edited.instant).toBeUndefined();
  });
});

test("an edited hour is no longer read as am or pm", () => {
  const results = read("8-11 EST");
  const start = results.find(({ endpoint }) => endpoint === "start")!;
  const edited = applyEdits(results, { [start.group]: { time: "22:00:00" } });
  const [only, ...others] = edited.filter(({ group }) => group === start.group);
  expect(others).toEqual([]);
  expect(only.instant).toBe("2026-04-01T03:00:00Z");
  expect(only.interpretation).toBeUndefined();
});

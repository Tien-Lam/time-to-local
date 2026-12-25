import { expect, type Page } from "@playwright/test";
import { readdir } from "node:fs/promises";
import fixtures from "../tests/fixtures/temporal.json";
export async function verifyProductionFixtures(page: Page) {
  const asset = (await readdir("dist/assets")).find((name) =>
    /^worker-.*\.js$/.test(name),
  )!;
  const outputs = await page.evaluate(
    async ({ asset, fixtures }) => {
      const worker = new Worker(`/assets/${asset}`, { type: "module" }),
        outputs: any[] = [];
      try {
        for (let i = 0; i < fixtures.length; i++) {
          const f = fixtures[i];
          const response = await new Promise<any>((resolve, reject) => {
            worker.onmessage = (e) => resolve(e.data);
            worker.onerror = reject;
            worker.postMessage({
              id: i,
              text: f.text,
              options: {
                now: "2026-04-06T12:00:00Z",
                sourceZone: "UTC",
                targetZone: "Australia/Sydney",
                locale: "en-AU",
                hourCycle: "24",
                dateOrder: "mdy",
                ...f,
              },
            });
          });
          outputs.push(response);
        }
        return outputs;
      } finally {
        worker.terminate();
      }
    },
    { asset, fixtures },
  );
  // One comparison for all of them. Playwright records every expect() as a step,
  // and thousands of those took longer than the conversions.
  const actual: Record<string, unknown>[] = [];
  const expected: Record<string, unknown>[] = [];
  fixtures.forEach((f, i) => {
    const { error, conversion } = outputs[i];
    const results: any[] = conversion?.results ?? [];
    const got: Record<string, unknown> = { name: f.name, error };
    const want: Record<string, unknown> = { name: f.name, error: undefined };
    const compare = (key: string, value: unknown, wanted: unknown) => {
      got[key] = value;
      want[key] = wanted;
    };
    /** The whole text stands in the difference when it lacks the part. */
    const contains = (key: string, text: string, part: string) =>
      compare(key, text.includes(part) ? part : text, part);
    compare(
      "instants",
      results.flatMap((r) => (r.instant ? [r.instant] : [])),
      f.instants,
    );
    compare(
      "dates",
      results.flatMap((r) => (r.dateOnly ? [r.dateOnly] : [])),
      ("dates" in f ? f.dates : []) || [],
    );
    if ("endpoints" in f)
      compare(
        "endpoints",
        results.map((r) => String(r.endpoint)),
        f.endpoints,
      );
    if ("sourceIndices" in f)
      compare(
        "sourceIndices",
        results.map((r) => r.sourceIndex),
        f.sourceIndices,
      );
    if ("originals" in f)
      compare(
        "originals",
        results.map((r) => r.original),
        f.originals,
      );
    if ("assumptions" in f)
      compare(
        "assumptions",
        results.map((r) => r.assumptions),
        f.assumptions,
      );
    if ("sourceZones" in f)
      compare(
        "sourceZones",
        results.map((r) => r.sourceZone),
        f.sourceZones,
      );
    if (f.rangeIds !== undefined)
      compare(
        "rangeIds",
        results.map((r) => r.rangeId),
        f.rangeIds.map((id: string | null) => id ?? undefined),
      );
    if (f.interpretations !== undefined)
      compare(
        "interpretations",
        results.map((r) => r.interpretation),
        f.interpretations.map((value: string | null) => value ?? undefined),
      );
    if ("assumption" in f)
      contains(
        "assumption",
        results.flatMap((r) => r.assumptions).join("\n"),
        f.assumption!,
      );
    if ("occurrences" in f)
      compare("occurrences", results[0]?.occurrences, f.occurrences);
    const warnings: string[] = conversion?.warnings ?? [];
    if ("warning" in f) contains("warnings", warnings.join("\n"), f.warning!);
    else compare("warnings", warnings, []);
    actual.push(got);
    expected.push(want);
  });
  expect(actual).toEqual(expected);
}

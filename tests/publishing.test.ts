import { test, expect } from "bun:test";
import {
  trustedRun,
  safeArchive,
  releaseMatches,
} from "../scripts/reuse-site-artifact";
test("publication reuse requires a trusted complete PR verification and exact tree", () => {
  const run = {
    id: 1,
    workflow_id: 2,
    path: ".github/workflows/web.yml",
    event: "pull_request",
    status: "completed",
    conclusion: "success",
    head_sha: "a".repeat(40),
    head_repository: { id: 3 },
  };
  const job = (name: string, steps: string[]) => ({
    name,
    conclusion: "success",
    steps: steps.map((step) => ({ name: step, conclusion: "success" })),
  });
  const browserSteps = ["Extract the root build", "Run bun run test:browser"];
  const jobs = [
    job("build", [
      "Run bun run format:check",
      "Unit tests and production build",
      "Verify the standalone conversion corpus audit",
      "Verify the browser suite is not empty",
      "Upload the root build for browser verification",
      "Verify repository-subpath deployment",
    ]),
    job("browser (1/3)", browserSteps),
    job("browser (2/3)", browserSteps),
    job("browser (3/3)", browserSteps),
    job("web", [
      "Require the build and every browser shard",
      "Download the verified root build",
      "Upload the verified static build",
    ]),
  ];
  expect(trustedRun(run, 3, 2, jobs)).toBe(true);
  for (const patch of [
    { head_repository: { id: 4 } },
    { workflow_id: 5 },
    { event: "push" },
    { conclusion: "failure" },
    { path: ".github/workflows/other.yml" },
  ])
    expect(trustedRun({ ...run, ...patch }, 3, 2, jobs)).toBe(false);
  // A successful workflow record does not make deferred verification trusted.
  expect(
    trustedRun(run, 3, 2, [
      { name: "web-deferred", conclusion: "skipped", steps: [] },
    ]),
  ).toBe(false);
  // An ordinary PR run skips Firefox and WebKit, so it cannot be published.
  expect(
    trustedRun(
      run,
      3,
      2,
      jobs.map((item) => ({
        ...item,
        name: item.name.replace("browser (", "browser-chromium ("),
      })),
    ),
  ).toBe(false);
  // Every job and every one of its steps must have run and passed.
  for (const [index, current] of jobs.entries()) {
    const replaced = (patch: Partial<typeof current>) =>
      jobs.map((item, i) => (i === index ? { ...item, ...patch } : item));
    expect(
      trustedRun(
        run,
        3,
        2,
        jobs.filter((_, i) => i !== index),
      ),
    ).toBe(false);
    expect(trustedRun(run, 3, 2, replaced({ name: "web-deferred" }))).toBe(
      false,
    );
    expect(trustedRun(run, 3, 2, replaced({ conclusion: "skipped" }))).toBe(
      false,
    );
    for (const stepIndex of current.steps.keys()) {
      expect(
        trustedRun(
          run,
          3,
          2,
          replaced({ steps: current.steps.filter((_, i) => i !== stepIndex) }),
        ),
      ).toBe(false);
      expect(
        trustedRun(
          run,
          3,
          2,
          replaced({
            steps: current.steps.map((step, i) =>
              i === stepIndex ? { ...step, conclusion: "skipped" } : step,
            ),
          }),
        ),
      ).toBe(false);
    }
  }
  const release = { sourceCommit: "a".repeat(40), base: "/" };
  expect(releaseMatches(release, "b".repeat(40), "b".repeat(40))).toBe(true);
  expect(releaseMatches(release, "c".repeat(40), "b".repeat(40))).toBe(false);
  expect(
    releaseMatches(
      { ...release, base: "/ChronoShift/" },
      "b".repeat(40),
      "b".repeat(40),
    ),
  ).toBe(false);
  expect(
    safeArchive(
      ["./", "./index.html"],
      ["drwxr-xr-x root/root ./", "-rw-r--r-- root/root ./index.html"],
    ),
  ).toBe(true);
  for (const path of [
    "/absolute",
    "./../escape",
    "./assets/../../escape",
    "./back\\slash",
  ])
    expect(safeArchive([path], ["-rw-r--r-- root/root file"])).toBe(false);
  expect(safeArchive(["./link"], ["lrwxrwxrwx root/root link"])).toBe(false);
});

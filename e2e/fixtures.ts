import { test as base, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import type { BrowserContext, Locator } from "@playwright/test";
type Origin = { url: string; stop: () => Promise<void> };
export const test = base.extend<{
  origin: Origin | undefined;
  isolatedOrigin: boolean;
}>({
  isolatedOrigin: [false, { option: true }],
  // Playwright 1.63's WebKit offline flag rejects even literal SW responses:
  // https://github.com/microsoft/playwright/issues/42775
  // Stop a dedicated origin instead, and prove uncached network access fails.
  origin: async ({ browserName, isolatedOrigin }, use) => {
    if (browserName !== "webkit" && !isolatedOrigin) {
      await use(undefined);
      return;
    }
    const child = spawn("bun", ["scripts/serve-web.ts"], {
      env: { ...process.env, PORT: "0", CHRONOSHIFT_TEST_SERVER: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stopped = false;
    const stop = async () => {
      if (stopped) return;
      stopped = true;
      const done = new Promise<void>((resolve) =>
        child.once("close", () => resolve()),
      );
      child.kill("SIGTERM");
      await done;
    };
    try {
      const url = await new Promise<string>((resolve, reject) => {
        let output = "";
        child.stdout.on("data", (chunk) => {
          output += chunk;
          const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
          if (match) resolve(match[0]);
        });
        child.once("error", reject);
        child.once("exit", (code) => {
          if (code) reject(new Error(`Preview exited: ${code}`));
        });
      });
      await use({ url, stop });
    } finally {
      await stop();
    }
  },
  baseURL: async ({ origin }, use) =>
    use(
      origin?.url ||
        `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT || "4173"}`,
    ),
});
/**
 * Bring a control into view and return its box once it stays put. Late layout
 * would move it from under a raw press, and a late scroll closes open lists.
 */
export async function stillBox(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  await control.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        let last = "";
        let frames = 0;
        const check = () => {
          const { x, y, width, height } = element.getBoundingClientRect();
          const box = [x, y, width, height].join();
          frames = box === last ? frames + 1 : 0;
          last = box;
          if (frames < 5) requestAnimationFrame(check);
          else resolve();
        };
        check();
      }),
  );
  return (await control.boundingBox())!;
}
export async function disconnect(
  context: BrowserContext,
  origin: Origin | undefined,
) {
  if (origin) {
    await origin.stop();
    await expect(
      context.request.get(origin.url + "uncached", { timeout: 2000 }),
    ).rejects.toThrow();
  } else await context.setOffline(true);
}
export async function publishRelease(
  context: BrowserContext,
  url: string,
  version: string,
) {
  expect(
    (
      await context.request.post(new URL("__test-release", url).href, {
        data: version,
      })
    ).status(),
  ).toBe(204);
}
export { expect };

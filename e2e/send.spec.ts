import { test, expect } from "./fixtures";

const message = "April 9, 2026 3pm UTC";

test("Send takes the submit corner and never pastes, clears or edits the message", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        readText: () => {
          (window as any).pasteReads = ((window as any).pasteReads || 0) + 1;
          return Promise.resolve("replaced");
        },
      },
    });
  });
  await page.goto("/");
  const input = page.locator("#message");
  const send = page.getByRole("button", { name: "Send", exact: true });
  const paste = page.getByRole("button", { name: "Paste", exact: true });

  // Nothing to send yet: start typing instead.
  await send.click();
  await expect(input).toBeFocused();
  const pasteBefore = await paste.boundingBox();

  await input.fill(message);
  const clear = page.getByRole("button", { name: "Clear", exact: true });
  await expect(clear).toBeVisible();
  // Clear appearing must not move Paste from under a finger.
  expect(await paste.boundingBox()).toEqual(pasteBefore);
  const field = (await input.boundingBox())!;
  for (const control of [paste, clear]) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y + box.height / 2).toBeLessThan(field.y);
  }
  const box = (await send.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.y).toBeGreaterThanOrEqual(field.y + field.height);
  expect(box.x + box.width / 2).toBeGreaterThan(field.x + field.width / 2);

  await send.click();
  await expect(input).toHaveValue(message);
  // Leaving the field closes a touch keyboard.
  await expect(page.locator("#input-title")).toBeFocused();
  await expect(page.locator(".result")).toHaveCount(1);
  await expect(page.locator(".hero-time")).toBeInViewport();
  expect(await page.evaluate(() => (window as any).pasteReads)).toBeUndefined();
});

test("Send brings a result below the fold into view", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 360 });
  await page.goto("/");
  await page.locator("#message").fill(message);
  await expect(page.locator(".result")).toHaveCount(1);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(page.locator(".hero-time")).not.toBeInViewport();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  // The converted time stands in the message itself, which takes its place.
  await expect(page.locator(".rewritten mark")).toBeInViewport({ ratio: 1 });
});

test("Ctrl or Command with Enter sends, and Enter alone starts a new line", async ({
  page,
}) => {
  await page.goto("/");
  const input = page.locator("#message");
  await input.fill(message);
  await input.press("Enter");
  await expect(input).toHaveValue(`${message}\n`);
  await expect(input).toBeFocused();
  await input.press("ControlOrMeta+Enter");
  await expect(input).toHaveValue(`${message}\n`);
  await expect(page.locator("#input-title")).toBeFocused();
  await expect(page.locator(".result")).toHaveCount(1);
});

test("Send tries again after conversion could not start", async ({ page }) => {
  await page.addInitScript(() => {
    const Native = window.Worker;
    (window as any).failWorker = true;
    window.Worker = class extends Native {
      constructor(url: string | URL, options?: WorkerOptions) {
        if ((window as any).failWorker) throw new Error("Injected failure");
        super(url, options);
      }
    };
  });
  await page.goto("/");
  await page.locator("#message").fill(message);
  await expect(page.getByRole("alert")).toContainText("could not start");
  await page.evaluate(() => ((window as any).failWorker = false));
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".result")).toHaveCount(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

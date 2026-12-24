import { test, expect, stillBox } from "./fixtures";
import { choose, enterZone, segment } from "./choices";

test("a phone shows the answer first and links to the settings below it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    localStorage.setItem(
      "chronoshift.preferences.v1",
      JSON.stringify({ target: "UTC" }),
    );
  });
  await page.goto("/");
  const input = page.getByLabel("Message with a date or time");
  const shortcut = page.getByRole("button", { name: "Settings" });
  const options = page.getByRole("button", { name: /More options/ });
  await expect(shortcut).toHaveCount(0);
  await expect(options).toHaveAttribute("aria-expanded", "false");
  const message = "April 9, 2026 3:15:30pm in Tokyo";
  await input.fill(message);
  await expect(page.locator(".hero-time")).toHaveText(/6:15:30 am/i);
  await expect(input).toBeFocused();
  // The converted time needs no scrolling, even on a small phone.
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator(".hero-time")).toBeInViewport({ ratio: 1 });
  expect((await shortcut.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await shortcut.click();
  await expect(page.locator("#settings-title")).toBeFocused();
  await expect(page.locator("#target-zone")).toBeInViewport();
  await expect(page.locator("#date-order")).toBeInViewport();
  await expect(page.locator("#time-format")).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(page.locator("#target-zone")).toBeFocused();
  await expect(input).toHaveValue(message);
  await input.fill("no time in this message");
  await expect(page.getByRole("alert")).toContainText("No time found");
  await expect(page.getByRole("alert")).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 720 });
  await input.fill(message);
  await expect(page.locator(".hero-time")).toHaveText(/6:15:30 am/i);
  await expect(shortcut).toBeHidden();
});

test("settings below the results stay put while a change is worked out", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page
    .getByLabel("Message with a date or time")
    .fill("04/09/2026 3pm UTC\n04/10/2026 3pm UTC\n04/11/2026 3pm UTC");
  await expect(page.locator(".hero-time")).toHaveCount(3);
  await page.getByRole("button", { name: "Settings" }).click();
  // WebKit can report the press before the page has scrolled.
  await expect(page.locator("#date-order")).toBeInViewport({ ratio: 1 });
  await stillBox(page.locator("#date-order"));
  const positions = await page.evaluate(async () => {
    const choice = document.querySelector<HTMLInputElement>(
      '#date-order input[value="dmy"]',
    )!;
    const seen: number[] = [choice.getBoundingClientRect().y];
    choice.click();
    // Longer than the pause before converting, so every state is sampled.
    for (const end = performance.now() + 900; performance.now() < end;) {
      await new Promise(requestAnimationFrame);
      seen.push(choice.getBoundingClientRect().y);
    }
    return seen;
  });
  await expect(page.locator(".numeric-interpretation").first()).toContainText(
    "Read as day/month",
  );
  for (const y of positions)
    expect(Math.abs(y - positions[0])).toBeLessThanOrEqual(1);
  // A timezone being typed has no result either.
  const target = page.locator("#target-zone");
  await target.click();
  const before = (await target.boundingBox())!.y;
  await target.pressSequentially("Tok");
  await expect(page.locator(".result")).toHaveCount(0);
  expect(Math.abs((await target.boundingBox())!.y - before)).toBeLessThan(2);
});

test("reflows across cover screens, phones, tablets and desktops without losing work", async ({
  page,
}) => {
  await page.goto("/");
  await enterZone(page, "Pacific/Chatham");
  const message = "April 9, 2026 3:15:30pm in Tokyo";
  await page.getByLabel("Message with a date or time").fill(message);
  await expect(page.locator(".hero-time")).toBeVisible();
  const result = await page.locator(".hero-time").innerText();
  await page.getByRole("button", { name: /More options/ }).click();
  for (const [width, height] of [
    [280, 653],
    [320, 568],
    [390, 844],
    [740, 360],
    [673, 841],
    [820, 1180],
    [884, 1104],
    [1280, 720],
    [1920, 1080],
    [640, 360],
  ]) {
    await test.step(`${width} × ${height}`, async () => {
      await page.setViewportSize({ width, height });
      await expect(page.getByLabel("Message with a date or time")).toHaveValue(
        message,
      );
      await expect(page.locator(".hero-time")).toHaveText(result);
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        )
        .toBe(true);
      const input = await page.locator(".input-panel").boundingBox();
      const output = await page.locator(".result-panel").boundingBox();
      expect(input).not.toBeNull();
      expect(output).not.toBeNull();
      if (width <= 740)
        expect(output!.y).toBeGreaterThanOrEqual(input!.y + input!.height - 1);
      if (width >= 820)
        expect(output!.x).toBeGreaterThanOrEqual(input!.x + input!.width - 1);
      await page
        .getByRole("button", { name: /^Copy / })
        .scrollIntoViewIfNeeded();
      await expect(page.getByRole("button", { name: /^Copy / })).toBeVisible();
    });
  }
  await enterZone(page, "UTC");
  await expect(page.locator(".hero-time")).toHaveText(/6:15:30 am/i);
  await page.getByRole("button", { name: /More options/ }).click();
  await choose(page, "Appearance", "command-light");
  for (const width of [280, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByLabel("Message with a date or time")).toHaveValue(
      message,
    );
    await expect(page.locator(".hero-time")).toHaveText(/6:15:30 am/i);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const input = await page.locator(".input-panel").boundingBox();
    const output = await page.locator(".result-panel").boundingBox();
    if (width < 820)
      expect(output!.y).toBeGreaterThanOrEqual(input!.y + input!.height - 1);
    else expect(output!.x).toBeGreaterThanOrEqual(input!.x + input!.width - 1);
    if (width === 390) {
      expect((await page.locator(".hero-time").boundingBox())!.y).toBeLessThan(
        844,
      );
    }
  }
});

test("touch-sized controls and keyboard navigation remain usable in a short viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 360 });
  await page.goto("/");
  await page
    .getByLabel("Message with a date or time")
    .fill("April 9, 2026 3pm UTC");
  await expect(page.locator(".hero-time")).toBeVisible();
  for (const locator of [
    page.getByLabel("Convert to"),
    page.getByLabel("Message with a date or time"),
    page.getByRole("button", { name: /^Copy / }),
  ]) {
    await locator.scrollIntoViewIfNeeded();
    await expect(locator).toBeVisible();
    const bounds = await locator.boundingBox();
    expect(bounds!.height).toBeGreaterThanOrEqual(44);
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(321);
  }
  await page.getByRole("button", { name: "Keep Time to Local handy" }).click();
  await expect(
    page.getByRole("heading", { name: "Use it anytime" }),
  ).toBeVisible();
});

test("a message typed over an invalid timezone gets a link to fix it and no old gap", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const input = page.getByLabel("Message with a date or time");
  await input.fill(
    "April 9, 2026 3pm UTC\nApril 10, 2026 3pm UTC\nApril 11, 2026 3pm UTC",
  );
  await expect(page.locator(".hero-time")).toHaveCount(3);
  const panel = page.locator(".result-panel");
  const full = (await panel.boundingBox())!.height;
  await enterZone(page, "Nowhere");
  await expect(page.locator(".result")).toHaveCount(0);
  await input.fill("April 12, 2026 3pm UTC");
  await expect
    .poll(async () => (await panel.boundingBox())!.height)
    .toBeLessThan(full - 100);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.locator("#target-zone")).toBeInViewport();
});

test("typing does not move the page under the message or the date field", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  // Not every browser corrects a shift by itself.
  await page.evaluate(() =>
    document.body.style.setProperty("overflow-anchor", "none"),
  );
  const watch = (selector: string) =>
    page.evaluate((selector) => {
      const element = document.querySelector(selector)!;
      const state = { seen: [] as number[], done: false };
      Object.assign(window, { watched: state });
      (function sample() {
        state.seen.push(element.getBoundingClientRect().y);
        if (!state.done) requestAnimationFrame(sample);
      })();
    }, selector);
  const travel = () =>
    page.evaluate(() => {
      const { watched } = window as unknown as {
        watched: { seen: number[]; done: boolean };
      };
      watched.done = true;
      return Math.max(...watched.seen) - Math.min(...watched.seen);
    });
  const input = page.getByLabel("Message with a date or time");
  const status = page.locator(".result-panel");
  await input.fill("Dinner tomorrow 3pm UTC");
  await expect(page.locator(".hero-time")).toBeVisible();
  await input.evaluate((node) => {
    scrollTo(0, 150);
    node.focus({ preventScroll: true });
  });
  await watch("#message");
  for (const letter of " ok") {
    await page.keyboard.type(letter);
    await expect(status).toHaveAttribute("aria-busy", "true");
    await expect(status).toHaveAttribute("aria-busy", "false");
  }
  expect(await travel()).toBeLessThan(2);

  await input.fill("tomorrow 3pm UTC\ntomorrow 4pm UTC\ntomorrow 5pm UTC");
  await expect(page.locator(".hero-time")).toHaveCount(3);
  await page.getByRole("button", { name: /More options/ }).click();
  const day = page.locator(
    '#reference-date [data-type="day"][role="spinbutton"]',
  );
  await day.click();
  await watch("#reference-date");
  await day.press("4");
  // An unfinished date has no result.
  await expect(page.locator(".result")).toHaveCount(0);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  expect(await travel()).toBeLessThan(2);
});

test("a message without a time does not bring back an older height", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const input = page.getByLabel("Message with a date or time");
  await input.fill(
    "April 9, 2026 3pm UTC\nApril 10, 2026 3pm UTC\nApril 11, 2026 3pm UTC",
  );
  await expect(page.locator(".hero-time")).toHaveCount(3);
  await input.fill("no time in this message");
  await expect(page.getByRole("alert")).toContainText("No time found");
  const panel = page.locator(".result-panel");
  await segment(page, "Date order", "dmy").click();
  await expect(panel).toHaveAttribute("aria-busy", "true");
  expect((await panel.boundingBox())!.height).toBeLessThan(300);
});

test("changing a setting keeps unfolded details open", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const input = page.getByLabel("Message with a date or time");
  await input.fill("04/09/2026 3pm UTC");
  const details = page.locator(".provenance").first();
  await details.locator("summary").click();
  await expect(details).toHaveAttribute("open", "");
  const choice = segment(page, "Date order", "dmy");
  await choice.scrollIntoViewIfNeeded();
  const before = (await choice.boundingBox())!.y;
  await choice.click();
  await expect(page.locator(".numeric-interpretation")).toContainText(
    "Read as day/month",
  );
  await expect(details).toHaveAttribute("open", "");
  expect(Math.abs((await choice.boundingBox())!.y - before)).toBeLessThan(2);
  await input.fill("04/09/2026 4pm UTC");
  await expect(page.locator(".hero-time")).toBeVisible();
  await expect(details).not.toHaveAttribute("open");
});

for (const design of ["command", "aqua"])
  for (const width of [280, 390, 1280])
    test(`the switches stay readable with large text: ${design} ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (design) =>
          localStorage.setItem(
            "chronoshift.preferences.v1",
            JSON.stringify({ design }),
          ),
        design,
      );
      await page.goto("/");
      for (const size of [16, 24, 32]) {
        const crowded = await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
          const problems: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth)
            problems.push("page scrolls sideways");
          for (const id of ["date-order", "time-format"]) {
            const labels = document
              .getElementById(id)!
              .querySelectorAll<HTMLElement>("label");
            for (const label of labels) {
              const box = label.getBoundingClientRect();
              const text = document.createRange();
              text.selectNodeContents(label);
              const ink = text.getBoundingClientRect();
              if (ink.left < box.left - 1 || ink.right > box.right + 1)
                problems.push(`${label.textContent} leaves its button`);
            }
          }
          return problems;
        }, size);
        expect(crowded, `${size}px text`).toEqual([]);
      }
    });

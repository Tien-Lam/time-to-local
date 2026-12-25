import { test, expect, disconnect } from "./fixtures";
import { choose, enterZone, segment, openHelp, openDetails } from "./choices";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "chronoshift.preferences.v1",
      JSON.stringify({ target: "UTC", hourCycle: "24" }),
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          (window as any).__uxCopied = value;
        },
      },
    });
  });
});

test("reference summaries name date-heading zones while clock sources stay independent", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-04-06T22:00:00Z"));
  await page.goto("/");
  const input = page.getByLabel("Message with a date or time");
  await input.fill("JST today; UTC noon");
  await expect(page.locator(".hero-time")).toHaveText("12:00");
  await expect(page.locator(".source-label")).toHaveText("UTC");
  await expect(page.locator(".reference-summary")).toContainText(
    "Reference: Tue, 7 Apr 2026 in JST",
  );
  await input.fill("JST tomorrow noon to UTC midnight");
  await expect(page.locator(".hero-time")).toHaveText(["03:00", "00:00"]);
  await expect(page.locator(".source-label")).toHaveText(["JST", "UTC"]);
  // Both ends count from the same date, so it is said once.
  await expect(page.locator(".reference-summary p")).toHaveText([
    "Reference: Tue, 7 Apr 2026 in JST",
  ]);
  await input.fill("CST today; UTC noon");
  await expect(page.locator(".reference-summary p")).toHaveText([
    /Reference: Mon, 6 Apr 2026 in CST · US Central Standard/,
    /Reference: Tue, 7 Apr 2026 in CST · China Standard/,
  ]);
  await expect(page.locator(".source-label")).toHaveText(["UTC", "UTC"]);
});

test("ambiguity precedes every result and copy action at desktop and narrow widths", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByLabel("Message with a date or time")
    .fill("April 9, 2026 3pm CST");
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator(".live-indicator")).toHaveText(
      "1 time · choose an interpretation",
    );
    await expect(page.locator(".hero-time")).toHaveText(["21:00", "07:00"]);
    const bounds = await page.locator(".workspace").evaluate((workspace) => {
      const group = workspace.querySelector(".result-group")!;
      const warning = workspace
        .querySelector(".reading-question")!
        .getBoundingClientRect();
      return {
        bottom: warning.bottom,
        targets: [...group.querySelectorAll(".hero-time,button")].map(
          (node) => node.getBoundingClientRect().top,
        ),
      };
    });
    for (const top of bounds.targets)
      expect(top).toBeGreaterThanOrEqual(bounds.bottom);
    const first = page
      .locator(".result")
      .first()
      .getByRole("button", { name: /^Copy / });
    await expect(first).toHaveAccessibleName(/US Central Standard.*UTC-06:00/);
    await first.click();
    expect(await page.evaluate(() => (window as any).__uxCopied)).toContain(
      "US Central Standard",
    );
  }
});

test("numeric interpretation has a working contextual correction without changing the draft", async ({
  page,
}) => {
  await page.goto("/");
  await choose(page, "Date order", "mdy");
  const input = page.getByLabel("Message with a date or time");
  await input.fill("04/09/2026 3pm UTC");
  await expect(page.locator(".numeric-interpretation")).toContainText(
    "Read as month/day",
  );
  await page
    .getByRole("button", { name: "Change date order", exact: true })
    .click();
  await expect(segment(page, "Date order", "mdy")).toBeFocused();
  // A mouse press gives no focus ring, so the switch is pointed out instead.
  const chosen = page.locator("#date-order input:checked + .segment-face");
  await expect(chosen).toHaveCSS("outline-style", "solid");
  await expect(
    page.getByRole("button", { name: /More options/ }),
  ).toHaveAttribute("aria-expanded", "false");
  await choose(page, "Date order", "dmy");
  await expect(page.locator("#date-order")).not.toHaveAttribute(
    "data-highlighted",
  );
  await expect(page.locator(".numeric-interpretation")).toContainText(
    "Read as day/month",
  );
  await expect(input).toHaveValue("04/09/2026 3pm UTC");
  await expect(page.locator(".result-date")).toContainText(/4 Sep(?:t)? 2026/);

  // An equivalent spelled-out mention must not hide a numeric assumption.
  await choose(page, "Date order", "mdy");
  await input.fill("April 9, 2026 3pm UTC\n04/09/2026 3pm UTC");
  await expect(page.locator(".numeric-interpretation")).toContainText(
    "Read as month/day",
  );
  await expect(page.locator(".result")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Change date order", exact: true })
    .click();
  await choose(page, "Date order", "dmy");
  await expect(page.locator(".result")).toHaveCount(2);
  await expect(page.locator(".numeric-interpretation")).toContainText(
    "Read as day/month",
  );
});

test("keyboard disclosure controls identify their actual preference panels", async ({
  page,
}) => {
  await page.goto("/");
  await openHelp(page);
  for (const name of [/More options/, "Support diagnostics"]) {
    const trigger = page.getByRole("button", { name });
    await trigger.press("Enter");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const panelId = await trigger.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    const panel = page.locator(`[id="${panelId}"]`);
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute(
      "aria-labelledby",
      (await trigger.getAttribute("id"))!,
    );
    await trigger.press("Enter");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  }
});

test("DST error and source-picker alternatives guide deliberate recovery", async ({
  page,
}) => {
  await page.goto("/");
  const input = page.getByLabel("Message with a date or time");
  await input.fill("March 8, 2026 2:30am in New York");
  await expect(page.locator(".live-indicator")).toHaveText("Check time");
  await expect(page.getByRole("alert")).toContainText(
    "Edit the time or timezone in your message.",
  );
  await page.getByRole("button", { name: /More options/ }).click();
  await enterZone(page, "Asia/Tokyo", "Source timezone");
  await expect(page.getByRole("alert")).toContainText("New York");
  await input.fill("March 8, 2026 3:30am in New York");
  await expect(page.locator(".hero-time")).toHaveText("07:30");
  await input.fill("April 9, 2026 3pm");
  const source = page.getByLabel("Source timezone", { exact: true });
  // Reach the visible field before opening suggestions. Synthetic fill on an
  // offscreen field can open its popup before delayed focus scrolling, which
  // intentionally dismisses the popup through React Aria's scroll owner.
  await source.scrollIntoViewIfNeeded();
  await source.click();
  await source.fill("CST");
  await expect(source).toHaveAttribute("aria-expanded", "true");
  await expect(source).toHaveAttribute("aria-controls", /.+/);
  const list = page.locator(
    `[id="${await source.getAttribute("aria-controls")}"]`,
  );
  await expect(list.getByRole("option")).toHaveText([
    "UTC-06:00CST: US Central Standard",
    "UTC+08:00CST: China Standard",
    "Central TimeAmerica/Chicago",
  ]);
  await list.getByRole("option", { name: "UTC-06:00", exact: true }).click();
  await expect(page.locator(".hero-time")).toHaveText("21:00");
});

test("grouped ranges copy dates and timezone with offline conversion and resize preservation", async ({
  page,
  context,
  origin,
}) => {
  await page.goto("/");
  await expect(page.locator('main[data-offline-ready="true"]')).toBeVisible();
  await disconnect(context, origin);
  const input = page.getByLabel("Message with a date or time");
  await input.fill("April 9, 2026 11pm-1am UTC");
  await expect(page.locator(".live-indicator")).toHaveText("1 range converted");
  await expect(page.locator(".result-group")).toHaveCount(1);
  await page.getByRole("button", { name: /^Copy range / }).click();
  expect(await page.evaluate(() => (window as any).__uxCopied)).toContain(
    "23:00 · Thu, 9 Apr 2026 · UTC → 01:00 · Fri, 10 Apr 2026 · UTC",
  );
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(input).toHaveValue("April 9, 2026 11pm-1am UTC");
  await expect(page.locator(".hero-time")).toHaveText(["23:00", "01:00"]);
  await input.fill("April 9, 2026 9am-11am CST");
  await expect(page.locator(".live-indicator")).toHaveText(
    "1 range · choose an interpretation",
  );
  await expect(page.getByRole("button", { name: /^Copy range / })).toHaveCount(
    0,
  );
});

test("first-use guidance and contextual reference date coexist with separate preferences", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Try example", exact: true }).click();
  const input = page.getByLabel("Message with a date or time");
  await expect(input).toHaveValue(/^\w+ \d+, \d{4} 3pm in Tokyo$/);
  await expect(page.locator(".hero-time")).toHaveText("06:00");
  await expect(
    page.getByRole("button", { name: "Next example", exact: true }),
  ).toBeVisible();
  await input.fill("Tomorrow at 3pm PT");
  await expect(page.locator(".reference-summary")).toContainText(
    "in Los Angeles",
  );
  await openDetails(page);
  await page
    .getByRole("button", { name: "Change reference date", exact: true })
    .click();
  await expect(
    page.locator('#reference-date [role="spinbutton"]').first(),
  ).toBeFocused();
  await choose(page, "Time format", "12");
  await expect(page.locator(".hero-time")).toHaveText(/pm/i);
  await expect(input).toHaveValue("Tomorrow at 3pm PT");
});

test("a delayed first reference editor respects newer message focus and typing", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    serviceWorkers: "block",
    locale: "en-AU",
    timezoneId: "Australia/Sydney",
  });
  let release!: () => void;
  const stalled = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const html = await (await page.request.get(baseURL!)).text();
    const eager = [
      ...html.matchAll(/<link\b[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g),
    ].map((match) => new URL(match[1], baseURL).href);
    let pending = false;
    await page.route(
      /\/assets\/DateChoice-[^/]+\.js(?:\?.*)?$/,
      async (route) => {
        if (!eager.includes(route.request().url())) {
          pending = true;
          await stalled;
        }
        await route.continue();
      },
    );
    await page.goto(baseURL!);
    const input = page.getByLabel("Message with a date or time");
    await input.fill("Tomorrow at 3pm PT");
    await openDetails(page);
    await page
      .getByRole("button", { name: "Change reference date", exact: true })
      .click();
    await expect.poll(() => pending).toBe(true);
    await input.click();
    await input.press("End");
    await input.pressSequentially(" please");
    release();
    await expect(
      page.locator('#reference-date [role="spinbutton"]').first(),
    ).toBeVisible();
    await expect(input).toBeFocused();
    await input.pressSequentially("!");
    await expect(input).toHaveValue("Tomorrow at 3pm PT please!");
    await expect(page.locator(".result")).toHaveCount(1);
    expect(errors).toEqual([]);
  } finally {
    release();
    await context.close();
  }
});

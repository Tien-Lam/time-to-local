import { test, expect, disconnect } from "./fixtures";
import { enterReferenceDate, enterZone, openHelp } from "./choices";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const NativeDate = Date;
    window.Date = new Proxy(NativeDate, {
      construct(Target, args, newTarget) {
        return Reflect.construct(
          Target,
          args.length ? args : ["2026-07-01T12:00:00Z"],
          newTarget,
        );
      },
    });
  });
});

test("message defaults explain their purpose and preserve explicit zone and date interpretation", async ({
  page,
}) => {
  await page.goto("/");
  const change = page.getByRole("button", { name: /More options/ });
  await change.focus();
  await change.press("Enter");
  await expect(page.locator(".options-trigger")).toContainText(
    "Uses Sydney time, today",
  );
  await change.press("Tab");
  const source = page.getByRole("combobox", { name: "Source timezone" });
  await expect(source).toBeFocused();
  await expect(source).toHaveAttribute("aria-describedby", "source-zone-help");
  await expect(source).toHaveAccessibleDescription(
    /Used when a message gives none/,
  );
  await source.press("Escape");
  await expect(page.locator("#reference-date")).toHaveAccessibleName(
    "Reference date",
  );
  await expect(page.locator("#reference-date")).toHaveAccessibleDescription(
    /what “today” and “tomorrow” mean, for an older message/,
  );
  await enterZone(page, "UTC");
  await enterZone(page, "America/Los_Angeles", "Source timezone");
  await enterReferenceDate(page, "2026-04-09");
  const input = page.getByLabel("Message with a date or time");
  await input.fill("3pm");
  await expect(page.locator(".hero-time")).toHaveText(/10:00 pm/i);
  await expect(page.locator(".result-date")).toContainText("9 Apr 2026");
  await expect(page.locator(".result-group")).toContainText(
    "Source timezone assumed: Los Angeles",
  );
  await expect(page.locator(".result-group")).toContainText(
    "Reference: Thu, 9 Apr 2026",
  );
  await input.fill("3pm in Tokyo");
  await expect(page.locator(".hero-time")).toHaveText(/6:00 am/i);
  await expect(page.locator(".result-date")).toContainText("10 Apr 2026");
  await expect(page.locator(".source-label")).toHaveText("Tokyo");
  await expect(page.locator(".result-group")).toContainText(
    "Reference: Fri, 10 Apr 2026",
  );
  await expect(page.locator(".result-group")).not.toContainText(
    "Source timezone assumed",
  );
  await input.fill("Tomorrow at 3pm");
  await expect(page.locator(".hero-time")).toHaveText(/10:00 pm/i);
  await expect(page.locator(".result-date")).toContainText("10 Apr 2026");
  await expect(page.locator(".result-group")).toContainText(
    "Reference: Thu, 9 Apr 2026",
  );
  await input.fill("July 15, 2026 at 3pm UTC");
  await expect(page.locator(".hero-time")).toHaveText(/3:00 pm/i);
  await expect(page.locator(".result-date")).toContainText(/15 Jul(?:y)? 2026/);
  await expect(page.locator(".result-group")).not.toContainText("Reference: ");
  await enterReferenceDate(page, "2024-01-01");
  await enterZone(page, "Asia/Tokyo", "Source timezone");
  await expect(page.locator(".hero-time")).toHaveText(/3:00 pm/i);
  await expect(page.locator(".result-date")).toContainText(/15 Jul(?:y)? 2026/);
});

test("closed options expose saved defaults, partial dates remain invalid, reset keeps the draft", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() =>
    localStorage.setItem(
      "chronoshift.preferences.v1",
      JSON.stringify({ source: "UTC", target: "UTC", hourCycle: "24" }),
    ),
  );
  await page.reload();
  await expect(page.locator(".options-trigger")).toContainText(
    "Uses UTC time, today",
  );
  await page.getByRole("button", { name: /More options/ }).click();
  await page.getByLabel("Source timezone", { exact: true }).press("Escape");
  await enterReferenceDate(page, "2026-04-09");
  const input = page.getByLabel("Message with a date or time");
  await input.fill("Tomorrow at 3pm");
  await expect(page.locator(".result-date")).toContainText("10 Apr 2026");
  const day = page.locator('#reference-date [data-type="day"]');
  await day.click();
  await day.press("Backspace");
  await expect(page.getByRole("alert")).toHaveText(
    "Complete or clear the reference date to continue.",
  );
  await expect(page.locator(".options-trigger")).toContainText(
    "Complete or clear the date",
  );
  await page.getByRole("button", { name: /More options/ }).click();
  await expect(page.locator(".options-trigger")).toContainText(
    "Complete or clear the date",
  );
  await page.getByRole("button", { name: /More options/ }).click();
  await page.getByLabel("Source timezone", { exact: true }).press("Escape");
  await openHelp(page);
  await page.getByRole("button", { name: "Reset preferences" }).click();
  await expect(input).toHaveValue("Tomorrow at 3pm");
  await expect(page.locator(".result-date")).toContainText(/2 Jul(?:y)? 2026/);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator(".options-trigger")).toContainText(
    "Uses Sydney time, today",
  );
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("chronoshift.preferences.v1")),
    )
    .toBeNull();
});

test("message defaults remain usable offline through resize without storing or requesting message and reference date", async ({
  page,
  context,
  origin,
}) => {
  const requests: string[] = [];
  page.on("request", (request) =>
    requests.push(request.url() + (request.postData() || "")),
  );
  await page.goto("/");
  await expect(page.locator('main[data-offline-ready="true"]')).toBeVisible();
  await enterZone(page, "UTC");
  await page.getByRole("button", { name: /More options/ }).click();
  await page.getByLabel("Source timezone", { exact: true }).press("Escape");
  await enterZone(page, "UTC", "Source timezone");
  await enterReferenceDate(page, "2026-04-09");
  await page.getByRole("button", { name: /More options/ }).click();
  await disconnect(context, origin);
  const input = page.getByLabel("Message with a date or time");
  await input.fill("Tomorrow at 3pm");
  await expect(page.locator(".result-date")).toContainText("10 Apr 2026");
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(input).toHaveValue("Tomorrow at 3pm");
    await expect(page.locator(".hero-time")).toHaveText(/3:00 pm/i);
    await expect(page.locator(".options-trigger")).toContainText(
      "Uses UTC time, Thu, 9 Apr 2026",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  const stored = await page.evaluate(() => ({
    local: JSON.stringify(localStorage),
    session: JSON.stringify(sessionStorage),
  }));
  expect(JSON.stringify(stored)).not.toContain("Tomorrow at 3pm");
  expect(JSON.stringify(stored)).not.toContain("2026-04-09");
  expect(requests.join("\n")).not.toContain("Tomorrow at 3pm");
  expect(requests.join("\n")).not.toContain("2026-04-09");
});

for (const holdMilliseconds of [180, 260]) {
  test(`a ${holdMilliseconds}ms pointer press below the message defaults survives their collapse`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 1400 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    const toggle = page.getByRole("button", { name: /More options/ });
    const below = page.getByRole("button", {
      name: "Keep Time to Local handy",
    });
    await toggle.click();
    await expect(page.locator("#source-zone")).toBeVisible();
    await page.evaluate(() => {
      const rows: { kind: string; y: number; hit: boolean }[] = [];
      (window as any).collapsePointerRecords = rows;
      const button = document.querySelector("footer button")!;
      for (const kind of ["pointerdown", "pointerup", "click"])
        document.addEventListener(
          kind,
          (event) =>
            rows.push({
              kind,
              y: button.getBoundingClientRect().y + scrollY,
              hit: button.contains(event.target as Node),
            }),
          true,
        );
    });
    await toggle.click();
    // This is a native held press, not a settling wait: layout must stay
    // usable between pointer down and up on either side of the 220ms fade.
    await below.click({ delay: holdMilliseconds });
    await expect(below).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    const [down, up, click] = await page.evaluate(() =>
      (window as any).collapsePointerRecords.slice(-3),
    );
    expect([down, up, click].map(({ kind, hit }) => [kind, hit])).toEqual([
      ["pointerdown", true],
      ["pointerup", true],
      ["click", true],
    ]);
    expect(Math.abs(up.y - down.y)).toBeLessThanOrEqual(1);
  });
}

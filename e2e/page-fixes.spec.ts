import { expect, test } from "./fixtures";
import { enterZone, segment } from "./choices";

const press = (page: import("@playwright/test").Page, isMobile: boolean) =>
  isMobile
    ? (selector: string) => page.tap(selector)
    : (selector: string) => page.click(selector);

test("pressing a timezone field opens its list, and typing replaces its text", async ({
  page,
  isMobile,
}) => {
  await page.goto("/#time");
  const from = page.locator("#pick-from");
  await expect(from).toHaveValue("UTC");
  await press(page, isMobile)("#pick-from");
  await expect(from).toHaveAttribute("aria-expanded", "true");
  // One letter at a time, passing through "EST" on the way to a longer name.
  await page.keyboard.type("est");
  await expect(from).toHaveValue("est");
  await expect(page.getByRole("option")).toHaveText([
    /^EST/,
    /^Eastern Time/,
    /^Estonia/,
  ]);
  await page.getByRole("option", { name: "Eastern Time" }).click();
  await expect(page.locator(".sky-city").first()).toHaveText("New York");
  await expect(page.getByRole("listbox")).toHaveCount(0);
});

test("both times stay in sight while a timezone is being typed", async ({
  page,
}) => {
  await page.goto("/#time");
  await enterZone(page, "Asia/Tokyo", "To timezone");
  await expect(page.locator(".sky-city")).toHaveText(["UTC", "Tokyo"]);
  const to = page.locator("#pick-to");
  await to.focus();
  await page.keyboard.type("Par");
  await expect(to).toHaveValue("Par");
  await expect(page.locator(".sky-city")).toHaveText(["UTC", "Tokyo"]);
  await page.keyboard.type("is");
  await expect(page.locator(".sky-city")).toHaveText(["UTC", "Paris"]);
});

test("the logo keeps the message", async ({ page }) => {
  await page.goto("/");
  const input = page.getByLabel("Message with a date or time");
  await input.fill("April 9, 2026 3pm UTC");
  const logo = page.getByRole("link", { name: "Time to Local home" });
  await logo.click();
  await expect(input).toHaveValue("April 9, 2026 3pm UTC");
  await page.getByRole("link", { name: "Pick a time" }).click();
  await expect(input).toBeHidden();
  await logo.click();
  await expect(input).toBeVisible();
  await expect(input).toHaveValue("April 9, 2026 3pm UTC");
});

test("a converted message says how its date was read and offers the other way", async ({
  page,
}) => {
  await page.goto("/");
  await enterZone(page, "UTC");
  await page
    .getByLabel("Message with a date or time")
    .fill("Launch 04/09/2026 3pm UTC");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const message = page.locator(".rewritten");
  await expect(message).toContainText(/4 Sep/);
  const note = page.locator(".reading-note");
  await expect(note).toContainText("Read as day/month");
  await note.getByRole("button", { name: "Use month/day" }).click();
  await expect(message).toContainText(/9 Apr/);
  await expect(note).toContainText("Read as month/day");
  await expect(segment(page, "Date order", "mdy")).toBeChecked();
  await expect(page.locator("#input-title")).toBeFocused();
});

test("a converted message says which day it assumed", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Message with a date or time").fill("Dinner 8pm UTC");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const note = page.locator(".reading-note");
  await expect(note).toContainText(/^Assuming /);
  await note.getByRole("button", { name: "Change date" }).click();
  await expect(
    page.locator('#reference-date [role="spinbutton"]').first(),
  ).toBeFocused();
});

test("a 24-hour time typed into a 12-hour field is taken as meant", async ({
  page,
  isMobile,
}) => {
  await page.goto("/#time");
  await segment(page, "Time format", "12").click();
  const time = page.locator(".sky .hero-time").first();
  for (const [typed, shown] of [
    ["1530", /^3:30 pm$/i],
    ["2145", /^9:45 pm$/i],
    ["0030", /^12:30 am$/i],
    ["1015", /^10:15 am$/i],
  ] as const) {
    await press(page, isMobile)('.date-time-time [data-type="hour"]');
    for (const digit of typed) await page.keyboard.press(digit);
    await expect(time).toHaveText(shown);
  }
});

test("a day past the end of its month gives one date everywhere", async ({
  page,
  isMobile,
}) => {
  await page.goto("/#time");
  // Day first in this region. The month typed next still gets its 31st.
  await press(page, isMobile)('.date-time-date [data-type="day"]');
  for (const digit of "30042026") await page.keyboard.press(digit);
  const date = page.locator(".sky .result-date").first();
  await expect(date).toHaveText(/30 Apr 2026/);
  await press(page, isMobile)('.date-time-date [data-type="day"]');
  for (const digit of "31") await page.keyboard.press(digit);
  await expect(date).toHaveText(/30 Apr 2026/);
  for (const digit of "05") await page.keyboard.press(digit);
  await expect(date).toHaveText(/31 May 2026/);
});

test("two open tabs keep each other's settings", async ({ page, context }) => {
  await page.goto("/#time");
  const other = await context.newPage();
  await other.goto("/#time");
  await enterZone(page, "Asia/Tokyo", "From timezone");
  await enterZone(other, "Europe/Paris", "To timezone");
  const saved = () =>
    other.evaluate(() =>
      JSON.parse(localStorage.getItem("chronoshift.preferences.v1") ?? "{}"),
    );
  await expect
    .poll(saved)
    .toMatchObject({ pickFrom: "Asia/Tokyo", pickTo: "Europe/Paris" });
});

test("both skies end together, and Copy fits a phone beside its browser bars", async ({
  page,
  isMobile,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/#time");
  await expect(page.locator(".date-time-time")).toBeVisible();
  // Only a touch screen shows the wheels, which take the room.
  if (isMobile) await expect(page.locator(".wheels")).toBeVisible();
  await expect(page.locator(".sky-copy")).toBeInViewport({ ratio: 1 });
  await enterZone(page, "Pacific/Auckland", "To timezone");
  await segment(page, "Time format", "12").click();
  // Late enough that the next day's label takes a line on one side only.
  await page.locator('.date-time-time [data-type="hour"]').click();
  for (const digit of "2300") await page.keyboard.press(digit);
  await expect(page.locator(".day-shift")).toBeVisible();
  const [left, right] = await page
    .locator(".simple-converter .sky")
    .evaluateAll((skies) =>
      skies.map((sky) => sky.getBoundingClientRect().bottom),
    );
  expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
});

test("About keeps the page's margins", async ({ page }) => {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/#about");
    const box = (await page.locator(".about-page p").first().boundingBox())!;
    const brand = (await page.locator(".brand").boundingBox())!;
    expect(Math.abs(box.x - brand.x)).toBeLessThanOrEqual(1);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 12);
  }
});

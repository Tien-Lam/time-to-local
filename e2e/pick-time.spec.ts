import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, disconnect, stillBox } from "./fixtures";
import { choose, enterZone } from "./choices";
import { flick, step, usesTouch, wheel, wheelRow } from "./time-controls";

const KEY = "chronoshift.preferences.v1";
async function open(page: Page, preferences: object = {}, hash = "#time") {
  await page.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    },
    [KEY, JSON.stringify({ hourCycle: "24", ...preferences })],
  );
  await page.goto(`/${hash}`);
}
const part = (page: Page, type: string) =>
  page.locator(`.simple-converter [role="spinbutton"][data-type="${type}"]`);
const zone = (page: Page, label: "From" | "To") =>
  page.getByRole("combobox", { name: `${label} timezone` });
const hero = (page: Page) => page.locator(".picked-result .hero-time");
/** Types a day-first date and a 24-hour time from their first parts. */
async function type(page: Page, date: string, time: string) {
  await part(page, "day").focus();
  await page.keyboard.type(date);
  await part(page, "hour").focus();
  await page.keyboard.type(time);
}

test("a typed time converts between two chosen timezones", async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle("Pick a time — Time to Local");
  await zone(page, "From").fill("London");
  await zone(page, "From").press("Tab");
  await type(page, "09042026", "2130");
  // London is on UTC+1 and Sydney on UTC+10 on this date.
  await expect(hero(page)).toHaveText("06:30");
  await expect(page.locator(".picked-result .result-date")).toHaveText(
    "Fri, 10 Apr 2026",
  );
  await expect(page.locator(".picked-result .day-shift")).toHaveText("+1 day");
  await expect(page.locator(".simple-converter .result-zone")).toHaveText(
    "UTC+10:00 Sydney · Sydney is 9 hours ahead of London",
  );

  // Swapping keeps the moment and shows it from the other side.
  await page.getByRole("button", { name: "Swap timezones" }).click();
  await expect(zone(page, "To")).toHaveValue("London");
  await expect(hero(page)).toHaveText("21:30");
  await expect(part(page, "hour")).toHaveText("06");
  await expect(part(page, "day")).toHaveText("10");

  await choose(page, "Time format", "12");
  await expect(hero(page)).toHaveText("9:30 pm");
  await expect(part(page, "dayPeriod")).toHaveText("am");
});

test("the picker starts at the present and Now returns to it", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-04-09T03:07:00Z"));
  await open(page);
  await expect(hero(page)).toHaveText("13:07");
  await expect(part(page, "hour")).toHaveText("03");
  // An untouched time is the present one in any timezone.
  await zone(page, "From").fill("Tokyo");
  await zone(page, "From").press("Tab");
  await expect(part(page, "hour")).toHaveText("12");
  await expect(hero(page)).toHaveText("13:07");
  await part(page, "hour").focus();
  await page.keyboard.type("2000");
  await expect(hero(page)).toHaveText("21:00");
  await page.getByRole("button", { name: "Now", exact: true }).click();
  await expect(hero(page)).toHaveText("13:07");
  await page.clock.setFixedTime(new Date("2026-04-09T03:09:00Z"));
  await expect(hero(page)).toHaveText("13:09");
});

test("skipped and repeated times are explained instead of guessed", async ({
  page,
}) => {
  await open(page, { pickFrom: "Australia/Sydney", pickTo: "UTC" });
  await type(page, "04102026", "0230");
  await expect(
    page.getByText(/02:30 doesn’t exist in Sydney on this date/),
  ).toBeVisible();
  await expect(hero(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Copy / })).toHaveCount(0);
  await type(page, "05042026", "0230");
  await expect(hero(page)).toHaveText(["15:30", "16:30"]);
  await expect(page.locator(".picked-result .range-label")).toHaveText([
    "First occurrence",
    "Second occurrence",
  ]);
  // Swapping must not settle on one of the two.
  await page.getByRole("button", { name: "Swap timezones" }).click();
  await expect(zone(page, "To")).toHaveValue("Sydney");
  await expect(part(page, "hour")).toHaveText("02");
  await expect(hero(page)).toHaveText("12:30");
});

test("Copy gives the converted time and what it came from", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value: string) => {
          (window as any).__copied = value;
        },
      },
    }),
  );
  await open(page);
  await type(page, "09042026", "1500");
  await page.getByRole("button", { name: /^Copy 01:00 / }).click();
  await expect(page.locator('[data-copy-state="success"]')).toHaveText(
    "Copied",
  );
  expect(await page.evaluate(() => (window as any).__copied)).toBe(
    "01:00 · Fri, 10 Apr 2026 · UTC+10:00 Sydney\n15:00 · Thu, 9 Apr 2026 — UTC",
  );
  // What was copied is no longer what is shown.
  await part(page, "hour").press("ArrowUp");
  await expect(page.locator('[data-copy-state="success"]')).toHaveCount(0);
});

test("other updates on the page keep a half-typed date", async ({ page }) => {
  await open(page, { pickTo: "UTC" });
  await type(page, "31012026", "1200");
  await part(page, "month").focus();
  await page.keyboard.type("04");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await part(page, "hour").focus();
  await expect(part(page, "day")).toHaveText("30");
  await expect(page.locator(".picked-result .result-date")).toHaveText(
    "Thu, 30 Apr 2026",
  );
});

test("a year too far away returns to the one in use", async ({ page }) => {
  await open(page, { pickTo: "Asia/Tokyo" });
  await type(page, "31129999", "2300");
  await expect(part(page, "year")).not.toHaveText("9999");
  await page.getByRole("button", { name: "Swap timezones" }).click();
  await expect(hero(page)).toHaveText("23:00");
  await part(page, "year").focus();
  await page.keyboard.type("0");
  await part(page, "hour").focus();
  await expect(part(page, "year")).toHaveText(/^20\d\d$/);
});

test("an unfinished timezone does not stop the other tab's settings saving", async ({
  page,
}) => {
  await open(page);
  await zone(page, "To").fill("Tok");
  await zone(page, "To").press("Tab");
  await page.getByRole("link", { name: "Message", exact: true }).click();
  await enterZone(page, "Asia/Tokyo");
  await page.reload();
  await expect(page.getByLabel("Convert to", { exact: true })).toHaveValue(
    "Tokyo",
  );
});

test("an unknown timezone asks for another and is not saved", async ({
  page,
}) => {
  await open(page);
  await zone(page, "To").fill("Nowhere at all");
  await zone(page, "To").press("Tab");
  await expect(
    page.getByText("Choose a timezone or city from the list under To."),
  ).toBeVisible();
  await expect(hero(page)).toHaveCount(0);
  await page.reload();
  await expect(zone(page, "To")).toHaveValue("");
  await zone(page, "To").fill("Tokyo");
  await zone(page, "To").press("Tab");
  await page.reload();
  await expect(zone(page, "To")).toHaveValue("Tokyo");
  const stored = await page.evaluate((key) => localStorage.getItem(key), KEY);
  expect(JSON.parse(stored!)).not.toHaveProperty("pickFrom");
});

test("each tab keeps its work, and About returns to the open one", async ({
  page,
}) => {
  await open(page, {}, "");
  const message = page.getByLabel("Message with a date or time");
  await message.fill("April 9, 2026 3pm UTC");
  await expect(page.locator(".hero-time")).toHaveText("01:00");
  const tabs = page.getByRole("navigation", { name: "Ways to convert" });
  await tabs.getByRole("link", { name: "Pick a time" }).click();
  await expect(message).not.toBeVisible();
  await expect(tabs.getByRole("link", { name: "Pick a time" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await type(page, "10042026", "1200");
  await expect(hero(page)).toHaveText("22:00");
  await page.getByRole("link", { name: "About", exact: true }).click();
  await page.getByRole("link", { name: "Back to converter" }).click();
  await expect(hero(page)).toHaveText("22:00");
  await page.goto("/#converter");
  await expect(message).toHaveValue("April 9, 2026 3pm UTC");
  await expect(page.locator(".hero-time")).toHaveText("01:00");
  await page.goBack();
  await expect(hero(page)).toHaveText("22:00");
});

test("the tab opens and converts offline", async ({
  page,
  context,
  origin,
}) => {
  await open(page);
  await expect(page.locator('main[data-offline-ready="true"]')).toBeVisible();
  const url = page.url();
  await page.close();
  await disconnect(context, origin);
  const reopened = await context.newPage();
  await reopened.goto(url);
  await type(reopened, "09042026", "1500");
  await expect(hero(reopened)).toHaveText("01:00");
});

test("the controls come before both skies, and nothing in a sky is dragged", async ({
  page,
}) => {
  await open(page, { pickFrom: "UTC", pickTo: "Asia/Tokyo" });
  await type(page, "09042026", "1500");
  const top = async (selector: string) =>
    (await page.locator(selector).first().boundingBox())!.y;
  const skies = await top(".simple-converter .sky");
  for (const control of [".date-time", ".zone-pair"])
    expect(await top(`.simple-converter ${control}`)).toBeLessThan(skies);
  await expect(page.getByRole("slider")).toHaveCount(0);
  const touch = await usesTouch(page);
  await expect(page.locator(".wheel")).toHaveCount(touch ? 3 : 0);
  await expect(page.locator(".part-arrow")).toHaveCount(touch ? 0 : 10);
  if (touch) return;
  const times = page.locator(".simple-converter .hero-time");
  await step(page, "hour", 1);
  await expect(times).toHaveText(["16:00", "01:00"]);
  await step(page, "minute", -1);
  await expect(times).toHaveText(["15:45", "00:45"]);
});

test("a finger turns the wheels and the fields follow", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "android-emulation",
    "Needs Chromium's touch input",
  );
  await open(page, { hourCycle: "12" });
  await type(page, "09042026", "300p");
  await expect(hero(page)).toHaveText("1:00 am");
  await expect.poll(() => wheelRow(page, "hour")).toBe("3");
  const box = await stillBox(wheel(page, "hour"));
  const scrolled = await page.evaluate(() => scrollY);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const touch = await context(page);
  await touch("touchStart", [{ x, y }]);
  // Longer than a wheel takes to settle: nothing is chosen under a finger.
  for (let step = 1; step <= 30; step++) {
    await touch("touchMove", [{ x, y: y - step * 3 }]);
    await page.waitForTimeout(16);
  }
  await expect(part(page, "hour")).toHaveText("3");
  await touch("touchEnd", []);
  await expect(part(page, "hour")).not.toHaveText("3");
  const chosen = await part(page, "hour").textContent();
  await expect.poll(() => wheelRow(page, "hour")).toBe(chosen);
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  // A tap on the row below brings it to the band.
  await page.touchscreen.tap(x, y + 32);
  await expect(part(page, "hour")).toHaveText(String(Number(chosen) + 1));
  await wheel(page, "period").evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(part(page, "dayPeriod")).toHaveText("am");
});

test("the day wheel and the date agree however far either one moves", async ({
  page,
}) => {
  await open(page);
  await type(page, "09032026", "1500");
  test.skip(!(await usesTouch(page)), "Wheels are for a finger");
  const agree = async (day: string, month: string, name: RegExp) => {
    // Longer than the wheel takes to settle, so that it could object.
    await page.waitForTimeout(400);
    await expect(part(page, "day")).toHaveText(day);
    await expect(part(page, "month")).toHaveText(month);
    expect(await wheelRow(page, "date")).toMatch(name);
  };
  await agree("09", "03", /9 Mar/);
  // A month away is still on the list that the wheel shows.
  await part(page, "month").focus();
  await page.keyboard.type("04");
  await agree("09", "04", /9 Apr/);
  await part(page, "month").focus();
  await page.keyboard.type("02");
  await agree("09", "02", /9 Feb/);
  await flick(page, "date", 45);
  await agree("26", "03", /26 Mar/);
  await flick(page, "date", 60);
  await agree("25", "05", /25 May/);
  await flick(page, "date", -20);
  await agree("05", "05", /5 May/);
});

/** Turns a wheel with a finger that stays down until it is lifted. */
const turn = (page: Page, name: string, rows: number) =>
  wheel(page, name).evaluate((element, rows) => {
    const row = parseFloat(getComputedStyle(element.children[0]).height);
    element.dispatchEvent(new Event("touchstart", { bubbles: true }));
    if (rows) element.scrollBy({ top: row * rows, behavior: "instant" });
  }, rows);
const lift = (page: Page, name: string) =>
  wheel(page, name).evaluate((element) =>
    element.dispatchEvent(new Event("touchcancel", { bubbles: true })),
  );
async function morning(page: Page) {
  await open(page, { hourCycle: "12" });
  await type(page, "09042026", "920a");
  test.skip(!(await usesTouch(page)), "Wheels are for a finger");
  await expect.poll(() => wheelRow(page, "hour")).toBe("9");
}
/** The fields and wheels, once no wheel could still change them. */
async function rests(page: Page, hour: string, period: string) {
  await expect(part(page, "hour")).toHaveText(hour);
  await page.waitForTimeout(500);
  await expect(part(page, "hour")).toHaveText(hour);
  await expect(part(page, "dayPeriod")).toHaveText(period);
  expect(await wheelRow(page, "hour")).toBe(hour);
  expect(await wheelRow(page, "period")).toBe(period);
}

test("turning the hour keeps its turn while am or pm settles", async ({
  page,
}) => {
  await morning(page);
  await flick(page, "period", 1);
  await turn(page, "hour", 2);
  await expect(part(page, "dayPeriod")).toHaveText("pm");
  await lift(page, "hour");
  // A press that never clicks, as one that turns into scrolling.
  await page.evaluate(() => {
    for (const type of ["pointerdown", "pointercancel"])
      document.body.dispatchEvent(new PointerEvent(type, { bubbles: true }));
  });
  await rests(page, "11", "pm");
});

test("a finger resting on am or pm does not undo a turn past noon", async ({
  page,
}) => {
  await morning(page);
  await turn(page, "hour", 4);
  await lift(page, "hour");
  await turn(page, "period", 0);
  await expect(part(page, "hour")).toHaveText("1");
  await lift(page, "period");
  await rests(page, "1", "pm");
});

test("two wheels still turning as a button is pressed both count", async ({
  page,
}) => {
  await morning(page);
  await flick(page, "hour", 2);
  await flick(page, "period", 1);
  await page.getByRole("button", { name: "Swap timezones" }).click();
  // 11:20 pm in UTC is 9:20 am in Sydney on this date.
  await expect(page.locator(".picked-result .hero-time")).toHaveText(
    "11:20 pm",
  );
  await rests(page, "9", "am");
});

test("a setting tapped before a wheel settles is taken with its turn", async ({
  page,
}) => {
  await morning(page);
  await flick(page, "hour", 2, true);
  await page.getByRole("radio", { name: "24-hour" }).click();
  await expect(page.getByRole("radio", { name: "24-hour" })).toBeChecked();
  await expect(part(page, "hour")).toHaveText("11");
});

test("the present stands still under a finger on a wheel", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-04-09T03:07:00Z") });
  await open(page);
  test.skip(!(await usesTouch(page)), "Wheels are for a finger");
  await expect(part(page, "minute")).toHaveText("07");
  const minute = wheel(page, "minute");
  await minute.evaluate((element) =>
    element.dispatchEvent(new Event("touchstart", { bubbles: true })),
  );
  await page.clock.runFor(120_000);
  await expect(part(page, "minute")).toHaveText("07");
  await minute.evaluate((element) =>
    element.dispatchEvent(new Event("touchcancel", { bubbles: true })),
  );
  await page.clock.runFor(10_000);
  await expect(part(page, "minute")).toHaveText("09");
});

async function context(page: Page) {
  const session = await page.context().newCDPSession(page);
  return (type: string, touchPoints: { x: number; y: number }[]) =>
    session.send("Input.dispatchTouchEvent", {
      type: type as any,
      touchPoints,
    });
}

test("the calendar has room for fingers beside a narrow date field", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByRole("button", { name: "Choose date" }).click();
  const day = page.getByRole("dialog").locator(".calendar-day").first();
  expect((await day.boundingBox())!.width).toBeGreaterThan(32);
});

for (const width of [280, 390, 900])
  test(`large text keeps every part of the date and time in sight: ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, { hourCycle: "12" });
    await expect(part(page, "hour")).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    expect(
      await page
        .locator(".simple-converter .date-input")
        .evaluateAll((fields) =>
          fields.every((field) => field.scrollWidth <= field.clientWidth),
        ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

for (const design of [undefined, "aqua"])
  for (const theme of ["dark", "light"])
    test(`the tab is accessible and contained: ${design ?? "original"} ${theme}`, async ({
      page,
    }) => {
      await open(page, { design, theme, hourCycle: "12" });
      await expect(part(page, "hour")).toBeVisible();
      for (const width of [280, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        // Every part of the date and time shows whole.
        expect(
          await page
            .locator(".simple-converter .date-input")
            .evaluateAll((fields) =>
              fields.every((field) => field.scrollWidth <= field.clientWidth),
            ),
        ).toBe(true);
      }
      const { violations } = await new AxeBuilder({ page })
        .exclude("footer")
        .analyze();
      expect(violations).toEqual([]);
    });

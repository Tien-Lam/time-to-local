import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, stillBox } from "./fixtures";

async function open(page: Page, text: string, hourCycle = "12") {
  await page.addInitScript(
    (hourCycle) =>
      localStorage.setItem(
        "chronoshift.preferences.v1",
        JSON.stringify({ target: "UTC", hourCycle }),
      ),
    hourCycle,
  );
  await page.goto("/");
  await page.getByLabel("Message with a date or time").fill(text);
  await page
    .getByRole("button", { name: /^Edit date/ })
    .first()
    .click();
}
/** One part of the open editor's date or time. */
const part = (page: Page, type: string) =>
  page.locator(`.detected-editor [role="spinbutton"][data-type="${type}"]`);
const slider = (page: Page) =>
  page.getByRole("slider", { name: "Time of day" });
const calendar = (page: Page) =>
  page.getByRole("button", { name: "Choose date" });

test("the fields open on the detected reading and convert each change", async ({
  page,
}) => {
  await open(page, "April 9, 2026 3pm in Tokyo");
  for (const [type, text] of [
    ["day", "09"],
    ["month", "04"],
    ["year", "2026"],
    ["hour", "3"],
    ["minute", "00"],
    ["dayPeriod", "pm"],
  ])
    await expect(part(page, type)).toHaveText(text);
  await expect(page.locator(".date-time-label")).toHaveText("DateThursday");
  await expect(slider(page)).toHaveValue(String(15 * 60));
  await part(page, "hour").press("ArrowUp");
  await expect(page.locator(".hero-time")).toHaveText("7:00 am");
  // Typing moves on to the next part by itself.
  await part(page, "hour").focus();
  await page.keyboard.type("1145a");
  await expect(page.locator(".hero-time")).toHaveText("2:45 am");
  await expect(slider(page)).toHaveValue(String(11 * 60 + 45));
  await part(page, "year").focus();
  await page.keyboard.type("2027");
  await expect(page.locator(".result-date")).toContainText("2027");
  await expect(part(page, "year")).toHaveText("2027");

  await page.getByRole("button", { name: "Undo edit" }).click();
  await expect(page.locator(".hero-time")).toHaveText("6:00 am");
  await expect(part(page, "year")).toHaveText("2026");
  await expect(part(page, "hour")).toHaveText("3");
  await part(page, "hour").press("Escape");
  await expect(page.locator(".detected-editor")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Edit date/ })).toBeFocused();
});

test("dragging along the day and choosing from the calendar convert too", async ({
  page,
}) => {
  await open(page, "April 9, 2026 3:07pm UTC", "24");
  await stillBox(slider(page));
  const track = (await slider(page).boundingBox())!;
  const at = (hour: number) =>
    track.x + 12 + ((track.width - 24) * hour) / (1439 / 60);
  const y = track.y + track.height / 2;
  await page.mouse.move(at(15), y);
  await page.mouse.down();
  await page.mouse.move(at(12), y, { steps: 3 });
  await page.mouse.move(at(9), y, { steps: 3 });
  await expect(page.locator(".hero-time")).toHaveText("09:00");
  await page.mouse.up();
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "09:00");
  await slider(page).press("ArrowRight");
  await expect(page.locator(".hero-time")).toHaveText("09:15");
  await calendar(page).click();
  await page.getByRole("button", { name: /21 April 2026/ }).click();
  await expect(page.locator(".result-date")).toHaveText("Tue, 21 Apr 2026");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".detected-editor")).toBeVisible();
  // The first Escape belongs to an open calendar.
  await calendar(page).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".detected-editor")).toBeVisible();
});

test("the slider steps from any minute and never backwards", async ({
  page,
}) => {
  await open(page, "April 9, 2026 3:07pm UTC", "24");
  await slider(page).press("ArrowLeft");
  await expect(page.locator(".hero-time")).toHaveText("15:00");
  await part(page, "hour").focus();
  await page.keyboard.type("2350");
  await slider(page).press("ArrowRight");
  await expect(page.locator(".hero-time")).toHaveText("23:50");
  await slider(page).press("ArrowLeft");
  await expect(page.locator(".hero-time")).toHaveText("23:45");
});

test("a range ending in a five-digit year cannot be edited or break the page", async ({
  page,
}) => {
  await open(page, "December 31, 9999 10pm-2am UTC", "24");
  await page
    .getByRole("button", { name: /^Edit date/ })
    .last()
    .click();
  await expect(
    page.getByText("This date is too far away to edit."),
  ).toBeVisible();
});

test("a part left empty or half typed goes back to the time in use", async ({
  page,
}) => {
  await open(page, "April 9, 2026 3pm UTC", "24");
  await part(page, "minute").press("Backspace");
  await part(page, "minute").press("Backspace");
  await expect(part(page, "minute")).toHaveAttribute("data-placeholder");
  await page.getByRole("button", { name: "Done" }).focus();
  await expect(part(page, "minute")).toHaveText("00");
  await part(page, "year").focus();
  await page.keyboard.type("20");
  await expect(page.locator(".result-date")).toContainText("2026");
  await page.getByRole("button", { name: "Done" }).focus();
  await expect(part(page, "year")).toHaveText("2026");
  await expect(page.locator(".hero-time")).toHaveText("15:00");
  await expect(page.getByRole("button", { name: "Undo edit" })).toHaveCount(0);
});

test("days follow the month and a skipped hour is explained", async ({
  page,
}) => {
  await open(page, "January 31, 2026 5am Australia/Sydney", "24");
  // The day can still be typed next, so only leaving the date settles it.
  await part(page, "month").press("ArrowUp");
  await part(page, "hour").focus();
  await expect(part(page, "day")).toHaveText("28");
  await expect(page.locator(".detected-trigger")).toContainText("28 Feb 2026");
  await part(page, "day").focus();
  await page.keyboard.type("0410");
  await part(page, "hour").focus();
  await page.keyboard.type("02");
  await expect(page.locator(".result .warning")).toContainText(
    "02:00 doesn’t exist in Sydney",
  );
  await expect(page.locator(".live-indicator")).toHaveText("Check time");
  await expect(page.locator(".hero-time")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Copy / })).toHaveCount(0);
  await part(page, "hour").press("ArrowUp");
  await expect(page.locator(".hero-time")).toHaveText("16:00");
});

test("the fields stay in place while an edit becomes ambiguous", async ({
  page,
}) => {
  await open(page, "April 5, 2026 5am Australia/Sydney", "24");
  await part(page, "hour").focus();
  for (let hour = 5; hour > 2; hour--) await page.keyboard.press("ArrowDown");
  await expect(page.locator(".hero-time")).toHaveText(["15:00", "16:00"]);
  await expect(part(page, "hour")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".hero-time")).toHaveText(["17:00"]);
  await expect(part(page, "hour")).toBeFocused();
});

test("a new message discards edits, and a new source timezone keeps them", async ({
  page,
}) => {
  await open(page, "April 9, 2026 3pm", "24");
  await part(page, "hour").press("ArrowUp");
  await expect(page.locator(".hero-time")).toHaveText("06:00");
  await page.getByRole("button", { name: /More options/ }).click();
  await page.getByRole("combobox", { name: "Source timezone" }).fill("UTC");
  await page.keyboard.press("Tab");
  await expect(page.locator(".hero-time")).toHaveText("16:00");
  await page
    .getByLabel("Message with a date or time")
    .fill("April 9, 2026 3pm UTC!");
  await expect(page.locator(".hero-time")).toHaveText("15:00");
  await expect(page.locator(".detected-editor")).toHaveCount(0);
});

/** Scrolling closes an open list, and reaching a field below the fold scrolls. */
const fitEditor = (page: Page) =>
  page.setViewportSize({ width: page.viewportSize()!.width, height: 1800 });
const zoneField = (page: Page) =>
  page.getByRole("combobox", { name: "Timezone of this time" });

test("the detected timezone can be replaced by typing or choosing", async ({
  page,
}) => {
  await fitEditor(page);
  await open(page, "April 9, 2026 3pm CST", "24");
  await expect(page.locator(".hero-time")).toHaveText(["21:00", "07:00"]);
  await zoneField(page).fill("shang");
  await expect(page.locator(".detected-zone .field-note")).toContainText(
    "Still using CST",
  );
  await expect(page.locator(".hero-time")).toHaveCount(2);
  await page.getByRole("option", { name: /Shanghai/ }).click();
  await expect(page.locator(".hero-time")).toHaveText(["07:00"]);
  await expect(page.locator(".ambiguity")).toHaveCount(0);
  await expect(page.locator(".source-label")).toHaveText("Shanghai");
  await part(page, "hour").press("ArrowUp");
  await expect(page.locator(".hero-time")).toHaveText(["08:00"]);
  // Escape closes an open list before the editor.
  await zoneField(page).fill("Tokyo");
  await expect(page.locator(".hero-time")).toHaveText(["07:00"]);
  await expect(page.getByRole("option", { name: /Tokyo/ })).toBeVisible();
  await zoneField(page).press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(zoneField(page)).toBeVisible();
  await page.getByRole("button", { name: "Undo edit" }).click();
  await expect(zoneField(page)).toHaveValue("");
  await expect(page.locator(".hero-time")).toHaveText(["21:00", "07:00"]);
  await zoneField(page).fill("Tokyo");
  await zoneField(page).fill("");
  await expect(page.locator(".hero-time")).toHaveText(["21:00", "07:00"]);
  // "la" is Los Angeles, but the finished word names no listed timezone.
  await zoneField(page).pressSequentially("Lakewood");
  await expect(page.locator(".detected-zone .field-note")).toContainText(
    "Still using CST · US Central Standard or CST · China Standard",
  );
  await expect(page.locator(".hero-time")).toHaveText(["21:00", "07:00"]);
  // Undo edit clears unfinished text after another change too.
  await zoneField(page).press("Escape");
  await part(page, "hour").press("ArrowUp");
  await page.getByRole("button", { name: "Undo edit" }).click();
  await expect(zoneField(page)).toHaveValue("");
  await zoneField(page).pressSequentially("UTC+8");
  await expect(page.locator(".hero-time")).toHaveText(["07:00"]);
});

test("a range's end says that it follows its start's timezone", async ({
  page,
}) => {
  await fitEditor(page);
  await open(page, "April 9, 2026 9am-11am UTC", "24");
  await zoneField(page).fill("Tokyo");
  await expect(page.locator(".source-label")).toHaveText(["Tokyo"]);
  await zoneField(page).press("Escape");
  await page
    .getByRole("button", { name: /^Edit date/ })
    .last()
    .click();
  await expect(zoneField(page)).toHaveCount(1);
  await expect(zoneField(page)).toHaveAttribute("placeholder", "Same as start");
});

test("the timezone list stays beside its field as the lines above change", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "April 9, 2026 3pm CST");
  await zoneField(page).scrollIntoViewIfNeeded();
  await zoneField(page).pressSequentially("Los Angeles");
  await expect(page.locator(".source-label")).toHaveText("Los Angeles");
  await expect
    .poll(async () => {
      const list = (await page.locator(".choice-popover").boundingBox())!;
      const field = (await page
        .locator(".detected-zone .choice-control")
        .boundingBox())!;
      return (
        list.y + list.height <= field.y || list.y >= field.y + field.height
      );
    })
    .toBe(true);
});

test("moments and plain dates offer no timezone", async ({ page }) => {
  await open(page, "now in Tokyo");
  await expect(part(page, "hour")).toBeVisible();
  await expect(zoneField(page)).toHaveCount(0);
  await page.getByLabel("Message with a date or time").fill("April 9, 2026");
  await page.getByRole("button", { name: /^Edit date:/ }).click();
  await expect(part(page, "day")).toBeVisible();
  await expect(zoneField(page)).toHaveCount(0);
});

test("a range can be corrected end by end", async ({ page }) => {
  await open(page, "April 9, 2026 9am-11am UTC", "24");
  await part(page, "day").press("ArrowUp");
  await expect(page.locator(".result-date")).toHaveText([
    "Fri, 10 Apr 2026",
    "Fri, 10 Apr 2026",
  ]);
  await part(page, "hour").focus();
  await page.keyboard.type("13");
  await expect(page.locator(".hero-time")).toHaveText(["13:00", "11:00"]);
  await expect(
    page.getByText("This range ends before it starts"),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /^Edit date/ })
    .last()
    .click();
  await expect(part(page, "hour")).toHaveCount(1);
  await part(page, "hour").focus();
  await page.keyboard.type("14");
  await expect(page.locator(".hero-time")).toHaveText(["13:00", "14:00"]);
  await expect(page.getByText("This range ends before it starts")).toHaveCount(
    0,
  );
});

test("a range end keeps its whole date beside the start in a narrow panel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await open(page, "April 19, 2026 9am-11am UTC");
  await expect(part(page, "year")).toBeVisible();
  expect(
    await page
      .locator(".detected-editor .date-input")
      .evaluateAll((fields) =>
        fields.every((field) => field.scrollWidth <= field.clientWidth),
      ),
  ).toBe(true);
});

test("undo returns to a year outside the usual list after reopening", async ({
  page,
}) => {
  await open(page, "April 9, 1950 3pm UTC", "24");
  await part(page, "year").focus();
  await page.keyboard.type("1980");
  await expect(page.locator(".result-date")).toContainText("1980");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /^Edit date/ }).click();
  await page.getByRole("button", { name: "Undo edit" }).click();
  await expect(page.locator(".result-date")).toContainText("1950");
  await expect(part(page, "year")).toHaveText("1950");
});

for (const [width, height] of [
  [390, 844],
  // The whole page fits on this screen, so it cannot scroll by itself.
  [1440, 1200],
])
  test(`the fields hold their place when an edit adds or settles alternatives: ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, "Nov 1, 2026 12:30am in New York");
    const hour = part(page, "hour");
    await hour.focus();
    const before = (await hour.boundingBox())!.y;
    // Clocks move back at 2am, so 1:30 happens twice and shows both readings.
    for (const [key, count] of [
      ["ArrowUp", 2],
      ["ArrowUp", 1],
    ] as const) {
      await hour.press(key);
      await expect(page.locator(".hero-time")).toHaveCount(count);
      expect(Math.abs((await hour.boundingBox())!.y - before)).toBeLessThan(2);
    }
  });

test("a timezone that settles alternatives does not move its own field", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "July 15, 2026 3pm CST");
  await expect(page.locator(".hero-time")).toHaveCount(2);
  const zone = page.locator(".detected-editor input[role=combobox]");
  await zone.click();
  const before = (await zone.boundingBox())!.y;
  await zone.pressSequentially("Tokyo");
  await expect(page.locator(".hero-time")).toHaveCount(1);
  expect(Math.abs((await zone.boundingBox())!.y - before)).toBeLessThan(2);
  // The gap that held it closes with the editor. The first Escape belongs to the
  // suggestions, unless Firefox closed them when the shorter page scrolled.
  await zone.press("Escape");
  if (await zone.count()) await zone.press("Escape");
  await expect(page.locator(".detected-editor")).toHaveCount(0);
  const top = await page
    .locator(".detected-time")
    .evaluate((node) => getComputedStyle(node).paddingBlock);
  expect(top).toBe("0px");
});

test("opening another time keeps it under the finger as the first closes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await open(page, "April 9 2026 3pm IST and May 1 2026 3pm UTC");
  const zone = page.locator(".detected-editor input[role=combobox]");
  await zone.pressSequentially("Tokyo");
  await expect(page.locator(".hero-time")).toHaveCount(2);
  await zone.press("Escape");
  const second = page.locator(".detected-trigger").nth(1);
  await second.scrollIntoViewIfNeeded();
  const before = (await second.boundingBox())!.y;
  await second.click();
  await expect(second).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".detected-editor")).toHaveCount(1);
  expect(Math.abs((await second.boundingBox())!.y - before)).toBeLessThan(2);
});

test("a converted time that happens twice shows its offset", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "chronoshift.preferences.v1",
      JSON.stringify({ target: "America/New_York" }),
    ),
  );
  await page.goto("/");
  const input = page.getByLabel("Message with a date or time");
  await input.fill("Nov 1, 2026 5:30am-6:30am UTC");
  await expect(page.locator(".target-offset")).toHaveText([
    /UTC-04:00/,
    /UTC-05:00/,
  ]);
  await input.fill("Nov 2, 2026 5:30am-6:30am UTC");
  await expect(page.locator(".result-date").first()).toContainText("2 Nov");
  await expect(page.locator(".target-offset")).toHaveCount(0);
});

test.describe("other calendars", () => {
  test.use({ locale: "fa-IR" });
  test("the reading and its fields both use Gregorian dates", async ({
    page,
  }) => {
    await open(page, "April 9, 2026 3pm UTC", "24");
    await expect(part(page, "month")).toHaveAttribute("aria-valuenow", "4");
    await expect(page.locator(".detected-trigger")).toContainText("آوریل");
    await expect(part(page, "year")).toHaveAttribute("aria-valuenow", "2026");
  });
});

for (const design of [undefined, "aqua"])
  for (const theme of ["dark", "light"])
    test(`the editor is accessible and contained: ${design ?? "original"} ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 280, height: 800 });
      await page.addInitScript(
        (value) =>
          localStorage.setItem(
            "chronoshift.preferences.v1",
            JSON.stringify(value),
          ),
        { design, theme, hourCycle: "12", target: "UTC" },
      );
      await page.goto("/");
      await page
        .getByLabel("Message with a date or time")
        .fill("2026-04-09T23:59:59.123+00:00");
      await page.getByRole("button", { name: /^Edit date/ }).click();
      await expect(part(page, "second")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const { violations } = await new AxeBuilder({ page })
        .include(".detected-time")
        .analyze();
      expect(violations).toEqual([]);
    });

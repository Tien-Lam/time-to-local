import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { choose } from "./choices";

const KEY = "chronoshift.preferences.v1";
const MESSAGE =
  "Raid is April 11, 2026 8pm EST. Vote by April 14, 2026 3pm CST.";

async function open(page: Page, preferences: object = {}) {
  await page.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
      Object.defineProperty(navigator, "clipboard", {
        value: {
          readText: async () => (window as any).__clipboard,
          writeText: async (value: string) => {
            (window as any).__copied = value;
          },
        },
      });
    },
    [
      KEY,
      JSON.stringify({
        target: "Australia/Sydney",
        hourCycle: "24",
        ...preferences,
      }),
    ],
  );
  await page.clock.setFixedTime(new Date("2026-04-09T03:00:00Z"));
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-app-ready", "true");
}
const rewritten = (page: Page) => page.locator(".rewritten");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const copied = (page: Page) => page.evaluate(() => (window as any).__copied);

test("a sent message shows its times converted, and copies that way", async ({
  page,
}) => {
  await open(page);
  const input = page.locator("#message");
  await input.fill(MESSAGE);
  await expect(page.locator(".hero-time")).toHaveCount(3);
  await expect(rewritten(page)).toHaveCount(0);
  await button(page, "Send").click();
  // Sydney is on UTC+10 in April, after its clocks move back.
  await expect(rewritten(page)).toHaveText(
    "Raid is 11:00 Sunday 12 Apr. Vote by April 14, 2026 3pm CST.",
  );
  await expect(page.locator(".passage-open")).toHaveText(
    "April 14, 2026 3pm CST",
  );
  await expect(
    page.getByRole("heading", { name: "Your message in Sydney time" }),
  ).toBeFocused();
  await expect(input).toBeHidden();
  await button(page, "Copy message").click();
  expect(await copied(page)).toBe(
    "Raid is 11:00 Sunday 12 Apr (Sydney time). Vote by April 14, 2026 3pm CST.",
  );

  // Another timezone rewrites the message where it stands.
  await choose(page, "Time format", "12");
  await expect(rewritten(page)).toContainText("11:00 am Sunday 12 Apr");

  await button(page, "Show as sent").click();
  await expect(input).toBeVisible();
  await expect(input).toHaveValue(MESSAGE);
  await expect(button(page, "Send")).toBeFocused();
});

test("saying what CST means settles the message and its sky", async ({
  page,
}) => {
  await open(page);
  await page.locator("#message").fill(MESSAGE);
  await button(page, "Send").click();
  await expect(page.getByText("CST could mean two places.")).toBeVisible();
  await expect(page.locator(".reading-label")).toHaveText([
    "If CST is US Central",
    "If CST is China",
  ]);
  await button(page, "China").click();
  await expect(page.getByText("CST read as China time.")).toBeVisible();
  await expect(page.locator(".hero-time")).toHaveText(["11:00", "17:00"]);
  await expect(rewritten(page)).toHaveText(
    "Raid is 11:00 Sunday 12 Apr. Vote by 17:00 Tuesday 14 Apr.",
  );
  const change = button(page, "Change what CST means");
  await expect(change).toBeFocused();
  await change.press("Enter");
  await expect(page.locator(".hero-time")).toHaveCount(3);
  await expect(page.locator(".passage-open")).toHaveCount(1);
  // Another message asks again.
  await button(page, "China").click();
  await button(page, "Show as sent").click();
  await page.locator("#message").fill("April 14, 2026 3pm CST");
  await expect(page.getByText("CST could mean two places.")).toBeVisible();
});

test("a pasted message is finished, and one without a time can be corrected", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(
    () => ((window as any).__clipboard = "April 9, 2026 3pm UTC, sharp"),
  );
  await button(page, "Paste").click();
  await expect(rewritten(page)).toHaveText("01:00 Friday 10 Apr, sharp");
  await page.evaluate(() => ((window as any).__clipboard = "nothing here"));
  await button(page, "Paste another").click();
  await expect(page.getByRole("alert")).toContainText("No time found");
  await expect(page.locator("#message")).toBeVisible();
  await expect(page.locator("#message")).toHaveValue("nothing here");
});

test("correcting a time below its sky corrects the message", async ({
  page,
}) => {
  await open(page);
  await page.locator("#message").fill("April 9, 2026 3pm UTC, sharp");
  await button(page, "Send").click();
  await page.getByRole("button", { name: /^Edit date, time/ }).click();
  await page.locator('[role="spinbutton"][data-type="hour"]').focus();
  await page.keyboard.type("16");
  await expect(rewritten(page)).toHaveText("02:00 Friday 10 Apr, sharp");
});

test("a long message scrolls by itself and leaves its skies in reach", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page
    .locator("#message")
    .fill(
      `April 9, 2026 3pm UTC. ${"Bring food, water and a friend. ".repeat(120)}`,
    );
  await button(page, "Send").click();
  const message = page.getByRole("group", { name: "Converted message" });
  await expect(message).toBeVisible();
  expect((await message.boundingBox())!.height).toBeLessThanOrEqual(430);
  await message.focus();
  await page.keyboard.press("End");
  await expect
    .poll(() => message.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
});

test("either sky's sun or moon sets the time", async ({ page }) => {
  await open(page, { pickFrom: "UTC", pickTo: "Asia/Tokyo" });
  await page.goto("/#time");
  const here = page.getByRole("slider", { name: "Time of day", exact: true });
  const there = page.getByRole("slider", { name: "Time in Tokyo" });
  const times = page.locator(".simple-converter .hero-time");
  await here.fill("360");
  // Tokyo is on UTC+9.
  await expect(times).toHaveText(["06:00", "15:00"]);
  await expect(there).toHaveValue("900");
  await there.fill("1200");
  await expect(times).toHaveText(["11:00", "20:00"]);
  // A drag that starts on the sun ends where the pointer does.
  await there.scrollIntoViewIfNeeded();
  const box = (await there.boundingBox())!;
  const at = (hour: number) =>
    box.x + 24 + ((box.width - 48) * hour * 60) / 1439;
  const y = box.y + box.height / 2;
  await page.mouse.move(at(20), y);
  await page.mouse.down();
  await page.mouse.move(at(16), y, { steps: 4 });
  await page.mouse.move(at(9), y, { steps: 4 });
  await page.mouse.up();
  await expect(times).toHaveText(["00:00", "09:00"]);
  await button(page, "15 minutes earlier").click();
  await expect(times).toHaveText(["23:45", "08:45"]);
  await expect(page.locator(".simple-converter .result-date")).toHaveText([
    "Wed, 8 Apr 2026",
    "Thu, 9 Apr 2026",
  ]);
});

test("keyboard focus stays with the message as its view turns", async ({
  page,
}) => {
  await open(page);
  const input = page.locator("#message");
  const heading = page.locator("#input-title");
  // The browser's own paste, from this page's own text.
  const pasteText = (text: string) =>
    input.evaluate((element: HTMLTextAreaElement, text) => {
      element.focus();
      element.select();
      element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true }));
      document.execCommand("insertText", false, text);
    }, text);
  await pasteText("April 9, 2026 3pm UTC");
  await expect(rewritten(page)).toBeVisible();
  await expect(heading).toBeFocused();
  await page.evaluate(() => ((window as any).__clipboard = "nothing here"));
  await button(page, "Paste another").focus();
  await page.keyboard.press("Enter");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("nothing here");

  await pasteText("April 9, 2026 3pm UTC");
  await expect(heading).toBeFocused();
  // Text without a time can be corrected where it is.
  await button(page, "Show as sent").click();
  await pasteText("nothing here either");
  await expect(page.getByRole("alert")).toContainText("No time found");
  await expect(input).toBeFocused();
  await pasteText("April 9, 2026 3pm UTC");
  await expect(heading).toBeFocused();
  await page.goto("/#about");
  await expect(page.locator("#about-title")).toBeFocused();
  await page.goBack();
  await expect(heading).toBeFocused();

  // Without clipboard access the message box is where to paste.
  await page.evaluate(() => {
    navigator.clipboard.readText = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await button(page, "Paste another").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("April 9, 2026 3pm UTC");
  // Pasting there replaces the old message.
  await page.keyboard.insertText("April 9, 2026 4pm UTC");
  await expect(input).toHaveValue("April 9, 2026 4pm UTC");
});

test("a paste that changes nothing leaves the message box open", async ({
  page,
}) => {
  await open(page);
  const input = page.locator("#message");
  await input.focus();
  // An image: a paste event, and no input after it.
  await input.evaluate((element) =>
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true })),
  );
  await page.keyboard.type("April 9, 2026 3pm UTC");
  await expect(input).toHaveValue("April 9, 2026 3pm UTC");
  await expect(page.locator(".hero-time")).toHaveCount(1);
  await expect(input).toBeFocused();
});

test("answers about am or pm outlive a corrected date", async ({ page }) => {
  await open(page);
  await page.locator("#message").fill("Raid from 9 to 11 EST April 20 2026");
  await button(page, "Send").click();
  await button(page, "Starting pm").click();
  await expect(page.locator(".hero-time")).toHaveCount(2);
  await page
    .getByRole("button", { name: /^Edit date, time/ })
    .first()
    .click();
  await page.locator('[role="spinbutton"][data-type="day"]').first().focus();
  await page.keyboard.type("21");
  await expect(page.locator(".result-date").first()).toContainText("22 Apr");
  await expect(page.locator(".hero-time")).toHaveCount(2);
  await expect(rewritten(page)).toHaveText(
    "Raid from 12:00 Wednesday 22 Apr to 14:00",
  );
});

test("a picked time moves through both changes of the clocks", async ({
  page,
}) => {
  await open(page, { pickFrom: "America/New_York", pickTo: "UTC" });
  await page.goto("/#time");
  const there = page.getByRole("slider", { name: /^Time in UTC/ });
  const times = page.locator(".simple-converter .hero-time");
  const setDate = async (day: string, month: string) => {
    await page.locator('[role="spinbutton"][data-type="day"]').focus();
    await page.keyboard.type(day);
    await page.locator('[role="spinbutton"][data-type="month"]').focus();
    await page.keyboard.type(month);
  };
  // New York's clocks move back at 06:00 UTC on 1 November 2026.
  await setDate("01", "11");
  await page.getByRole("slider", { name: "Time of day" }).fill("0");
  await expect(times).toHaveText(["00:00", "04:00"]);
  await there.fill("345");
  await expect(times).toHaveText(["01:45", "05:45"]);
  await expect(page.getByText("First occurrence")).toBeVisible();
  await there.focus();
  for (const [here, utc] of [
    ["01:00", "06:00"],
    ["01:15", "06:15"],
    ["01:30", "06:30"],
    ["01:45", "06:45"],
    ["02:00", "07:00"],
  ]) {
    await page.keyboard.press("ArrowRight");
    await expect(times).toHaveText([here, utc]);
    await expect(there).toBeFocused();
  }
  // Leaving the repeated hour from its second sky keeps that slider's focus.
  await page.getByRole("slider", { name: "Time of day" }).fill("105");
  await expect(times).toHaveText(["01:45", "05:45", "06:45"]);
  await there.nth(1).focus();
  await page.keyboard.press("ArrowRight");
  await expect(times).toHaveText(["02:00", "07:00"]);
  await expect(there).toBeFocused();

  // The step buttons go through that hour too.
  for (const [here, utc] of [
    ["01:45", "06:45"],
    ["01:30", "06:30"],
  ]) {
    await button(page, "15 minutes earlier").click();
    await expect(times).toHaveText([here, utc]);
  }

  // They skip 2:00 to 3:00 on 8 March.
  await page.getByRole("button", { name: "Swap timezones" }).click();
  await setDate("08", "03");
  const newYork = page.getByRole("slider", { name: "Time in New York" });
  await page.getByRole("slider", { name: "Time of day" }).fill("405");
  await expect(times).toHaveText(["06:45", "01:45"]);
  await newYork.focus();
  await page.keyboard.press("ArrowRight");
  await expect(times).toHaveText(["07:00", "03:00"]);
  await page.keyboard.press("ArrowLeft");
  await expect(times).toHaveText(["06:45", "01:45"]);
});

test("the sun and moon keep clear of the text at every width", async ({
  page,
}) => {
  await open(page);
  await page
    .locator("#message")
    .fill(
      "April 9, 2026 2am UTC, April 9, 2026 5am UTC, April 9, 2026 3pm UTC",
    );
  await expect(page.locator(".hero-time")).toHaveCount(3);
  for (const [width, size] of [
    [280, 16],
    [320, 16],
    [390, 32],
    [480, 16],
    [640, 16],
    [780, 16],
    [820, 16],
    [1280, 32],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${size}px`;
    }, size);
    const covered = await page.locator(".sky").evaluateAll((skies) =>
      skies.flatMap((sky) => {
        const body = sky.querySelector(".sky-body")!.getBoundingClientRect();
        const air = sky.querySelector(".sky-air")!.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(sky.querySelector(".sky-text")!);
        const hit = [...text.getClientRects()].some(
          (rect) =>
            rect.width > 0 &&
            rect.right > body.left &&
            rect.left < body.right &&
            rect.bottom > body.top &&
            rect.top < body.bottom,
        );
        return hit || body.top < air.top || body.right > air.right
          ? [sky.textContent]
          : [];
      }),
    );
    expect(covered, `${width}px wide, ${size}px text`).toEqual([]);
  }
});

for (const design of ["command", "aqua"])
  for (const theme of ["light", "dark"])
    test(`the converted message is accessible and contained: ${design} ${theme}`, async ({
      page,
    }) => {
      await open(page, { design, theme });
      await page.locator("#message").fill(MESSAGE);
      await button(page, "Send").click();
      await expect(rewritten(page)).toBeVisible();
      for (const width of [280, 390, 820, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        for (const size of [16, 32]) {
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, size);
          const spilled = await page.evaluate(() => {
            const wide = document.documentElement.scrollWidth > innerWidth;
            const cut = [
              ...document.querySelectorAll<HTMLElement>(
                ".sky-text, .sky-ground, .rewritten, .message-actions button",
              ),
            ]
              .filter((element) => element.scrollWidth > element.clientWidth)
              .map((element) => element.className);
            return [...(wide ? ["page"] : []), ...cut];
          });
          expect(spilled, `${width}px wide, ${size}px text`).toEqual([]);
        }
      }
      await page.evaluate(() =>
        document.documentElement.style.removeProperty("font-size"),
      );
      const { violations } = await new AxeBuilder({ page })
        .exclude("footer")
        .analyze();
      expect(violations).toEqual([]);
    });

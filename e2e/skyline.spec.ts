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

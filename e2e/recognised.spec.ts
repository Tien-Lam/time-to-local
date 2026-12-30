import { expect, test } from "@playwright/test";

test("a typed time shows what was recognised above a phone's keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await page.goto("/");
  const message = page.getByLabel("Message with a date or time");
  await message.fill("4pm tokyo");
  const source = page.locator(".sky-source p");
  await expect(source).toHaveText("From 4:00 pm Tokyo");
  await expect(page.locator(".sky-city")).toHaveText("in Sydney");
  // About what Android's keyboard leaves of this screen.
  const keyboard = 540;
  for (const shown of [source, page.locator(".sky .hero-time")]) {
    const box = (await shown.boundingBox())!;
    expect(box.y + box.height).toBeLessThan(keyboard);
  }
  expect(
    await source.evaluate((node) =>
      parseFloat(getComputedStyle(node).fontSize),
    ),
  ).toBeGreaterThanOrEqual(20);

  // A place is called what the message calls it, not after its timezone.
  await message.fill("boston 7pm");
  await expect(source).toHaveText("From 7:00 pm Boston");
  await message.fill("7pm");
  await expect(page.locator(".zone-missing")).toBeVisible();
});

test("a sent message replaces the place along with its time", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByLabel("Message with a date or time")
    .fill("Raid at 4pm tokyo, bring food");
  await expect(page.locator(".sky-source")).toBeVisible();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".rewritten")).toHaveText(
    /^Raid at 6:00 pm \w+ \d+ \w+, bring food$/,
  );
});

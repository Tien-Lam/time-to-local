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
const wheel = (page: Page, name: string) =>
  page.getByRole("spinbutton", { name, exact: true });
/** Text of the row that is actually under the band. */
const centred = (page: Page, name: string) =>
  wheel(page, name).evaluate((element) => {
    const box = element.getBoundingClientRect();
    const middle = box.top + box.height / 2;
    return [...element.children].find((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return top <= middle && bottom > middle;
    })?.textContent;
  });

test("the wheels open on the detected reading and convert each change", async ({
  page,
}) => {
  await open(page, "April 9, 2026 3pm in Tokyo");
  for (const [name, text] of [
    ["Day", "9"],
    ["Month", "Apr"],
    ["Year", "2026"],
    ["Hour", "3"],
    ["Minute", "00"],
    ["AM or PM", "pm"],
  ]) {
    await expect(wheel(page, name)).toHaveAttribute("aria-valuetext", text);
    await expect.poll(() => centred(page, name)).toBe(text);
  }
  await wheel(page, "Hour").press("ArrowDown");
  await expect(page.locator(".hero-time")).toHaveText("7:00 am");
  await expect.poll(() => centred(page, "Hour")).toBe("4");
  // Typing keeps the afternoon, and passing noon changes it.
  await wheel(page, "Hour").press("1");
  await wheel(page, "Hour").press("1");
  await expect(page.locator(".hero-time")).toHaveText("2:00 pm");
  await wheel(page, "Hour").press("ArrowDown");
  await expect(wheel(page, "AM or PM")).toHaveAttribute("aria-valuetext", "am");
  await wheel(page, "Minute").focus();
  await page.keyboard.type("45");
  await expect(page.locator(".hero-time")).toHaveText("3:45 pm");
  await wheel(page, "Year").focus();
  await page.keyboard.type("2027");
  await expect(page.locator(".result-date")).toContainText("2027");
  await expect.poll(() => centred(page, "Year")).toBe("2027");

  await page.getByRole("button", { name: "Undo edit" }).click();
  await expect(page.locator(".hero-time")).toHaveText("6:00 am");
  await expect.poll(() => centred(page, "Year")).toBe("2026");
  await expect.poll(() => centred(page, "Hour")).toBe("3");
  await wheel(page, "Hour").press("Escape");
  await expect(page.locator(".wheel")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Edit date/ })).toBeFocused();
});

test("scrolling, tapping and dragging a wheel choose the centred row", async ({
  page,
}, info) => {
  await open(page, "April 9, 2026 3pm UTC", "24");
  const hour = wheel(page, "Hour");
  await expect.poll(() => centred(page, "Hour")).toBe("15");
  await hour.evaluate((element) => {
    const row = parseFloat(getComputedStyle(element.children[0]).height);
    element.dispatchEvent(new Event("touchstart", { bubbles: true }));
    element.scrollBy({ top: row * 3 });
  });
  // Nothing is chosen until the finger lifts, however long it rests.
  await page.waitForTimeout(300);
  await expect(page.locator(".hero-time")).toHaveText("15:00");
  await hour.evaluate((element) =>
    element.dispatchEvent(new Event("touchcancel", { bubbles: true })),
  );
  await expect(page.locator(".hero-time")).toHaveText("18:00");
  const box = (await hour.boundingBox())!;
  await hour.click({ position: { x: box.width / 2, y: box.height / 2 + 30 } });
  await expect(page.locator(".hero-time")).toHaveText("19:00");
  await expect.poll(() => centred(page, "Hour")).toBe("19");
  if (/emulation/.test(info.project.name)) return;
  await hour.scrollIntoViewIfNeeded();
  const now = (await hour.boundingBox())!;
  const x = now.x + now.width / 2,
    y = now.y + now.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 40, { steps: 4 });
  await page.mouse.move(x, y + 72, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator(".hero-time")).toHaveText("17:00");
  await expect.poll(() => centred(page, "Hour")).toBe("17");
});

// DIAGNOSTIC, removed before merging.
for (const shift of [0, 1])
  test(`trail of a repeated mouse drag, shifted ${shift}`, async ({
    page,
  }, info) => {
    test.skip(/emulation/.test(info.project.name), "Mouse dragging");
    await open(page, "April 9, 2026 7pm UTC", "24");
    const hour = wheel(page, "Hour");
    await expect.poll(() => centred(page, "Hour")).toBe("19");
    await hour.scrollIntoViewIfNeeded();
    const now = (await hour.boundingBox())!;
    const x = now.x + now.width / 2,
      y = now.y + now.height / 2;
    await hour.evaluate((element) => {
      const trail: string[] = ((window as any).trail = []);
      const row = parseFloat(getComputedStyle(element.children[0]).height);
      const start = performance.now();
      const log = (event: Event) =>
        trail.push(
          `${Math.round(performance.now() - start)} ${event.type} y=${(event as PointerEvent).clientY} b=${(event as PointerEvent).buttons} in=${element.contains(event.target as Node)} top=${(element.scrollTop / row).toFixed(2)} now=${element.getAttribute("aria-valuetext")} hero=${document.querySelector(".hero-time")?.textContent}`,
        );
      for (const type of [
        "pointerdown",
        "pointermove",
        "pointerup",
        "pointercancel",
        "gotpointercapture",
        "lostpointercapture",
        "click",
        "dragstart",
        "scroll",
      ])
        document.addEventListener(type, log, true);
    });
    for (const expected of ["17:00", "15:00"]) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + 72, { steps: 4 });
      if (shift)
        await hour.evaluate((element) => {
          element.scrollTop += 36;
        });
      await page.mouse.up();
      await page.waitForTimeout(1200);
      console.log(
        `TRAIL ${info.project.name} shift=${shift} box=${now.y},${now.height} expected=${expected}\n` +
          (await page.evaluate(() =>
            (window as any).trail.splice(0).join("\n"),
          )),
      );
    }
    await expect(page.locator(".hero-time")).toHaveText("15:00");
  });

test("a second drag starts from the row the first one chose", async ({
  page,
}, info) => {
  test.skip(/emulation/.test(info.project.name), "Mouse dragging");
  await open(page, "April 9, 2026 7pm UTC", "24");
  const hour = wheel(page, "Hour");
  await expect.poll(() => centred(page, "Hour")).toBe("19");
  await hour.scrollIntoViewIfNeeded();
  // Both drags in one task, with the wheel moved between them as Safari does.
  await hour.evaluate((element) => {
    const row = parseFloat(getComputedStyle(element.children[0]).height);
    const send = (type: string, clientY: number) =>
      element.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 1,
          pointerType: "mouse",
          button: type === "pointermove" ? -1 : 0,
          buttons: 1,
          clientY,
        }),
      );
    element.setPointerCapture = () => {};
    send("pointerdown", 100);
    send("pointermove", 100 + row * 2);
    send("lostpointercapture", 100 + row * 2);
    element.scrollTop += row * 2;
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        send("pointerdown", 100);
        send("pointermove", 100 + row * 2);
        send("lostpointercapture", 100 + row * 2);
        send("pointerup", 100 + row * 2);
        resolve();
      }),
    );
  });
  await expect(page.locator(".hero-time")).toHaveText("15:00");
  await expect.poll(() => centred(page, "Hour")).toBe("15");
});

test("days follow the month and a skipped hour is explained", async ({
  page,
}) => {
  await open(page, "January 31, 2026 5am Australia/Sydney", "24");
  await wheel(page, "Month").press("f");
  await expect(wheel(page, "Day")).toHaveAttribute("aria-valuetext", "28");
  await expect.poll(() => centred(page, "Day")).toBe("28");
  await wheel(page, "Month").press("o");
  await wheel(page, "Day").press("4");
  await wheel(page, "Hour").press("2");
  await expect(page.locator(".result .warning")).toContainText(
    "02:00 doesn’t exist in Sydney",
  );
  await expect(page.locator(".live-indicator")).toHaveText("Check time");
  await expect(page.locator(".hero-time")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Copy / })).toHaveCount(0);
  await wheel(page, "Hour").press("ArrowDown");
  await expect(page.locator(".hero-time")).toHaveText("16:00");
});

test("the wheels stay in place while an edit becomes ambiguous", async ({
  page,
}) => {
  await open(page, "April 5, 2026 5am Australia/Sydney", "24");
  await wheel(page, "Hour").focus();
  await page.keyboard.type("2");
  await expect(page.locator(".hero-time")).toHaveText(["15:00", "16:00"]);
  await expect(wheel(page, "Hour")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".hero-time")).toHaveText(["17:00"]);
  await expect(wheel(page, "Hour")).toBeFocused();
});

test("a new message discards edits, and a new source timezone keeps them", async ({
  page,
}) => {
  await open(page, "April 9, 2026 3pm", "24");
  await wheel(page, "Hour").press("ArrowDown");
  await expect(page.locator(".hero-time")).toHaveText("06:00");
  await page.getByRole("button", { name: /More options/ }).click();
  await page.getByRole("combobox", { name: "Source timezone" }).fill("UTC");
  await page.keyboard.press("Tab");
  await expect(page.locator(".hero-time")).toHaveText("16:00");
  await page
    .getByLabel("Message with a date or time")
    .fill("April 9, 2026 3pm UTC!");
  await expect(page.locator(".hero-time")).toHaveText("15:00");
  await expect(page.locator(".wheel")).toHaveCount(0);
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
  await wheel(page, "Hour").press("ArrowDown");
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
  await wheel(page, "Hour").press("ArrowDown");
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
  await expect(wheel(page, "Hour")).toBeVisible();
  await expect(zoneField(page)).toHaveCount(0);
  await page.getByLabel("Message with a date or time").fill("April 9, 2026");
  await page.getByRole("button", { name: /^Edit date:/ }).click();
  await expect(wheel(page, "Day")).toBeVisible();
  await expect(zoneField(page)).toHaveCount(0);
});

test("a range can be corrected end by end", async ({ page }) => {
  await open(page, "April 9, 2026 9am-11am UTC", "24");
  await wheel(page, "Day").press("ArrowDown");
  await expect(page.locator(".result-date")).toHaveText([
    "Fri, 10 Apr 2026",
    "Fri, 10 Apr 2026",
  ]);
  await wheel(page, "Hour").focus();
  await page.keyboard.type("13");
  await expect(page.locator(".hero-time")).toHaveText(["13:00", "11:00"]);
  await expect(
    page.getByText("This range ends before it starts"),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /^Edit date/ })
    .last()
    .click();
  await expect(page.getByRole("spinbutton", { name: "Hour" })).toHaveCount(1);
  await wheel(page, "Hour").focus();
  await page.keyboard.type("14");
  await expect(page.locator(".hero-time")).toHaveText(["13:00", "14:00"]);
  await expect(page.getByText("This range ends before it starts")).toHaveCount(
    0,
  );
});

/**
 * Leave a wheel moving, as a flick does. With `atPress` it moves as the next
 * press arrives, so a slow machine cannot let it come to rest first.
 */
const flick = (page: Page, name: string, rows: number, atPress = false) =>
  wheel(page, name).evaluate(
    (element, { rows, atPress }) => {
      const move = () => {
        const row = parseFloat(getComputedStyle(element.children[0]).height);
        // Real input arrives first and takes over from the opening position.
        element.dispatchEvent(new WheelEvent("wheel", { deltaY: 1 }));
        // Between rows, as while turning, instead of snapped to one.
        if (rows % 1) (element as HTMLElement).style.scrollSnapType = "none";
        element.scrollBy({ top: row * rows, behavior: "instant" });
        if (atPress) element.dispatchEvent(new Event("scroll"));
      };
      if (atPress)
        window.addEventListener("pointerdown", move, {
          capture: true,
          once: true,
        });
      else move();
    },
    { rows, atPress },
  );

test("a chosen row survives a browser that keeps moving the wheel", async ({
  page,
}) => {
  await open(page, "April 9, 2026 3pm UTC", "24");
  // A busy page can finish its smooth scroll after the wheel was put in place.
  await wheel(page, "Hour").evaluate((element) => {
    const scrollTo = element.scrollTo.bind(element);
    // Allow the positions in between that a real animation passes.
    (element as HTMLElement).style.scrollSnapType = "none";
    let late = 0;
    element.scrollTo = ((options: ScrollToOptions) => {
      const height = parseFloat(getComputedStyle(element.children[0]).height);
      if (options.behavior === "smooth") {
        scrollTo({ top: options.top! - height / 2, behavior: "instant" });
        late = 1;
      } else {
        scrollTo(options);
        if (late-- > 0)
          setTimeout(() => (element.scrollTop = options.top! + height), 20);
      }
    }) as typeof element.scrollTo;
  });
  await wheel(page, "Hour").press("ArrowDown");
  await expect(page.locator(".hero-time")).toHaveText("16:00");
  // Longer than several settle delays.
  await page.waitForTimeout(700);
  await expect(page.locator(".hero-time")).toHaveText("16:00");
  await expect.poll(() => centred(page, "Hour")).toBe("16");
});

test("acting before a wheel settles uses the row under the band", async ({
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
  await open(page, "April 9, 2026 3pm UTC", "24");
  await flick(page, "Hour", 2.7, true);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".hero-time")).toHaveText("18:00");
  await page.getByRole("button", { name: /^Edit date/ }).click();
  await flick(page, "Hour", 0.7, true);
  await page.getByRole("button", { name: /^Copy / }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__copied))
    .toMatch(/^19:00 /);
  await flick(page, "Hour", 1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".hero-time")).toHaveText("20:00");
});

test("a touch flick commits only where it stops", async ({ page }, info) => {
  test.skip(
    info.project.name !== "android-emulation",
    "Needs Chromium's touch input",
  );
  await open(page, "January 31, 2026 3pm UTC", "24");
  const box = await stillBox(wheel(page, "Month"));
  await page.evaluate(() => {
    const seen: string[] = ((window as any).__seen = []);
    const trigger = document.querySelector(".detected-trigger")!;
    new MutationObserver(() => seen.push(trigger.textContent!)).observe(
      trigger,
      { characterData: true, childList: true, subtree: true },
    );
  });
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const touch = await page.context().newCDPSession(page);
  const send = (type: string, touchPoints: { x: number; y: number }[]) =>
    touch.send("Input.dispatchTouchEvent", { type: type as any, touchPoints });
  await send("touchStart", [{ x, y }]);
  // Two rows over longer than the settle delay, passing February slowly.
  for (let step = 1; step <= 30; step++) {
    await send("touchMove", [{ x, y: y - step * 3 }]);
    await page.waitForTimeout(16);
  }
  await send("touchEnd", []);
  await expect(wheel(page, "Month")).not.toHaveAttribute(
    "aria-valuetext",
    "Jan",
  );
  await page.waitForTimeout(400);
  const seen: string[] = await page.evaluate(() => (window as any).__seen);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatch(/31 Mar|30 Apr|31 May/);
});

test("lifting a finger from a day the new month removed still settles", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "android-emulation",
    "Needs Chromium's touch input",
  );
  await open(page, "January 31, 2026 3pm UTC", "24");
  const box = await stillBox(wheel(page, "Day"));
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const touch = await page.context().newCDPSession(page);
  const send = (type: string, touchPoints: { x: number; y: number }[]) =>
    touch.send("Input.dispatchTouchEvent", { type: type as any, touchPoints });
  await send("touchStart", [{ x, y }]);
  for (let step = 1; step <= 30; step++) {
    await send("touchMove", [{ x, y: y + step * 3 }]);
    // February arrives while the finger is dragging.
    if (step === 8) await wheel(page, "Month").press("f");
  }
  await send("touchEnd", []);
  await expect(wheel(page, "Month")).toHaveAttribute("aria-valuetext", "Feb");
  // Longer than the settle delay, so the wheel has had time to agree.
  await page.waitForTimeout(500);
  const day = await wheel(page, "Day").getAttribute("aria-valuetext");
  expect(await centred(page, "Day")).toBe(day);
  await expect(page.locator(".detected-trigger")).toContainText(
    `${day} Feb 2026`,
  );
});

test("Copy waits for a choice when the turning wheel reveals two", async ({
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
  await open(page, "April 5, 2026 1am Australia/Sydney", "24");
  const copy = page.getByRole("button", { name: /^Copy / }).first();
  const box = await stillBox(copy);
  await flick(page, "Hour", 1, true);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator(".hero-time")).toHaveText(["15:00", "16:00"]);
  expect(await page.evaluate(() => (window as any).__copied)).toBeUndefined();
  await copy.click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__copied))
    .toContain("First occurrence");
});

test("a press lands on its control while the turning wheel commits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 2400 });
  await open(page, "April 5, 2026 1am Australia/Sydney", "24");
  // Entering the repeated hour adds a warning above the wheels.
  const press = async (name: string) => {
    const box = await stillBox(
      page.getByRole(name === "About" ? "link" : "button", { name }).first(),
    );
    await flick(page, "Hour", 1, true);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // Longer than the settle delay: resting on a control must not commit.
    await page.waitForTimeout(200);
    await page.mouse.up();
  };
  await press("Done");
  await expect(page.locator(".wheel")).toHaveCount(0);
  await expect(page.locator(".hero-time")).toHaveText(["15:00", "16:00"]);
  await expect(page.locator(".detected-trigger")).toContainText(
    "02:00 · Sun, 5 Apr 2026",
  );
  await page.getByRole("button", { name: /^Edit date/ }).click();
  await press("About");
  await expect(page.locator("#about-title")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".hero-time")).toHaveText(["17:00"]);
});

test("leaving for About never invents a time, and the wheels return in step", async ({
  page,
}) => {
  await open(page, "April 9, 2026 3pm UTC", "24");
  const about = async (hidden: boolean) => {
    await page.evaluate(
      (hash) => (location.hash = hash),
      hidden ? "about" : "converter",
    );
    await expect(page.locator("main[data-app-ready]")).toBeVisible({
      visible: !hidden,
    });
  };
  await flick(page, "Hour", 2);
  await about(true);
  // Longer than the settle delay, so a late commit would already be visible.
  await page.waitForTimeout(400);
  await about(false);
  const shown = await wheel(page, "Hour").getAttribute("aria-valuetext");
  expect(["15", "17"]).toContain(shown);
  await expect(page.locator(".hero-time")).toHaveText(`${shown}:00`);
  await expect.poll(() => centred(page, "Hour")).toBe(shown);
  await wheel(page, "Hour").press("PageDown");
  await about(true);
  await about(false);
  const stepped = String(Number(shown) + 5);
  await expect(page.locator(".hero-time")).toHaveText(`${stepped}:00`);
  await expect.poll(() => centred(page, "Hour")).toBe(stepped);
});

test("undo returns to a year outside the usual list after reopening", async ({
  page,
}) => {
  await open(page, "April 9, 1950 3pm UTC", "24");
  await wheel(page, "Year").focus();
  await page.keyboard.type("1980");
  await expect(page.locator(".result-date")).toContainText("1980");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /^Edit date/ }).click();
  await page.getByRole("button", { name: "Undo edit" }).click();
  await expect(page.locator(".result-date")).toContainText("1950");
  await expect.poll(() => centred(page, "Year")).toBe("1950");
});

for (const [width, height] of [
  [390, 844],
  // The whole page fits on this screen, so it cannot scroll by itself.
  [1440, 1200],
])
  test(`the wheels hold their place when an edit adds or settles alternatives: ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, "Nov 1, 2026 12:30am in New York");
    const hour = wheel(page, "Hour");
    await hour.focus();
    await expect.poll(() => centred(page, "Hour")).toBe("12");
    const before = (await hour.boundingBox())!.y;
    // Clocks move back at 2am, so 1:30 happens twice and shows both readings.
    for (const [key, count] of [
      ["1", 2],
      ["3", 1],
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
  test("the reading and its wheels both use Gregorian dates", async ({
    page,
  }) => {
    await open(page, "April 9, 2026 3pm UTC", "24");
    const month = await wheel(page, "Month").getAttribute("aria-valuetext");
    expect(month).toBe("آوریل");
    await expect(page.locator(".detected-trigger")).toContainText("آوریل");
    await expect(wheel(page, "Year")).toHaveAttribute("aria-valuenow", "2026");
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
      await expect(wheel(page, "Second")).toBeVisible();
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

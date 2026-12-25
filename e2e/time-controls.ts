import type { Page } from "@playwright/test";

/** Phones get wheels where a mouse gets arrows. */
export const usesTouch = (page: Page) =>
  page.evaluate(() => matchMedia("(pointer: coarse)").matches);

/** Clicks the arrow over or under one part of a date or time. */
export const step = (page: Page, part: string, direction: 1 | -1) =>
  page.locator(`[data-part="${part}"] [data-step="${direction}"]`).click();

export const wheel = (page: Page, name: string) =>
  page.locator(`[data-wheel="${name}"]`);

/** Text of the row that is actually under the band. */
export const wheelRow = (page: Page, name: string) =>
  wheel(page, name).evaluate((element) => {
    const box = element.getBoundingClientRect();
    const middle = box.top + box.height / 2;
    return [...element.children].find((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return top <= middle && bottom > middle;
    })?.textContent;
  });

/**
 * Leave a wheel moving, as a flick does. With `atPress` it moves as the next
 * press arrives, so a slow machine cannot let it come to rest first.
 */
export const flick = (
  page: Page,
  name: string,
  rows: number,
  atPress = false,
) =>
  wheel(page, name).evaluate(
    (element, { rows, atPress }) => {
      const move = () => {
        const row = parseFloat(getComputedStyle(element.children[0]).height);
        // Real input arrives first and takes over from the opening position.
        element.dispatchEvent(
          new WheelEvent("wheel", { deltaY: 1, bubbles: true }),
        );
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

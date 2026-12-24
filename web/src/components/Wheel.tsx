import { useEffect, useLayoutEffect, useRef } from "react";

export interface WheelItem {
  text: string;
  value: number;
  /** Typed digits prefer the same period, so 4 stays in the afternoon. */
  period?: number;
}

// Enough turns that a hard flick cannot reach the end before it recenters.
const TURNS = 5;
const SETTLE_MS = 120;
/** How often a wheel is put back on its row before its position is accepted. */
const MAX_RETURNS = 5;

const modulo = (value: number, size: number) => ((value % size) + size) % size;

/**
 * A spinning column backed by native scrolling, so touch keeps its own momentum.
 * Assistive technology and the keyboard use it as a spin button.
 */
export function Wheel({
  label,
  items,
  index,
  cyclic = false,
  onChange,
}: {
  label: string;
  items: WheelItem[];
  index: number;
  cyclic?: boolean;
  onChange: (index: number) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const count = items.length;
  const turns = cyclic ? TURNS : 1;
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settleFrame = useRef(0);
  /** Row the component itself is scrolling to; its events are not choices. */
  const target = useRef<number>(undefined);
  /** Row a press stopped the user's own movement on, not committed yet. */
  const stopped = useRef<number>(undefined);
  const returns = useRef(0);
  const animate = useRef(false);
  const touching = useRef(false);
  /** A pointer is down somewhere on the page. */
  const pressing = useRef(false);
  /** The wheel moved and its row is not committed yet. */
  const pending = useRef(false);
  const drag = useRef<{
    y: number;
    top: number;
    /** Where the pointer has put the wheel. */
    at: number;
    moved: boolean;
  }>(undefined);
  const typed = useRef({ text: "", at: 0 });
  const latest = useRef({ index, count, onChange });
  latest.current = { index, count, onChange };

  /** Zero while the page is hidden, when offsets read as the first row. */
  const rowHeight = () => {
    const wheel = element.current;
    if (!wheel?.clientHeight) return 0;
    // The used height, unlike a bounding box, ignores the tilt of far rows.
    return parseFloat(getComputedStyle(wheel.firstElementChild!).height) || 0;
  };
  const middle = Math.floor(turns / 2) * count;

  function scrollToRow(row: number, smooth: boolean) {
    const wheel = element.current;
    const height = rowHeight();
    if (!wheel || !height) return;
    const top = row * height;
    if (Math.abs(wheel.scrollTop - top) < 1) {
      target.current = undefined;
      return;
    }
    target.current = row;
    wheel.scrollTo({
      top,
      behavior:
        smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "smooth"
          : "instant",
    });
  }

  function commit(next: number) {
    if (next === latest.current.index) return;
    latest.current.index = next;
    latest.current.onChange(next);
  }

  /** Read the row under the band once movement stops. */
  function settled() {
    cancelSettle();
    // A commit can move the page, so a control must be released first.
    // Release calls this again.
    if (pressing.current) return;
    pending.current = false;
    const wheel = element.current;
    const height = rowHeight();
    if (!wheel || !height || drag.current?.moved) return;
    if (target.current !== undefined) {
      commitStopped();
      const top = target.current * height;
      if (Math.abs(wheel.scrollTop - top) >= 1) {
        scrollToRow(target.current, false);
        // On a busy page the browser's animation can still move the wheel after
        // this, or hold it a moment longer. Keep the target until it rests there,
        // so that is not a choice.
        if (
          Math.abs(wheel.scrollTop - top) < 1 ||
          returns.current++ < MAX_RETURNS
        ) {
          awaitRest();
          return;
        }
      }
      target.current = undefined;
    }
    returns.current = 0;
    const row = Math.round(wheel.scrollTop / height);
    const next = modulo(row, count);
    // Moving the rows under a resting finger would interrupt its gesture.
    if (cyclic && row !== middle + next && !touching.current)
      scrollToRow(middle + next, false);
    commit(next);
  }

  function cancelSettle() {
    clearTimeout(settle.current);
    cancelAnimationFrame(settleFrame.current);
  }

  function awaitRest() {
    pending.current = true;
    cancelSettle();
    // A busy page can be late to report scrolling. The next frame reports it
    // before this runs, and that starts the wait again.
    settle.current = setTimeout(() => {
      settleFrame.current = requestAnimationFrame(() => {
        // A finger can rest on a row it only passes. Lifting it waits again.
        if (!touching.current) turning.current.settled();
      });
    }, SETTLE_MS);
  }

  function commitStopped() {
    const row = stopped.current;
    stopped.current = undefined;
    if (row !== undefined && row === target.current) commit(modulo(row, count));
  }

  /** Commit the user's own movement now. A chosen row is already committed. */
  function finishTurn() {
    if (!pending.current) return;
    if (target.current === undefined) settled();
    else {
      commitStopped();
      awaitRest();
    }
  }

  /** Stop a turning wheel on the row the user can see. */
  function stop() {
    const height = rowHeight();
    if (!pending.current || !height || target.current !== undefined) return;
    const row = Math.round(element.current!.scrollTop / height);
    scrollToRow(row, false);
    target.current = row;
    stopped.current = row;
  }

  function interrupt() {
    target.current = undefined;
  }

  function choose(next: number) {
    if (next === latest.current.index) return;
    animate.current = true;
    commit(next);
  }

  function step(amount: number) {
    const { index } = latest.current;
    choose(
      cyclic
        ? modulo(index + amount, count)
        : Math.max(0, Math.min(count - 1, index + amount)),
    );
  }

  // Follow values chosen elsewhere: keys, taps, clamped days and Reset.
  useLayoutEffect(() => {
    const height = rowHeight();
    const wheel = element.current;
    const smooth = animate.current;
    animate.current = false;
    if (!wheel || !height) return;
    const current = target.current ?? Math.round(wheel.scrollTop / height);
    if (modulo(current, count) === index && current < count * turns) return;
    let row = middle + index;
    if (cyclic && smooth)
      for (let turn = 0; turn < turns; turn++) {
        const other = turn * count + index;
        if (Math.abs(other - current) < Math.abs(row - current)) row = other;
      }
    scrollToRow(row, smooth);
  }, [index, count, turns]);

  // Text size, rotation and returning from About change or reset the geometry.
  useEffect(() => {
    const wheel = element.current!;
    let height = rowHeight();
    const observer = new ResizeObserver(() => {
      const next = rowHeight();
      if (next === height) return;
      height = next;
      cancelSettle();
      pending.current = false;
      target.current = undefined;
      scrollToRow(
        Math.floor(turns / 2) * latest.current.count + latest.current.index,
        false,
      );
    });
    observer.observe(wheel);
    observer.observe(wheel.firstElementChild!);
    return () => {
      observer.disconnect();
      cancelSettle();
    };
  }, []);

  // Done, Copy, Undo edit or a link must act on the row the user sees, even
  // before a flick comes to rest. The value is committed on release, ahead of
  // the control's own click, so nothing moves out from under the press.
  const turning = useRef({ stop, finishTurn, awaitRest, settled });
  turning.current = { stop, finishTurn, awaitRest, settled };
  useEffect(() => {
    let release: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      clearTimeout(release);
      pressing.current = false;
      turning.current.finishTurn();
    };
    const press = (event: PointerEvent) => {
      // A context menu can swallow the release of any other button.
      if (event.button !== 0) return;
      clearTimeout(release);
      pressing.current = true;
      // Other wheels may keep turning while this one is used.
      if (!(event.target instanceof Element && event.target.closest(".wheel")))
        turning.current.stop();
    };
    // A click follows its release closely. Without one, this may be a touch
    // that just became a scroll, so wait for its wheel to come to rest.
    const released = () => {
      clearTimeout(release);
      release = setTimeout(() => {
        pressing.current = false;
        if (pending.current) turning.current.awaitRest();
      }, SETTLE_MS);
    };
    // The release happened outside the page.
    const moved = (event: PointerEvent) => {
      if (
        pressing.current &&
        event.pointerType === "mouse" &&
        event.buttons === 0
      )
        released();
    };
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("pointerup", released, true);
    document.addEventListener("pointercancel", released, true);
    document.addEventListener("pointermove", moved, true);
    document.addEventListener("click", finish, true);
    document.addEventListener("keydown", finish, true);
    return () => {
      clearTimeout(release);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("pointerup", released, true);
      document.removeEventListener("pointercancel", released, true);
      document.removeEventListener("pointermove", moved, true);
      document.removeEventListener("click", finish, true);
      document.removeEventListener("keydown", finish, true);
    };
  }, []);

  // One mouse-wheel notch would natively skip about three rows.
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const wheel = element.current!;
    const turn = (event: WheelEvent) => {
      if (event.ctrlKey || !event.deltaY) return;
      const notches =
        (event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0;
      if (event.deltaMode === 0 && (!notches || notches % 120 !== 0)) {
        interrupt();
        return;
      }
      event.preventDefault();
      stepRef.current(Math.sign(event.deltaY));
    };
    wheel.addEventListener("wheel", turn, { passive: false });
    return () => wheel.removeEventListener("wheel", turn);
  }, []);

  function type(key: string) {
    const now = Date.now();
    const search = (text: string) => {
      const matches = items.flatMap((item, position) =>
        (
          /^\d+$/.test(text)
            ? item.value === Number(text)
            : item.text.toLowerCase().startsWith(text)
        )
          ? [position]
          : [],
      );
      return (
        matches.find((at) => items[at].period === items[index].period) ??
        matches[0]
      );
    };
    const text =
      (now - typed.current.at < 1200 ? typed.current.text : "") +
      key.toLowerCase();
    // A longer entry that names no row may still be growing, like a year.
    const longest = Math.max(...items.map((item) => String(item.value).length));
    const restart = search(text) === undefined && text.length >= longest;
    typed.current = { text: restart ? key.toLowerCase() : text, at: now };
    const match = search(typed.current.text);
    if (match !== undefined) choose(match);
  }

  return (
    <div
      ref={element}
      className="wheel"
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={Math.min(...items.map((item) => item.value))}
      aria-valuemax={Math.max(...items.map((item) => item.value))}
      aria-valuenow={items[index].value}
      aria-valuetext={items[index].text}
      onScroll={awaitRest}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const steps: Record<string, number> = {
          ArrowUp: -1,
          ArrowDown: 1,
          PageUp: -5,
          PageDown: 5,
        };
        if (event.key in steps) step(steps[event.key]);
        else if (event.key === "Home") choose(0);
        else if (event.key === "End") choose(count - 1);
        else if (/^[\p{L}\p{N}]$/u.test(event.key)) type(event.key);
        else return;
        event.preventDefault();
      }}
      onTouchStart={(event) => {
        touching.current = true;
        interrupt();
        // A shorter month can remove the touched row. Its touch then ends on
        // the row alone, without reaching the wheel.
        const row = event.target;
        const lifted = (end: Event) => {
          touching.current =
            end.type === "touchend" &&
            (end as TouchEvent).targetTouches.length > 0;
          if (touching.current) return;
          row.removeEventListener("touchend", lifted);
          row.removeEventListener("touchcancel", lifted);
          turning.current.awaitRest();
        };
        row.addEventListener("touchend", lifted);
        row.addEventListener("touchcancel", lifted);
      }}
      // Safari can start its own drag and drop on a second press, which takes
      // the pointer away from the wheel.
      onDragStart={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        // A wheel still on its way to a chosen row is dragged from that row:
        // Safari can show another one for a moment.
        const top =
          target.current === undefined
            ? event.currentTarget.scrollTop
            : target.current * rowHeight();
        interrupt();
        drag.current = {
          y: event.clientY,
          top,
          at: top,
          moved: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start) return;
        const distance = event.clientY - start.y;
        if (!start.moved && Math.abs(distance) < 4) return;
        start.moved = true;
        event.currentTarget.dataset.dragging = "true";
        const { scrollHeight, clientHeight } = event.currentTarget;
        start.at = Math.max(
          0,
          Math.min(scrollHeight - clientHeight, start.top - distance),
        );
        event.currentTarget.scrollTop = start.at;
      }}
      onLostPointerCapture={(event) => {
        const wheel = event.currentTarget;
        const { moved, at = 0 } = drag.current ?? {};
        // The click that ends a drag still needs to know it was one.
        setTimeout(() => (drag.current = undefined));
        if (!moved) return;
        delete wheel.dataset.dragging;
        // An earlier animation can still move the wheel on a busy page, so the
        // pointer decides the row and not where the wheel is now.
        const row = Math.round(at / rowHeight());
        scrollToRow(row, true);
        // Safari can snap back to the row it rested on before the drag, which
        // is not a choice either, even when the wheel is already in place.
        target.current = row;
        commit(modulo(row, count));
        awaitRest();
      }}
      onClick={(event) => {
        const height = rowHeight();
        if (drag.current?.moved || !height) return;
        const box = event.currentTarget.getBoundingClientRect();
        step(
          Math.round((event.clientY - box.top - box.height / 2) / height) || 0,
        );
      }}
    >
      {Array.from({ length: turns }, (_, turn) =>
        items.map((item, position) => (
          <div
            className="wheel-row"
            aria-hidden="true"
            key={`${turn}-${position}`}
          >
            {item.text}
          </div>
        )),
      )}
    </div>
  );
}

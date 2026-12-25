import { useEffect, useLayoutEffect, useRef } from "react";

// Enough turns that a hard flick cannot reach the end before it recenters.
const TURNS = 5;
const SETTLE_MS = 120;
/** How often a wheel is put back on its row before its position is accepted. */
const MAX_RETURNS = 5;

const modulo = (value: number, size: number) => ((value % size) + size) % size;

/**
 * A spinning column for a finger. Native scrolling gives it the momentum of the
 * phone it is on. It repeats a field that keyboards and screen readers use, so
 * both of them pass it by.
 */
export function Wheel({
  name,
  items,
  index,
  cyclic = false,
  onChange,
}: {
  name: string;
  items: string[];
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
  /** How far the value moved under a wheel that the user was still turning. */
  const drift = useRef(0);
  /** The row such a move left, on a wheel with ends. */
  const overtaken = useRef<number>(undefined);
  const shown = useRef({ index, items });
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
    // Only a change from elsewhere moves the value under this wheel.
    shown.current.index = next;
    latest.current.onChange(next);
  }

  /** The value that a row now stands for, after any move under the wheel. */
  function valueAt(row: number) {
    const value = modulo(row + drift.current, count);
    const kept = value === overtaken.current;
    drift.current = 0;
    overtaken.current = undefined;
    // Resting on the row that it had was not a choice.
    return kept ? latest.current.index : value;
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
    if (!wheel || !height) return;
    commitStopped();
    if (target.current !== undefined) {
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
    // Moving the rows under a resting finger would interrupt its gesture.
    if (touching.current) return;
    const next = valueAt(row);
    if (row !== middle + next) scrollToRow(middle + next, false);
    commit(next);
    // The present moves on again once the finger is done with it.
    if (document.activeElement === wheel) wheel.blur();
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
    if (row === undefined || row !== target.current) return;
    const next = valueAt(row);
    if (modulo(row, count) !== next) scrollToRow(middle + next, false);
    commit(next);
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

  /** A tap on a row above or below the band brings it there. */
  function step(amount: number) {
    const { index } = latest.current;
    const next = cyclic
      ? modulo(index + amount, count)
      : Math.max(0, Math.min(count - 1, index + amount));
    if (next === index) return;
    animate.current = true;
    commit(next);
  }

  // Follow values chosen elsewhere: typing, taps, other wheels and Now. A list
  // of days that moves along puts another day on the row in use.
  useLayoutEffect(() => {
    const height = rowHeight();
    const wheel = element.current;
    const before = shown.current;
    shown.current = { index, items };
    const smooth = animate.current && before.items === items;
    animate.current = false;
    if (!wheel || !height) return;
    // Another wheel can settle while this one still turns: pm moves the hour by
    // twelve. Keep the turn, and add the move once it comes to rest. A wheel
    // with ends means the row it is turned to, whatever changed.
    const turned =
      touching.current ||
      stopped.current !== undefined ||
      (pending.current && target.current === undefined);
    // Other names for the same hours leave the turn alone too, but a list of
    // days only moves for a choice.
    if (turned && (cyclic || before.items === items)) {
      if (cyclic) drift.current += index - before.index;
      else if (index !== before.index) overtaken.current ??= before.index;
      return;
    }
    const current = target.current ?? Math.round(wheel.scrollTop / height);
    // The first and last turn have an end in sight, so neither is a place to rest.
    const inside = cyclic
      ? current >= count && current < count * (turns - 1)
      : current < count;
    if (modulo(current, count) === index && inside) return;
    let next = middle + index;
    if (cyclic && smooth)
      for (let turn = 0; turn < turns; turn++) {
        const other = turn * count + index;
        if (Math.abs(other - current) < Math.abs(next - current)) next = other;
      }
    scrollToRow(next, smooth);
  }, [index, items, turns]);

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
    const click = (event: MouseEvent) => {
      // A radio button would be drawn again before its own choice arrives.
      if (
        event.target instanceof Element &&
        event.target.closest("label, input")
      )
        setTimeout(finish);
      else finish();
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
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("pointerup", released, true);
    document.addEventListener("pointercancel", released, true);
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", finish, true);
    return () => {
      clearTimeout(release);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("pointerup", released, true);
      document.removeEventListener("pointercancel", released, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", finish, true);
    };
  }, []);

  return (
    <div
      ref={element}
      className="wheel"
      data-wheel={name}
      // Takes focus from a field, so that its keypad closes and the present
      // moment stands still under the finger.
      tabIndex={-1}
      onScroll={awaitRest}
      onWheel={interrupt}
      onTouchStart={(event) => {
        touching.current = true;
        interrupt();
        event.currentTarget.focus({ preventScroll: true });
        // The list can change under the finger. A touch on a row that is gone
        // ends on the row alone, without reaching the wheel.
        const touched = event.target;
        const lifted = (end: Event) => {
          touching.current =
            end.type === "touchend" &&
            (end as TouchEvent).targetTouches.length > 0;
          if (touching.current) return;
          touched.removeEventListener("touchend", lifted);
          touched.removeEventListener("touchcancel", lifted);
          turning.current.awaitRest();
        };
        touched.addEventListener("touchend", lifted);
        touched.addEventListener("touchcancel", lifted);
      }}
      onClick={(event) => {
        const height = rowHeight();
        if (!height) return;
        const box = event.currentTarget.getBoundingClientRect();
        step(
          Math.round((event.clientY - box.top - box.height / 2) / height) || 0,
        );
      }}
    >
      {Array.from({ length: turns }, (_, turn) =>
        items.map((text, position) => (
          <div className="wheel-row" key={`${turn}-${position}`}>
            {text}
          </div>
        )),
      )}
    </div>
  );
}

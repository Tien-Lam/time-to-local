import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { Conversion, ConversionOptions, TimeResult } from "./engine/types";
import { MAX_INPUT } from "./engine/limits";
import { copyText } from "./engine/time";
import { applyEdits, type Edit, type Edits } from "./engine/edits";
import {
  copyRangeText,
  humanDate,
  resultGroups,
  resultSummary,
} from "./engine/presentation";
import {
  applyChoices,
  question,
  questions,
  type Choices as Readings,
} from "./engine/choices";
import { clockName, rewriteMessage, rewrittenText } from "./engine/rewrite";
import { ResultCard } from "./components/Results";
import { ReadingNotes, Rewritten } from "./components/Rewritten";
import { ReadingQuestion } from "./components/ReadingQuestion";
import { CopyFeedback } from "./components/ConvertedTime";
import { resolveZone, zoneName } from "./engine/zones";
import {
  DEFAULTS,
  defaultPreferences,
  type Preferences,
  deviceTimezone,
  loadPreferences,
  resetPreferences,
  savePreferences,
  withChanges,
} from "./platform/preferences";
import {
  clearAbandonedShares,
  consumeShare,
  consumeUpdate,
  preserveForUpdate,
} from "./platform/handoff";
import { setupOffline } from "./platform/offline";
import type { OfflineState } from "./platform/offline";
import {
  diagnostic,
  detailedLogsEnabled,
  setDetailedLogs,
} from "./platform/diagnostics";
import { AppearanceChoice, ZoneChoice } from "./components/Choices";
import { SegmentedChoice } from "./components/SegmentedChoice";
import { DeferredDateChoice } from "./components/DeferredDateChoice";
import { ActionButton } from "./components/ui/ActionButton";
import { ControlIcon } from "./components/ui/ControlIcon";
import { Checkbox } from "./components/ui/Checkbox";
import { StatusIndicator } from "./components/ui/StatusIndicator";
import { Disclosure } from "./components/Disclosure";
import { About, GITHUB_URL } from "./components/About";
import type { PickedTime } from "./engine/pick";
import { SimpleConverter, TIME_FORMATS } from "./components/SimpleConverter";
import { ConverterGuide } from "./components/ConverterGuide";
import { SITE_TITLE } from "./site";
import { PopoverVisibilityContext } from "./components/ResizeSafePopover";
import { useTouchFeedback } from "./components/useTouchFeedback";

const VIEWS = {
  message: { hash: "#converter", title: SITE_TITLE },
  time: { hash: "#time", title: "Pick a time — Time to Local" },
  about: { hash: "#about", title: "About — Time to Local" },
};
type View = keyof typeof VIEWS;
const currentView = (): View =>
  location.hash === VIEWS.about.hash
    ? "about"
    : location.hash === VIEWS.time.hash
      ? "time"
      : "message";

const ZONE_KEYS = ["target", "source", "pickFrom", "pickTo"] as const;
type ZoneKey = (typeof ZONE_KEYS)[number];

/** Examples about a month ahead, so that none of them is in the past. */
function example(index: number): string {
  const ahead = new Date();
  ahead.setDate(ahead.getDate() + 30);
  const date = ahead.toLocaleDateString("en-US", {
    calendar: "gregory",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  return [
    `${date} 3pm in Tokyo`,
    `${date} 9am–11am UTC`,
    "Tomorrow at 3pm in Tokyo",
  ][index % 3];
}
const MESSAGE_COPY = "message";
const RESET_NOTICE = "Preferences reset.";
const UPDATE_STORAGE_WARNING =
  "Copy your message somewhere safe, then clear it before updating. This browser cannot preserve it during a reload.";

export interface AppProps {
  booting?: boolean;
}

export default function App({ booting = false }: AppProps) {
  useTouchFeedback();
  const [initializing, setInitializing] = useState(booting);
  const [text, setText] = useState("");
  const [view, setView] = useState<View>(() =>
    booting ? "message" : currentView(),
  );
  const aboutOpen = view === "about";
  const previousView = useRef(view);
  /** The tab that About returns to. */
  const tab = useRef<Exclude<View, "about">>("message");
  if (view !== "about") tab.current = view;
  /** The tab that any Copy feedback belongs to. */
  const copyTab = useRef(tab.current);
  // Like the message, a picked time stays in memory.
  const [picked, setPicked] = useState<PickedTime>();
  const [entering, setEntering] = useState(
    // Static panels start their CSS-only entrance with the HTML. Hydration
    // retains that presentation instead of hiding/restarting painted content.
    () => booting || !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [prefs, setPrefs] = useState(() =>
    booting ? DEFAULTS : loadPreferences(),
  );
  const savedZones = useRef<Partial<Preferences>>({});
  /** Zones as they were before a name was typed. "Catania" passes through
   * "CAT", which must not stay behind when the rest names no timezone. */
  const settledZones = useRef<Partial<Preferences>>({});
  const typingZone = useRef<ZoneKey>(undefined);
  function typeZone(key: ZoneKey, typing: boolean) {
    if (typing === (typingZone.current === key)) return;
    typingZone.current = typing ? key : undefined;
    settledZones.current[key] = savedZones.current[key];
  }
  /** What this tab last saved or loaded. */
  const savedPrefs = useRef<Preferences>(undefined);
  const [device, setDevice] = useState(() =>
    booting ? "UTC" : deviceTimezone(),
  );
  const [referenceDate, setReferenceDate] = useState("");
  const [referenceReset, setReferenceReset] = useState(0);
  const [detailedLogs, setDetailedLogsChecked] = useState(
    () => !booting && detailedLogsEnabled(),
  );
  const [referenceValid, setReferenceValid] = useState(true);
  const referenceValidity = useRef(true);
  const [composing, setComposing] = useState(false);
  const composition = useRef(false);
  const [conversionRevision, setConversionRevision] = useState(0);
  const [conversion, setConversion] = useState<Conversion>({
    results: [],
    warnings: [],
  });
  // Corrections to detected readings. Like the message, they stay in memory.
  const [edits, setEdits] = useState<Edits>({});
  const [editing, setEditing] = useState<string>();
  // What an unclear part of the message, such as "CST", was said to mean.
  const [readings, setReadings] = useState<Readings>({});
  /** A finished message is shown with its times converted in place. */
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [preferenceError, setPreferenceError] = useState(false);
  const [manualCopy, setManualCopy] = useState("");
  const [pendingImport, setPendingImport] = useState<{
    text: string;
    source: "Shared" | "Clipboard";
  }>();
  const [offline, setOffline] = useState<OfflineState>({ ready: false });
  const [installPrompt, setInstallPrompt] = useState<any>();
  const [installHelp, setInstallHelp] = useState(false);
  const installTrigger = useRef<HTMLButtonElement>(null);
  const installTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!installHelp) return;
    installTitle.current?.focus({ preventScroll: true });
    installTitle.current?.parentElement?.scrollIntoView({ block: "nearest" });
  }, [installHelp]);
  const input = useRef<HTMLTextAreaElement>(null),
    copyField = useRef<HTMLTextAreaElement>(null);
  const resultPanel = useRef<HTMLElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const pastedWhole = useRef(false);
  const inputPanel = useRef<HTMLElement>(null);
  const inputHeading = useRef<HTMLHeadingElement>(null);
  const inputFocused = useRef(false);
  /** Results whose details are unfolded, so a changed setting keeps them so. */
  const openDetails = useRef(new Set<string>());
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [exampleIndex, setExampleIndex] = useState(0);
  const [referenceFocus, setReferenceFocus] = useState(false);
  const [dateOrderHighlighted, setDateOrderHighlighted] = useState(false);
  const [dateControlsRequested, setDateControlsRequested] = useState(false);
  useLayoutEffect(() => {
    if (!booting) return;
    setPrefs(loadPreferences());
    setDevice(deviceTimezone());
    setView(currentView());
    setDetailedLogsChecked(detailedLogsEnabled());
    setInitializing(false);
  }, [booting]);
  // Retain editable date segments after the first open, including partial dates.
  useEffect(() => {
    if (optionsOpen) setDateControlsRequested(true);
  }, [optionsOpen]);
  const interpretationIntent = useRef(0);
  const [copyState, setCopyState] = useState<{
    id: string;
    state: "success" | "failure";
  }>();
  const copyReset = useRef<ReturnType<typeof setTimeout>>(undefined);
  const themeReset = useRef<ReturnType<typeof setTimeout>>(undefined);
  const committedGroups = useRef(new Set<string>());
  const [newGroups, setNewGroups] = useState(new Set<string>());
  const themeResolutionFrame = useRef<number>(undefined);
  const worker = useRef<Worker | null>(null),
    request = useRef(0);
  const importRequest = useRef(0);
  // Imports conflict with user changes, not automatic conversion requests.
  const interactionVersion = useRef(0);
  const copyRequest = useRef(0);
  const copyFocusIntent = useRef(0);
  const draft = useRef(text);
  draft.current = text;
  const currentDevice = useRef(device);
  currentDevice.current = device;
  const currentSourcePreference = useRef(prefs.source);
  currentSourcePreference.current = prefs.source;
  const shareRead = useRef(false);
  // A half-typed name is no timezone. The results wait for one meanwhile.
  const [typingTarget, setTypingTarget] = useState(false);
  const lastTarget = useRef<string>(undefined);
  const namedTarget = resolveZone(prefs.target, device);
  if (namedTarget && !typingTarget) lastTarget.current = namedTarget;
  const sourceZone = resolveZone(prefs.source, device),
    targetZone = namedTarget ?? (typingTarget ? lastTarget.current : undefined);
  const displayOptions: ConversionOptions = {
    sourceZone: sourceZone || device,
    targetZone: targetZone || device,
    hourCycle: prefs.hourCycle,
    dateOrder: prefs.dateOrder,
    referenceDate: referenceDate || undefined,
    locale: initializing ? "en-AU" : navigator.language || "en-AU",
  };

  useEffect(() => {
    const navigate = () => setView(currentView());
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  // Focus after hidden-page portals release their focus scopes.
  useEffect(() => {
    document.title = VIEWS[view].title;
    const previous = previousView.current;
    previousView.current = view;
    if (view !== "about" && view !== copyTab.current) {
      copyTab.current = view;
      clearCopy();
    }
    if (view === "about") {
      document.getElementById("about-title")?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else if (previous === "about") {
      (view === "message"
        ? input.current?.hidden
          ? inputHeading.current
          : input.current
        : document.querySelector<HTMLElement>(".view-tabs [aria-current]")
      )?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [view]);

  useEffect(() => {
    const moved = () => copyFocusIntent.current++;
    // A newer focus, pointer or keyboard action owns focus even before it
    // changes a value. Keep this separate from draft/import invalidation.
    for (const event of ["focus", "pointerdown", "keydown"])
      document.addEventListener(event, moved, true);
    return () => {
      for (const event of ["focus", "pointerdown", "keydown"])
        document.removeEventListener(event, moved, true);
      copyFocusIntent.current++;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setupOffline(setOffline, controller.signal);
    const refresh = () => {
      const nextDevice = deviceTimezone();
      if (nextDevice !== currentDevice.current) {
        const source = currentSourcePreference.current;
        if (
          resolveZone(source, nextDevice) !==
          resolveZone(source, currentDevice.current)
        )
          invalidate(true);
        else invalidateDisplay();
        setDevice(nextDevice);
      }
    };
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("focus", refresh);
    const prompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener("beforeinstallprompt", prompt);
    return () => {
      controller.abort();
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("beforeinstallprompt", prompt);
    };
  }, []);
  useEffect(() => {
    if (shareRead.current) return;
    shareRead.current = true;
    const restore = consumeUpdate();
    if (restore) setText(restore);
    const params = new URLSearchParams(location.search),
      key = params.get("share");
    if (!key) clearAbandonedShares().catch(() => {});
    if (key) {
      const importId = ++importRequest.current,
        version = interactionVersion.current;
      history.replaceState(null, "", location.pathname);
      consumeShare(key)
        .then((message) => {
          if (importId !== importRequest.current) return;
          if (message) {
            receiveImport(message, "Shared", version, !!restore);
          } else
            setNotice("The shared text expired. Paste it here to continue.");
        })
        .catch(() => {
          if (importId === importRequest.current)
            setNotice(
              "Could not receive shared text. Paste it here to continue.",
            );
        });
    }
  }, []);
  useEffect(() => {
    if (initializing) return;
    // Text that names no timezone is not saved. It must not hold up the other
    // choices either, as its field may be on another tab.
    for (const key of ZONE_KEYS)
      if (resolveZone(prefs[key], device) !== undefined) {
        savedZones.current[key] = prefs[key];
        if (typingZone.current !== key) settledZones.current[key] = prefs[key];
      } else if (settledZones.current[key] !== undefined)
        savedZones.current[key] = settledZones.current[key];
    const next = { ...prefs, ...savedZones.current };
    const saved = savePreferences(
      withChanges(savedPrefs.current ?? next, next),
    );
    if (saved) savedPrefs.current = next;
    setPreferenceError(!saved);
  }, [initializing, prefs, device]);
  useLayoutEffect(() => {
    if (initializing) return;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const theme =
        prefs.theme === "system"
          ? media.matches
            ? "dark"
            : "light"
          : prefs.theme;
      const immediate = !document.documentElement.dataset.themeChanging;
      if (immediate) document.documentElement.dataset.themeResolving = "true";
      document.documentElement.dataset.theme = theme;
      document.documentElement.dataset.design = prefs.design;
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute(
          "content",
          prefs.design === "aqua"
            ? theme === "dark"
              ? "#102d50"
              : "#b8d9ee"
            : theme === "dark"
              ? "#0a1226"
              : "#ffffff",
        );
      if (immediate) {
        // Resolve all palette styles while control feedback is suppressed.
        void document.documentElement.offsetHeight;
        themeResolutionFrame.current = requestAnimationFrame(() => {
          delete document.documentElement.dataset.themeResolving;
        });
      }
    };
    apply();
    const systemChanged = () => {
      delete document.documentElement.dataset.themeChanging;
      apply();
    };
    media.addEventListener("change", systemChanged);
    return () => {
      media.removeEventListener("change", systemChanged);
      if (themeResolutionFrame.current !== undefined)
        cancelAnimationFrame(themeResolutionFrame.current);
      delete document.documentElement.dataset.themeResolving;
    };
  }, [initializing, prefs.theme, prefs.design]);

  useEffect(() => {
    return () => {
      clearTimeout(copyReset.current);
      clearTimeout(themeReset.current);
      delete document.documentElement.dataset.themeChanging;
    };
  }, []);

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const finish = () => {
      setEntering(false);
      setNewGroups(new Set());
    };
    const changed = () => {
      // Consume stale effects on either event, including coalesced rapid reversals.
      clearTimeout(themeReset.current);
      delete document.documentElement.dataset.themeChanging;
      flushSync(finish);
    };
    if (media.matches) finish();
    const timer = setTimeout(() => setEntering(false), 360);
    media.addEventListener("change", changed);
    return () => {
      clearTimeout(timer);
      media.removeEventListener("change", changed);
    };
  }, []);

  useLayoutEffect(() => {
    if (!optionsOpen || !referenceFocus) return;
    // Wait for the lazily loaded date editor before moving focus.
    const focus = () => {
      if (interpretationIntent.current !== copyFocusIntent.current) {
        setReferenceFocus(false);
        return true;
      }
      const field = document.querySelector<HTMLElement>(
        '#reference-date [role="spinbutton"]',
      );
      if (!field) return false;
      field.focus();
      field.scrollIntoView({ block: "nearest" });
      setReferenceFocus(false);
      return true;
    };
    if (focus()) return;
    // Collapsible mounts its content after expansion commits. Observe the
    // persistent disclosure owner so a first-open request can await that mount.
    const disclosure = document.querySelector(".options");
    if (!disclosure) return;
    const observer = new MutationObserver(focus);
    observer.observe(disclosure, {
      childList: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [optionsOpen, referenceFocus]);

  function openInterpretation(field: "date-order" | "reference-date") {
    if (field === "date-order") {
      const choice = document.getElementById("date-order");
      choice?.querySelector<HTMLElement>("input:checked")?.focus();
      choice?.scrollIntoView({ block: "nearest" });
      // Focus moved by a pointer press shows no focus ring of its own.
      setDateOrderHighlighted(true);
      return;
    }
    interpretationIntent.current = copyFocusIntent.current;
    setReferenceFocus(true);
    setOptionsOpen(true);
  }

  function changeAppearance({
    design,
    theme,
  }: Pick<Preferences, "design" | "theme">) {
    if (design === prefs.design && theme === prefs.theme) return;
    clearTimeout(themeReset.current);
    // Only an explicit Light/Dark change within a design animates.
    if (design !== prefs.design || theme === "system") {
      delete document.documentElement.dataset.themeChanging;
      themeReset.current = undefined;
    } else {
      document.documentElement.dataset.themeChanging = "true";
      themeReset.current = setTimeout(() => {
        delete document.documentElement.dataset.themeChanging;
      }, 200);
    }
    setPrefs({ ...prefs, design, theme });
  }

  function edit(value: string) {
    if (!value.trim()) committedGroups.current.clear();
    draft.current = value;
    // The old results' height lasts only until the new message is converted.
    // With an invalid setting that is not yet possible.
    if (settingInvalid) releaseHeight();
    openDetails.current.clear();
    setText(value);
    setFinished(false);
    invalidate();
  }
  function invalidateDisplay() {
    // Display edits supersede imports and clipboard work without changing the
    // source interpretation or canceling a conversion already in flight.
    interactionVersion.current++;
    setNewGroups(new Set());
    clearCopy();
  }
  /** What was copied, or offered for copying, is no longer what is shown. */
  function clearCopy() {
    copyRequest.current++;
    setManualCopy("");
    clearTimeout(copyReset.current);
    setCopyState(undefined);
    setNotice("");
  }
  /** On one column the settings follow the results. Holds the panel's height
   * while a changed setting or message has no result to show yet. */
  function holdHeight() {
    const panel = resultPanel.current;
    if (!panel?.querySelector(".result-group")) return;
    panel.style.setProperty("--held-height", `${panel.offsetHeight}px`);
  }
  function releaseHeight() {
    const panel = resultPanel.current;
    if (!panel?.style.getPropertyValue("--held-height")) return;
    // WebKit sizes a container before its new contents, and would scroll the
    // page up for that moment. Measuring first gives the contents their height.
    void panel.offsetHeight;
    panel.style.removeProperty("--held-height");
  }
  /** A new source timezone keeps corrections: they name a local date and time.
   * Any other change can move or reread the mentions they belong to. */
  function invalidate(keepEdits = false) {
    holdHeight();
    invalidateDisplay();
    if (!keepEdits) {
      setEdits({});
      setEditing(undefined);
      setReadings({});
    }
    request.current++;
    setConversionRevision((version) => version + 1);
    worker.current?.terminate();
    worker.current = null;
    setBusy(!!draft.current.trim() && !composition.current);
    setConversion({ results: [], warnings: [] });
    setError("");
  }
  function editReading(group: string, edit: Edit | undefined) {
    // The converted time changes, so earlier copies and imports are superseded.
    invalidateDisplay();
    setEdits(({ [group]: previous, ...others }) =>
      edit ? { ...others, [group]: { ...previous, ...edit } } : others,
    );
  }
  const referenceValidityChanged = useCallback((valid: boolean) => {
    if (referenceValidity.current === valid) return;
    referenceValidity.current = valid;
    setReferenceValid(valid);
    invalidate();
  }, []);

  useEffect(() => {
    const id = ++request.current;
    let current: Worker | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ownsRequest = () =>
      id === request.current &&
      !composition.current &&
      (!current || worker.current === current);
    const cleanup = () => {
      clearTimeout(timer);
      current?.terminate();
      if (worker.current === current) worker.current = null;
      if (id === request.current) request.current++;
    };

    if (!text.trim() || composing) {
      setBusy(false);
      return cleanup;
    }
    // Pending includes the debounce, so every edit has immediate feedback.
    setBusy(true);
    timer = setTimeout(() => {
      if (!ownsRequest()) return;
      if (text.length > MAX_INPUT) {
        setBusy(false);
        setError(
          `Keep the message under ${MAX_INPUT.toLocaleString("en")} characters. Shorten it to continue.`,
        );
        return;
      }
      if (!sourceZone) {
        setBusy(false);
        setError(
          "Choose a timezone from the list, or enter a city with one known timezone.",
        );
        return;
      }
      if (!referenceValid) {
        setBusy(false);
        setError("Complete or clear the reference date to continue.");
        return;
      }
      const started = performance.now();
      diagnostic("conversion.start", {
        requestId: id,
        characters: text.length,
      });
      setBusy(true);
      setError("");
      setConversion({ results: [], warnings: [] });
      try {
        current = new Worker(new URL("./engine/worker.ts", import.meta.url), {
          type: "module",
        });
        worker.current = current;
        const finish = () => {
          current?.terminate();
          if (worker.current === current) worker.current = null;
        };
        current.onmessage = (event) => {
          if (!ownsRequest() || event.data.id !== id) return;
          diagnostic("conversion.complete", {
            requestId: id,
            elapsedMs: performance.now() - started,
            reason: event.data.error ? "engine-error" : "success",
            results: event.data.conversion?.results.length,
            warnings: event.data.conversion?.warnings.length,
          });
          setBusy(false);
          if (event.data.error) setError(event.data.error);
          else {
            const next = new Set<string>(
              event.data.conversion.results.map(
                (result: TimeResult) => result.group,
              ),
            );
            setNewGroups(
              matchMedia("(prefers-reduced-motion: reduce)").matches
                ? new Set()
                : new Set(
                    [...next].filter(
                      (group) => !committedGroups.current.has(group),
                    ),
                  ),
            );
            committedGroups.current = next;
            setConversion(event.data.conversion);
            if (
              !event.data.conversion.results.length &&
              !event.data.conversion.warnings.length
            )
              setError(
                "No time found. Try a date and time, such as “April 9 at 3pm PT”.",
              );
          }
          finish();
        };
        current.onerror = () => {
          if (!ownsRequest()) return;
          diagnostic("conversion.failed", {
            requestId: id,
            elapsedMs: performance.now() - started,
            reason: "worker-error",
          });
          setBusy(false);
          setError("Could not convert this message. Edit it to try again.");
          finish();
        };
        current.postMessage({
          id,
          text,
          options: {
            sourceZone,
            // The parser resolves source instants; the selected target and
            // clock format belong only to rendering and copying those results.
            targetZone: sourceZone,
            dateOrder: prefs.dateOrder,
            referenceDate: referenceDate || undefined,
            locale: navigator.language || "en-AU",
            now: new Date().toISOString(),
          },
        });
      } catch {
        diagnostic("conversion.failed", {
          requestId: id,
          elapsedMs: performance.now() - started,
          reason: "worker-start-failed",
        });
        current?.terminate();
        if (worker.current === current) worker.current = null;
        setBusy(false);
        setError(
          "This browser could not start conversion. Edit the message to try again.",
        );
      }
    }, 250);
    return cleanup;
  }, [
    text,
    prefs.source,
    prefs.dateOrder,
    sourceZone,
    referenceDate,
    referenceValid,
    composing,
    conversionRevision,
  ]);
  function receiveImport(
    value: string,
    source: "Shared" | "Clipboard",
    version: number,
    preserveDraft = false,
  ) {
    if (preserveDraft || version !== interactionVersion.current) {
      setPendingImport({ text: value, source });
      return;
    }
    const panel = inputPanel.current;
    const inside = panel?.contains(document.activeElement);
    flushSync(() => {
      edit(value);
      setFinished(true);
    });
    // The pressed Paste button gives way to the converted message.
    if (
      inside &&
      (!panel?.contains(document.activeElement) ||
        document.activeElement?.closest("[hidden]"))
    )
      inputHeading.current?.focus({ preventScroll: true });
    if (source === "Shared") setNotice("Shared text received.");
    // Clipboard success must not reopen a mobile keyboard after permission UI.
    // Leave focus where the user (or browser) put it while the read was pending.
  }
  /** Conversion is already live. Sending finishes the message: it closes a
   * touch keyboard, shows the message with its times converted, and tries again
   * after an error. */
  function send() {
    if (!draft.current.trim()) {
      input.current?.focus();
      return;
    }
    flushSync(() => {
      if (error) invalidate(true);
      setFinished(true);
    });
    const rewritten = inputPanel.current?.querySelector(".rewritten");
    (rewritten ? inputHeading : resultHeading).current?.focus({
      preventScroll: true,
    });
    (rewritten ? inputPanel : resultPanel).current?.scrollIntoView({
      block: "nearest",
    });
  }
  async function paste() {
    const importId = ++importRequest.current,
      version = interactionVersion.current;
    setPendingImport(undefined);
    try {
      const value = await navigator.clipboard.readText();
      if (importId !== importRequest.current) return;
      receiveImport(value, "Clipboard", version);
    } catch {
      if (importId !== importRequest.current) return;
      const turned = !!input.current?.hidden;
      flushSync(() => setFinished(false));
      setNotice(
        "Paste directly into the message box using your keyboard or touch menu.",
      );
      input.current?.focus();
      // What is pasted next replaces the old message.
      if (turned) input.current?.select();
    }
  }
  function copy(result: TimeResult) {
    if (!targetZone || !sourceZone) return;
    return copyValue(copyText(result, displayOptions), result.id);
  }
  async function copyValue(value: string, resultId: string) {
    clearTimeout(copyReset.current);
    setCopyState(undefined);
    const copyId = ++copyRequest.current;
    const focusIntent = copyFocusIntent.current;
    diagnostic("copy.started", { requestId: copyId });
    try {
      await navigator.clipboard.writeText(value);
      if (copyId !== copyRequest.current) return;
      clearTimeout(copyReset.current);
      setCopyState({ id: resultId, state: "success" });
      copyReset.current = setTimeout(() => {
        if (copyId === copyRequest.current) setCopyState(undefined);
      }, 1500);
      setNotice("Copied with the date and timezone.");
      setManualCopy("");
    } catch {
      if (copyId !== copyRequest.current) return;
      clearTimeout(copyReset.current);
      setCopyState({ id: resultId, state: "failure" });
      setManualCopy(value);
      setNotice(
        "Select the text below and copy it using your keyboard or touch menu.",
      );
      diagnostic("copy.focus-scheduled", { requestId: copyId });
      requestAnimationFrame(() => {
        const field = copyField.current;
        const reason =
          copyId !== copyRequest.current
            ? "superseded"
            : focusIntent !== copyFocusIntent.current
              ? "new-interaction"
              : !field
                ? "no-field"
                : undefined;
        if (reason || !field) {
          diagnostic("copy.focus-skipped", {
            requestId: copyId,
            reason: reason || "no-field",
          });
          return;
        }
        field.focus();
        field.select();
        diagnostic("copy.focus-applied", { requestId: copyId });
      });
    }
  }
  function update() {
    const pending = offline.update;
    if (pending?.state !== "installed") return;
    if (draft.current && !preserveForUpdate(draft.current)) {
      diagnostic("offline.update-blocked", {
        reason: "draft-preservation-failed",
      });
      setNotice(UPDATE_STORAGE_WARNING);
      return;
    }
    diagnostic("offline.update-accepted");
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      () => location.reload(),
      { once: true },
    );
    pending.postMessage({ type: "ACTIVATE_UPDATE" });
  }
  const corrected = useMemo(
    () => applyEdits(conversion.results, edits),
    [conversion.results, edits],
  );
  const asked = useMemo(
    () => questions(corrected, readings),
    [corrected, readings],
  );
  const results = useMemo(
    () => applyChoices(corrected, readings),
    [corrected, readings],
  );
  const groups = targetZone ? resultGroups(results) : [];
  const skipped = groups.some((group) =>
    group.entries.some((entry) => !entry.instant && !entry.dateOnly),
  );
  const summary = skipped
    ? "A chosen time doesn’t exist"
    : resultSummary(groups);
  const targetError =
    !targetZone && text.trim()
      ? "Choose a timezone from the list, or enter a city with one known timezone."
      : "";
  const visibleError = targetError || error;
  const liveState = composing
    ? "paused"
    : busy
      ? "pending"
      : visibleError
        ? "error"
        : conversion.warnings.length || skipped
          ? "warning"
          : groups.some((group) => group.ambiguous)
            ? "ambiguous"
            : conversion.results.length
              ? "ready"
              : "idle";
  // The same message can only be shown rewritten once its times are known. Any
  // problem brings the message back, so that it can be corrected.
  const rewriting =
    finished &&
    !!text.trim() &&
    !!targetZone &&
    !visibleError &&
    (busy || conversion.results.length > 0);
  const passages = useMemo(
    () => (rewriting ? rewriteMessage(text, results, displayOptions) : []),
    [
      rewriting,
      text,
      results,
      displayOptions.targetZone,
      displayOptions.hourCycle,
      displayOptions.locale,
      displayOptions.now,
    ],
  );
  // The field and the buttons that go away hand their focus on.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (
      inputFocused.current &&
      (!active ||
        active === document.body ||
        active === inputHeading.current ||
        active.closest("[hidden]"))
    )
      (rewriting ? inputHeading : input).current?.focus({
        preventScroll: true,
      });
  }, [rewriting]);
  const converted = passages.some((passage) => passage.kind === "converted");
  const settingInvalid = !targetZone || !sourceZone || !referenceValid;
  const awaitingSetting =
    !!text.trim() && !groups.length && (busy || settingInvalid);
  useLayoutEffect(() => {
    if (!awaitingSetting) releaseHeight();
  });
  const defaultsSummary = initializing
    ? ""
    : !sourceZone
      ? "Choose a valid timezone"
      : !referenceValid
        ? "Complete or clear the date"
        : `Uses ${zoneName(sourceZone)} time, ${referenceDate ? humanDate(referenceDate, displayOptions.locale) : "today"}`;
  const updateWarning =
    offline.update && notice === UPDATE_STORAGE_WARNING ? notice : "";
  const generalNotice = updateWarning ? "" : notice;
  const updateNotice = offline.update && (
    <div className="update-notice">
      <div className="update-banner">
        <p>
          A new version is ready. Your message will be kept when you update.
        </p>
        <ActionButton variant="primary" type="button" onPress={update}>
          Update now
        </ActionButton>
      </div>
      <div role="status" className="update-warning">
        {updateWarning}
      </div>
    </div>
  );
  return (
    <>
      <header className="topbar">
        <a
          className="brand"
          // Within the page, as loading it again would lose the message.
          href={VIEWS[aboutOpen ? tab.current : "message"].hash}
          onClick={() => window.scrollTo(0, 0)}
          aria-label="Time to Local home"
        >
          <span className="brand-clock" aria-hidden="true" />
          Time to Local
        </a>
        <nav className="view-tabs" aria-label="Ways to convert">
          {(["message", "time"] as const).map((name) => (
            <a
              key={name}
              href={VIEWS[name].hash}
              aria-current={view === name ? "page" : undefined}
            >
              {name === "message" ? "Message" : "Pick a time"}
            </a>
          ))}
        </nav>
        <div className="header-tools">
          <div className="appearance" inert={initializing}>
            <AppearanceChoice
              design={prefs.design}
              theme={prefs.theme}
              onChange={changeAppearance}
            />
          </div>
        </div>
      </header>
      {aboutOpen && (
        <About
          updateNotice={updateNotice}
          notice={generalNotice}
          back={VIEWS[tab.current].hash}
        />
      )}
      <PopoverVisibilityContext.Provider value={view === "message"}>
        <main
          data-offline-ready={offline.ready}
          data-app-ready={!initializing}
          hidden={aboutOpen}
        >
          <h1 className="sr-only">Time zone converter</h1>
          {!rewriting && tab.current !== "time" && (
            <p className="converter-intro">
              Paste a message to see its times in your timezone.
            </p>
          )}
          <noscript>
            <p className="javascript-notice">
              Enable JavaScript to use the converter.
            </p>
          </noscript>
          {!aboutOpen && updateNotice}
          {view === "time" && (
            <PopoverVisibilityContext.Provider value>
              <SimpleConverter
                picked={picked}
                onTypingZone={typeZone}
                onPick={(time) => {
                  clearCopy();
                  setPicked(time);
                }}
                choices={prefs}
                onChoose={(choices) => {
                  clearCopy();
                  // Swapped. An unfinished name has a timezone behind it too.
                  if ("pickFrom" in choices && "pickTo" in choices) {
                    const { pickFrom, pickTo } = settledZones.current;
                    settledZones.current.pickFrom = pickTo;
                    settledZones.current.pickTo = pickFrom;
                  }
                  setPrefs((current) => ({ ...current, ...choices }));
                }}
                device={device}
                locale={displayOptions.locale!}
                copyState={copyState}
                onCopy={(result, options) =>
                  copyValue(copyText(result, options), result.id)
                }
              />
            </PopoverVisibilityContext.Provider>
          )}
          <div
            className="workspace"
            hidden={tab.current !== "message"}
            data-entering={entering}
            data-rewriting={rewriting || undefined}
            inert={initializing}
            aria-busy={initializing}
          >
            <section
              className="input-panel"
              aria-labelledby="input-title"
              ref={inputPanel}
              onFocus={() => (inputFocused.current = true)}
              onBlur={({ target, relatedTarget, currentTarget }) => {
                // An element that goes away leaves its focus to this panel.
                inputFocused.current = relatedTarget
                  ? currentTarget.contains(relatedTarget)
                  : !!target.closest("[hidden]");
              }}
            >
              <div className="panel-heading input-heading">
                <h2 id="input-title" ref={inputHeading} tabIndex={-1}>
                  {rewriting
                    ? `Your message in ${clockName(targetZone)}`
                    : "Message"}
                </h2>
                {/* Kept away from Send's corner, where a press by habit would
                  replace or erase the message. */}
                <div hidden={rewriting}>
                  {text && (
                    <ActionButton
                      type="button"
                      className="muted"
                      onPress={() => {
                        edit("");
                        input.current?.focus();
                      }}
                    >
                      Clear
                    </ActionButton>
                  )}
                  <ActionButton
                    type="button"
                    preventFocusOnPress
                    onPress={paste}
                  >
                    Paste
                  </ActionButton>
                </div>
              </div>
              {rewriting && (
                <>
                  <Rewritten passages={passages} zone={targetZone} />
                  <ReadingNotes
                    results={results.filter(({ instant }) =>
                      passages.some(
                        (passage) =>
                          passage.kind === "converted" &&
                          passage.instant === instant,
                      ),
                    )}
                    locale={displayOptions.locale!}
                    dateOrder={prefs.dateOrder}
                    onDateOrder={(dateOrder) => {
                      setPrefs({ ...prefs, dateOrder });
                      invalidate();
                      // The button goes away until the message is read again.
                      inputHeading.current?.focus({ preventScroll: true });
                    }}
                    onDate={() => openInterpretation("reference-date")}
                  />
                </>
              )}
              <label className="sr-only" htmlFor="message">
                Message with a date or time
              </label>
              <textarea
                ref={input}
                hidden={rewriting}
                id="message"
                value={text}
                placeholder="e.g. Tomorrow at 3pm in Tokyo"
                onChange={(e) => {
                  const pasted = pastedWhole.current;
                  pastedWhole.current = false;
                  edit(e.target.value);
                  if (pasted) setFinished(true);
                }}
                onPaste={(event) => {
                  // A whole message arrives finished. Text added to one being
                  // written does not.
                  const { selectionStart, selectionEnd, value } =
                    event.currentTarget;
                  pastedWhole.current =
                    selectionEnd - selectionStart === value.length;
                  // An image, or the same text again, changes nothing.
                  setTimeout(() => (pastedWhole.current = false));
                }}
                onCompositionStart={() => {
                  composition.current = true;
                  setComposing(true);
                  invalidate();
                }}
                onCompositionEnd={(event) => {
                  composition.current = false;
                  setComposing(false);
                  edit(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                  // What is typed next was not pasted.
                  pastedWhole.current = false;
                  // Enter alone stays a new line, as pasted messages have many.
                  if (
                    event.key !== "Enter" ||
                    !(event.ctrlKey || event.metaKey) ||
                    event.nativeEvent.isComposing
                  )
                    return;
                  event.preventDefault();
                  if (!event.repeat) send();
                }}
                spellCheck={false}
                aria-describedby="input-help"
              />
              <div className="message-actions">
                {targetZone && (
                  <ReadingQuestion
                    questions={asked}
                    onAnswer={(id, reading) => {
                      invalidateDisplay();
                      setReadings(({ [id]: _, ...others }) =>
                        reading ? { ...others, [id]: reading } : others,
                      );
                    }}
                  />
                )}
                <div className="input-tools">
                  {rewriting ? (
                    <ActionButton
                      key="copy-message"
                      type="button"
                      variant="primary"
                      className="copy-message"
                      isDisabled={!converted}
                      data-copy-state={
                        copyState?.id === MESSAGE_COPY
                          ? copyState.state
                          : "idle"
                      }
                      onPress={() =>
                        copyValue(
                          rewrittenText(passages, targetZone),
                          MESSAGE_COPY,
                        )
                      }
                    >
                      <CopyFeedback
                        id={MESSAGE_COPY}
                        state={copyState}
                        label="Copy message"
                      />
                    </ActionButton>
                  ) : (
                    <ActionButton
                      key="example"
                      type="button"
                      className="example-button muted"
                      onPress={() => {
                        edit(example(exampleIndex));
                        setExampleIndex(exampleIndex + 1);
                        input.current?.focus();
                      }}
                    >
                      {exampleIndex ? "Next example" : "Try example"}
                    </ActionButton>
                  )}
                  {/* One button turns between the two views of a message. */}
                  <ActionButton
                    key="turn"
                    type="button"
                    variant="outline"
                    className={rewriting ? "as-sent" : "send-button"}
                    onPress={() => {
                      if (!rewriting) return send();
                      clearCopy();
                      setFinished(false);
                    }}
                  >
                    {rewriting ? "Show as sent" : "Send"}
                  </ActionButton>
                  {rewriting && (
                    <ActionButton
                      type="button"
                      variant="outline"
                      onPress={paste}
                    >
                      Paste another
                    </ActionButton>
                  )}
                  <span
                    id="input-help"
                    className={
                      text.length > MAX_INPUT
                        ? "limit exceeded"
                        : text.length > 8000
                          ? "limit"
                          : "sr-only"
                    }
                  >
                    {text.length > 8000
                      ? `${text.length.toLocaleString()} / ${MAX_INPUT.toLocaleString("en")}`
                      : "Converts as you type"}
                  </span>
                </div>
              </div>
            </section>
            <section
              className="result-panel"
              ref={resultPanel}
              aria-labelledby="result-title"
              aria-busy={busy}
            >
              <div className="panel-heading result-heading">
                <h2
                  id="result-title"
                  ref={resultHeading}
                  tabIndex={-1}
                  className="sr-only"
                  aria-label={
                    !initializing && targetZone
                      ? `Converted time in ${zoneName(targetZone)}`
                      : "Converted time"
                  }
                >
                  {!initializing && targetZone
                    ? `In ${zoneName(targetZone)}`
                    : "Converted time"}
                </h2>
                <div className="target-field">
                  <label htmlFor="target-zone">Convert to</label>
                  <div className="conversion-controls">
                    <ZoneChoice
                      id="target-zone"
                      label="Convert to"
                      value={prefs.target}
                      onChange={(target) => {
                        setPrefs({ ...prefs, target });
                        invalidateDisplay();
                      }}
                      invalid={!targetZone}
                      onTypingChange={(typing) => {
                        typeZone("target", typing);
                        setTypingTarget(typing);
                      }}
                      describedBy="target-zone-help"
                      placeholder={
                        initializing
                          ? "Your timezone"
                          : `${zoneName(device)} (your timezone)`
                      }
                      triggerLabel="Show target timezones"
                    />
                  </div>
                  <span
                    className={
                      initializing || targetZone ? "sr-only" : "field-note"
                    }
                    id="target-zone-help"
                  >
                    {initializing
                      ? "Preparing your timezone…"
                      : targetZone
                        ? targetZone.includes("/")
                          ? targetZone
                          : zoneName(targetZone)
                        : "Choose a timezone or city from the list"}
                  </span>
                </div>
                <StatusIndicator state={liveState}>
                  {initializing
                    ? "Preparing"
                    : liveState === "pending"
                      ? "Updating"
                      : liveState === "paused"
                        ? "Paused"
                        : liveState === "error"
                          ? "Check input"
                          : liveState === "warning"
                            ? "Check time"
                            : liveState === "idle"
                              ? ""
                              : summary}
                </StatusIndicator>
              </div>
              <div role="status" className="sr-only">
                {busy
                  ? "Updating conversion"
                  : composing
                    ? "Finish typing to convert"
                    : targetZone && conversion.results.length
                      ? summary
                      : ""}
              </div>
              {visibleError && (
                <div className="message error" role="alert">
                  {visibleError}
                </div>
              )}
              {targetZone &&
                conversion.warnings.map((w) => (
                  <div key={w} className="message warning" role="alert">
                    {w}
                  </div>
                ))}
              {!conversion.results.length &&
                !visibleError &&
                !conversion.warnings.length && (
                  <div className="result-placeholder" key={liveState}>
                    <h3>
                      {initializing
                        ? "Preparing converter…"
                        : busy
                          ? "Finding your time…"
                          : composing
                            ? "Finish typing to convert"
                            : "Ready to convert"}
                    </h3>
                  </div>
                )}
              <div className="skies">
                {groups.map((group, groupIndex) => (
                  <article
                    aria-label={
                      groups.length > 1
                        ? `Result ${groupIndex + 1} of ${groups.length}`
                        : "Result"
                    }
                    data-skies={Math.min(4, group.entries.length)}
                    className={`result-group${group.entries.some((entry) => newGroups.has(entry.group)) ? " is-new-group" : ""}`}
                    key={group.id}
                    style={{
                      animationDelay: `${Math.min(groupIndex, 2) * 30}ms`,
                    }}
                    onAnimationEnd={(event) => {
                      if (
                        event.target !== event.currentTarget ||
                        event.animationName !== "surface-fade" ||
                        event.currentTarget
                          .getAnimations()
                          .some(
                            (animation) =>
                              animation instanceof CSSAnimation &&
                              animation.animationName === "surface-fade" &&
                              animation.playState !== "finished",
                          )
                      )
                        return;
                      // A queued event from an older animation must not consume
                      // a replacement still running on this same DOM surface.
                      const completed = new Set(
                        group.entries.map((entry) => entry.group),
                      );
                      setNewGroups(
                        (current) =>
                          new Set(
                            [...current].filter((id) => !completed.has(id)),
                          ),
                      );
                    }}
                  >
                    <ResultCard
                      group={group}
                      place={groups
                        .slice(0, groupIndex)
                        .reduce((sum, { entries }) => sum + entries.length, 0)}
                      asked={asked.some(({ id }) => id === question(group)?.id)}
                      only={groups.length === 1}
                      few={results.length < 3}
                      openDetails={openDetails.current}
                      options={displayOptions}
                      copyState={copyState}
                      onCopy={copy}
                      onCopyRange={(pair, id) =>
                        copyValue(copyRangeText(pair, displayOptions), id)
                      }
                      onInterpret={openInterpretation}
                      edits={edits}
                      editing={editing}
                      onEditingChange={setEditing}
                      onEdit={editReading}
                    />
                  </article>
                ))}
              </div>
            </section>
            <section
              className="settings-panel"
              aria-labelledby="settings-title"
              data-options-open={optionsOpen || undefined}
            >
              <h2 id="settings-title" className="sr-only">
                Settings
              </h2>
              <SegmentedChoice
                id="date-order"
                label="Date order"
                highlighted={dateOrderHighlighted}
                onBlur={() => setDateOrderHighlighted(false)}
                value={prefs.dateOrder}
                onChange={(dateOrder) => {
                  setDateOrderHighlighted(false);
                  setPrefs({ ...prefs, dateOrder });
                  invalidate();
                }}
                options={[
                  { id: "mdy", label: "Month/day", example: "04/09 = Apr 9" },
                  {
                    id: "dmy",
                    label: "Day/month",
                    example: "04/09 = 4 Sep",
                  },
                ]}
              />
              <SegmentedChoice
                id="time-format"
                label="Time format"
                value={prefs.hourCycle}
                onChange={(hourCycle) => {
                  setPrefs({ ...prefs, hourCycle });
                  invalidateDisplay();
                }}
                options={TIME_FORMATS}
              />
              <Disclosure
                open={optionsOpen}
                label="No timezone or date?"
                note={defaultsSummary}
                onOpenChange={(open) => {
                  setOptionsOpen(open);
                  if (!open) setReferenceFocus(false);
                }}
              >
                <label htmlFor="source-zone">Source timezone</label>
                <ZoneChoice
                  id="source-zone"
                  label="Source timezone"
                  value={prefs.source}
                  onChange={(source) => {
                    setPrefs({ ...prefs, source });
                    invalidate(true);
                  }}
                  placeholder={`${zoneName(device)} (your timezone)`}
                  describedBy="source-zone-help"
                  invalid={!sourceZone}
                  onTypingChange={(typing) => typeZone("source", typing)}
                  triggerLabel="Show source timezones"
                />
                <span className="field-note" id="source-zone-help">
                  Used when a message gives none. Blank uses your device
                  timezone.
                </span>
                {(optionsOpen || dateControlsRequested) && (
                  <DeferredDateChoice
                    key={referenceReset}
                    id="reference-date"
                    label="Reference date"
                    describedBy="reference-date-help"
                    value={referenceDate}
                    onChange={(date) => {
                      setReferenceDate(date);
                      invalidate();
                    }}
                    onValidityChange={referenceValidityChanged}
                  />
                )}
                <span className="field-note" id="reference-date-help">
                  Sets what “today” and “tomorrow” mean, for an older message.
                  Blank uses today.
                </span>
              </Disclosure>
            </section>
          </div>
          <div role="status" className="notice">
            {generalNotice}
          </div>
          {pendingImport && (
            <div className="import-choice">
              <p role="status">
                {pendingImport.source} text arrived. Replace the current
                message?
              </p>
              <div>
                <ActionButton
                  type="button"
                  className="text-button"
                  onPress={() => {
                    flushSync(() => {
                      edit(pendingImport.text);
                      setFinished(true);
                      setPendingImport(undefined);
                      setNotice("Imported text received.");
                    });
                    (input.current?.hidden
                      ? inputHeading
                      : input
                    ).current?.focus();
                  }}
                >
                  Replace with imported text
                </ActionButton>
                <ActionButton
                  type="button"
                  className="text-button muted"
                  onPress={() => setPendingImport(undefined)}
                >
                  Dismiss imported text
                </ActionButton>
              </div>
            </div>
          )}
          {preferenceError && (
            <p className="message warning">
              Preferences cannot be saved in this browser. Conversion still
              works.
            </p>
          )}
          {manualCopy && (
            <div className="manual-copy">
              <label htmlFor="manual-copy">Text to copy</label>
              <textarea
                ref={copyField}
                id="manual-copy"
                value={manualCopy}
                readOnly
                onFocus={(e) => e.target.select()}
              />
            </div>
          )}
          {offline.error && <p className="message warning">{offline.error}</p>}
          <footer>
            <p>Your text stays on this device.</p>
            <nav className="footer-links" aria-label="About and source code">
              <a href="#about">About</a>
              <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
            </nav>
            <ActionButton
              type="button"
              className="text-button"
              onPress={async () => {
                if (installPrompt) {
                  await installPrompt.prompt();
                  setInstallPrompt(undefined);
                } else setInstallHelp(!installHelp);
              }}
              ref={installTrigger}
              aria-expanded={installPrompt ? undefined : installHelp}
            >
              Keep Time to Local handy
            </ActionButton>
          </footer>
          {installHelp && (
            <div className="install-help">
              <h2 ref={installTitle} tabIndex={-1}>
                Use it anytime
              </h2>
              <p>
                Open your browser’s menu and choose <strong>Install app</strong>
                , <strong>Add to Home Screen</strong>, or{" "}
                <strong>Add to Dock</strong>, if offered. On iPhone, look in the
                Share menu.
              </p>
              <p>
                You can also bookmark this page. If you clear browser storage,
                open it online again before using it offline.
              </p>
              {!offline.ready && (
                <p>
                  Keep this page open online to finish saving it for offline
                  use.
                </p>
              )}
              <ActionButton
                className="text-button"
                type="button"
                onPress={() => {
                  installTrigger.current?.focus();
                  setInstallHelp(false);
                }}
              >
                Got it
              </ActionButton>
            </div>
          )}
          <details className="help">
            <summary>Help and support</summary>
            <ConverterGuide />
            <section
              className="preferences"
              aria-label="Preferences and support"
            >
              <Disclosure
                open={supportOpen}
                onOpenChange={setSupportOpen}
                label="Support diagnostics"
                id="support-options"
              >
                <label className="diagnostic-toggle">
                  <Checkbox
                    checked={detailedLogs}
                    onChange={(event) => {
                      const enabled = event.target.checked;
                      setDetailedLogsChecked(enabled);
                      setDetailedLogs(enabled);
                    }}
                  />
                  <span>Enable detailed logs</span>
                </label>
                <span className="field-note">
                  Console only. Message text excluded.
                </span>
              </Disclosure>
              <ActionButton
                type="button"
                className="text-button reset-preferences"
                onPress={() => {
                  setDetailedLogs(false);
                  setDetailedLogsChecked(false);
                  resetPreferences();
                  setPrefs(defaultPreferences());
                  setPicked(undefined);
                  setReferenceDate("");
                  referenceValidity.current = true;
                  setReferenceValid(true);
                  setReferenceReset((version) => version + 1);
                  invalidate();
                  setNotice(RESET_NOTICE);
                }}
              >
                Reset preferences
              </ActionButton>
              {notice === RESET_NOTICE && (
                // The announced notice sits above the footer, maybe offscreen.
                <span className="reset-done" aria-hidden="true">
                  <ControlIcon name="check" /> Done
                </span>
              )}
            </section>
          </details>
        </main>
      </PopoverVisibilityContext.Provider>
    </>
  );
}

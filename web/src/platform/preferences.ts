export interface Preferences {
  target: string;
  source: string;
  hourCycle: "auto" | "12" | "24";
  dateOrder: "mdy" | "dmy";
  theme: "dark" | "light" | "system";
  design: "command" | "aqua";
  /** Timezones of the "Pick a time" tab. Blank means the device's own. */
  pickFrom: string;
  pickTo: string;
}
export const DEFAULTS: Preferences = {
  target: "",
  source: "",
  hourCycle: "auto",
  dateOrder: "mdy",
  theme: "light",
  design: "command",
  pickFrom: "UTC",
  pickTo: "",
};
/** How dates are written where the browser's language is spoken. */
export function localDateOrder(
  locale = navigator.language,
): Preferences["dateOrder"] {
  try {
    const parts = new Intl.DateTimeFormat(locale || "en-US", {
      calendar: "gregory",
      day: "numeric",
      month: "numeric",
      year: "numeric",
    })
      .formatToParts(0)
      .map(({ type }) => type);
    return parts.indexOf("day") < parts.indexOf("month") ? "dmy" : "mdy";
  } catch {
    return "mdy";
  }
}
/** The defaults in this browser. */
export const defaultPreferences = (): Preferences => ({
  ...DEFAULTS,
  dateOrder: localDateOrder(),
});
const KEY = "chronoshift.preferences.v1";
export function loadPreferences(): Preferences {
  const defaults = defaultPreferences();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    return {
      target: typeof raw.target === "string" ? raw.target.slice(0, 80) : "",
      source: typeof raw.source === "string" ? raw.source.slice(0, 80) : "",
      hourCycle: ["auto", "12", "24"].includes(raw.hourCycle)
        ? raw.hourCycle
        : "auto",
      // Month first used to be everyone's default, and was saved with any other
      // setting. It counts as a choice only where it is marked as one.
      dateOrder:
        raw.dateOrder === "dmy" ||
        (raw.dateOrder === "mdy" && raw.dateOrderChosen === true)
          ? raw.dateOrder
          : defaults.dateOrder,
      theme: ["dark", "light", "system"].includes(raw.theme)
        ? raw.theme
        : DEFAULTS.theme,
      design: raw.design === "aqua" ? "aqua" : "command",
      pickFrom:
        typeof raw.pickFrom === "string"
          ? raw.pickFrom.slice(0, 80)
          : DEFAULTS.pickFrom,
      pickTo: typeof raw.pickTo === "string" ? raw.pickTo.slice(0, 80) : "",
    };
  } catch {
    return defaults;
  }
}
export function savePreferences(value: Preferences): boolean {
  const defaults = defaultPreferences();
  try {
    if (
      (Object.keys(defaults) as (keyof Preferences)[]).every(
        (key) => value[key] === defaults[key],
      )
    )
      localStorage.removeItem(KEY);
    else {
      // Keep the original preference shape for later additions left at their
      // default, as legacy clients expect.
      const stored: Partial<Preferences> & { dateOrderChosen?: true } = {
        ...value,
      };
      if (value.dateOrder === "mdy" && defaults.dateOrder === "dmy")
        stored.dateOrderChosen = true;
      for (const key of ["design", "pickFrom", "pickTo"] as const)
        if (value[key] === DEFAULTS[key]) delete stored[key];
      localStorage.setItem(KEY, JSON.stringify(stored));
    }
    return true;
  } catch {
    return false;
  }
}
/** The saved preferences with only what changed here since `before`, so that
 * two open tabs do not undo each other's choices. */
export function withChanges(
  before: Preferences,
  after: Preferences,
): Preferences {
  const merged = loadPreferences();
  const changes = (Object.keys(after) as (keyof Preferences)[])
    .filter((key) => after[key] !== before[key])
    .map((key) => [key, after[key]]);
  return { ...merged, ...Object.fromEntries(changes) };
}
export function resetPreferences(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* defaults still work */
  }
}
export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

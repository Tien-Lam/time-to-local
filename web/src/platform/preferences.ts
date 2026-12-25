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
const KEY = "chronoshift.preferences.v1";
export function loadPreferences(): Preferences {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    return {
      target: typeof raw.target === "string" ? raw.target.slice(0, 80) : "",
      source: typeof raw.source === "string" ? raw.source.slice(0, 80) : "",
      hourCycle: ["auto", "12", "24"].includes(raw.hourCycle)
        ? raw.hourCycle
        : "auto",
      dateOrder: raw.dateOrder === "dmy" ? "dmy" : "mdy",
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
    return { ...DEFAULTS };
  }
}
export function savePreferences(value: Preferences): boolean {
  try {
    if (
      (Object.keys(DEFAULTS) as (keyof Preferences)[]).every(
        (key) => value[key] === DEFAULTS[key],
      )
    )
      localStorage.removeItem(KEY);
    else {
      // Keep the original preference shape for later additions left at their
      // default, as legacy clients expect.
      const stored: Partial<Preferences> = { ...value };
      for (const key of ["design", "pickFrom", "pickTo"] as const)
        if (value[key] === DEFAULTS[key]) delete stored[key];
      localStorage.setItem(KEY, JSON.stringify(stored));
    }
    return true;
  } catch {
    return false;
  }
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

export interface ConversionOptions {
  now?: string;
  sourceZone: string;
  targetZone: string;
  referenceDate?: string;
  dateOrder?: "mdy" | "dmy";
  locale?: string;
  hourCycle?: "auto" | "12" | "24";
}

/** Part of the message as written. */
export interface Mention {
  index: number;
  length: number;
  /** Results that share it here are alternatives to each other. */
  group: string;
}

export interface TimeResult {
  id: string;
  group: string;
  original: string;
  sourceIndex: number;
  endpoint?: "start" | "end";
  /** Shared only by endpoints parsed as one range, never inferred by the UI. */
  rangeId?: string;
  numericDate?: { date: string; order: "mdy" | "dmy" };
  instant?: string;
  dateOnly?: string;
  /** "Now", "in 2 hours" or a timestamp: an instant that no source timezone can change. */
  exact?: boolean;
  sourceZone: string;
  sourceLabel: string;
  /** The place as the message names it, and the timezone that it gave. */
  place?: { name: string; zone: string };
  interpretation?: string;
  assumptions: string[];
  occurrences: number;
  /** Where the message gives this time, once for each mention of it. */
  mentions?: Mention[];
  /** A correction by the user: the source reading in use, and the detected one.
   * Without an instant or date, the corrected time is skipped by a clock change. */
  edited?: {
    civil: string;
    from: string;
    /** A range end that took the timezone chosen for its start. */
    followsStart?: boolean;
  };
}

export interface Conversion {
  results: TimeResult[];
  warnings: string[];
}

export interface DisplayTime {
  time: string;
  date: string;
  zone: string;
  dateShift: number;
}

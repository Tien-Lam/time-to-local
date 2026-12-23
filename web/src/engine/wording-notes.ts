import {
  abbreviations,
  clockEnd,
  countries,
  gap,
  iana,
  names,
  offset,
  rule,
  weekday,
  writtenDate,
} from "./wording-patterns";
import type { Rewriter } from "./wording-patterns";

/** A timezone stated once for several times: "All times ET". */
export interface ZoneNote {
  /** Where the note ends in the reworded text. */
  index: number;
  /** The paragraph the note is in. */
  start: number;
  end: number;
  /** "All times ET" reaches beyond its paragraph; a heading's zone does not. */
  everywhere: boolean;
  /** The zone stands on a line of its own. */
  line: boolean;
  /** "Server time is UTC" covers only what is called server time. */
  server: boolean;
  token: string;
}

const token = `(?:${offset}|${iana}|${abbreviations})\\b(?!/)`;
const named = `(?:${token}|(?:US[ \\t])?(?:Pacific|Eastern|Central|Mountain)(?:[ \\t]time)?\\b|(?:${names})\\b)`;
const place = `(?:(?:${countries})\\b|\\p{L}(?:[\\p{L}.'-]*\\p{L})?(?:[ \\t]\\p{L}(?:[\\p{L}.'-]*\\p{L})?){0,2})(?=[ \\t]{0,3}(?:$|[\\n.,;:)]))`;
const verb =
  "(?:are|is|shown|listed|given|displayed|stated|quoted|noted|below|above|in|as|local[ \\t]to)";

const everywhere = (subject: string, zone: string) =>
  rule(
    `${subject}:?[ \\t]\\(?(?:(?<zone>${zone})\\)?)(?:(?<=\\))[ \\t]\\p{L}[\\p{L}., &'-]{2,80}(?=\\n))?`,
    "giu",
  );
// "All times ET", "All times UK and Ireland".
const ALL_TIMES = everywhere(
  `(?<!\\b(?:at|of|not|are)[ \\t])\\ball[ \\t](?:times?|timestamps|hours|dates[ \\t]and[ \\t]times)\\b(?:[ \\t]${verb}\\b){0,4}`,
  `${named}|${place}`,
);
// "All launches are listed in EST", "Times shown in UTC". A city here may be
// where it happens: "All games in Boston".
const ALL_EVENTS = everywhere(
  `(?:\\ball[ \\t](?:fixtures|launches|events|sessions|games|matches)\\b|(?:(?:^|(?<=[\\n(.]))[ \\t]?|\\b(?:our|the|these)[ \\t])times\\b)(?:[ \\t]${verb}\\b){1,4}`,
  named,
);
// "Server time is UTC."
const SERVER = rule(
  `\\b(?:server|game|raid)[ \\t]times?[ \\t]?(?:is|are|=|:)[ \\t]?(?:in[ \\t])?(?<zone>${named})(?!${gap}\\d)`,
);
// "Monday, 13 April 2026 - CET", "Sun 14 Jun 2026 (ET)".
const HEADING = rule(
  `^(?<keep>[^\\n]{0,40}?${writtenDate})[ \\t]{0,3}(?:[-–—|,][ \\t]{0,3}|\\()(?<zone>${named})\\)?[ \\t]{0,3}(?=\\n)`,
  "gim",
);
// "Time (PDT): 1:01 - 1:06 PM", "Liftoff Time (EST)".
const COLUMN = rule(
  `^(?<keep>[ \\t]{0,3}(?:\\p{L}+[ \\t]){0,2}(?:times?|hours|schedule))[ \\t]?\\((?<zone>${named})\\)(?=[ \\t]{0,3}(?:$|:))`,
  "gimu",
);
// "Central time" on a line of its own. "ART" and "EAT" may be ordinary words.
const ALONE = rule(
  `^(?<keep>[ \\t]{0,3})\\(?(?<zone>(?:UTC|GMT|[ECMP][SD]?T|[CEW]ES?T|BST|IST|JST|KST|SGT|HKT|A[CEW]S?D?T|NZS?D?T|AK[SD]T|HST)\\b|${offset}|${iana}|(?:US[ \\t])?(?:Pacific|Eastern|Central|Mountain)[ \\t]time\\b|(?:${names})\\b)\\)?[ \\t]{0,3}(?=\\n)`,
  "gim",
);
// The Zoom list "Time: Apr 7, 2026 09:00 AM PT / Every week on Tue / ...".
const hasClock = rule(clockEnd, "i");
// A clock on this line, not followed by a zone of its own.
const bareClock = rule(`${clockEnd}(?!${gap}\\(?${token})`, "i");
const endsInClock = rule(`${clockEnd}[ \\t.]{0,3}$`, "i");
const hasDay = rule(
  `${writtenDate}|\\b${weekday}|\\b(?:today|tonight|tomorrow|yesterday)\\b|\\b\\d{1,4}[/.-]\\d{1,2}[/.-]\\d{1,4}\\b|\\b\\d{1,2}/\\d{1,2}\\b`,
  "i",
);
const DATE_ONLY = rule(`^[ \\t]{0,3}${writtenDate}$`, "i");
const RECURRING = rule(
  `^[ \\t]{0,3}Time:[^\\n]{0,60}${clockEnd}[ \\t]{0,3}(?<zone>${named})[^\\n]{0,40}\\n[ \\t]{0,8}Every\\b`,
  "gim",
);

/** Take the notes out of a reworded message, before its times are read. */
export function zoneNotes(
  message: Rewriter,
  read: (phrase: string) => { token: string } | undefined,
): ZoneNote[] {
  const notes: ZoneNote[] = [];
  const section = (index: number, extend: boolean) => {
    const { text } = message;
    const breaks = [...text.matchAll(/\n(?:[ \t·]*\n)+/g)];
    const later = [
      ...breaks.map((match) => match.index!).filter((at) => at >= index),
      text.length,
    ];
    const start = breaks
      .map((match) => match.index! + match[0].length)
      .filter((at) => at <= index)
      .at(-1);
    // A blank line under a heading does not end what it heads.
    const end =
      !extend || hasClock.test(text.slice(index, later[0]))
        ? later[0]
        : (later[1] ?? later[0]);
    return { start: start ?? -1, end };
  };
  // In "7pm / April 11, 2026 (ET) / Doors 6pm" the zone covers 7pm too, but not
  // in "April 9, 7pm / April 10 (ET)" or "Posted 3pm / Webinar April 9 (ET)".
  const belowTime = (match: RegExpMatchArray, start: number) => {
    const above = message.text.slice(Math.max(0, start), match.index).trimEnd();
    return (
      DATE_ONLY.test(match.groups!.keep) &&
      endsInClock.test(above) &&
      !hasDay.test(above)
    );
  };
  const notesAbove = (index: number, start: number) =>
    notes.filter(
      (note) =>
        !note.everywhere &&
        !note.server &&
        note.index > start &&
        note.index < index,
    );
  const take = (
    pattern: RegExp,
    kind: "everywhere" | "heading" | "line" | "server",
    accept: (match: RegExpMatchArray) => boolean = () => true,
  ) =>
    message.blank(pattern, (match, index) => {
      const { zone: written } = match.groups!;
      const zone = read(written) ?? read(written.split(/[ \t]and\b/i)[0]);
      if (!zone || !accept(match)) return false;
      const scope = section(index, kind === "heading");
      // A zone with no time below it belongs to the time above, if any.
      if (
        kind !== "everywhere" &&
        kind !== "server" &&
        !hasClock.test(message.text.slice(index, scope.end))
      )
        return false;
      const covers =
        pattern === HEADING &&
        !notesAbove(index, scope.start).length &&
        belowTime(match, scope.start);
      notes.push({
        index: covers ? scope.start : index,
        ...scope,
        everywhere: kind === "everywhere",
        line: kind === "line",
        server: kind === "server",
        token: zone.token,
      });
      return true;
    });
  // In "3pm Friday / ET / 4pm Saturday / PT" and "3pm / JFK / ET / 6pm" each
  // zone ends the time above. In "ET / 3pm / PT / noon" each one starts a list.
  const followsClock = ({ index }: RegExpMatchArray) => {
    const { start } = section(index!, false);
    if (notesAbove(index!, start).some((note) => note.line)) return false;
    const above = message.text.slice(0, index).trimEnd();
    const nearest = above.lastIndexOf("\n") + 1;
    return bareClock.test(above.slice(Math.min(nearest, Math.max(0, start))));
  };
  for (const match of message.text.matchAll(RECURRING)) {
    const zone = read(match.groups!.zone);
    const index = match.index! + match[0].length;
    if (zone)
      notes.push({
        index,
        ...section(index, false),
        everywhere: false,
        line: false,
        server: false,
        token: zone.token,
      });
  }
  // "Are all times in EST?" and "If all times are in ET, call me" state nothing.
  const states = (match: RegExpMatchArray) =>
    message.text[match.index! + match[0].length] !== "?" &&
    !/\b(?:if|whether|when|unless|not|used[ \t]to[ \t]\p{L}{1,10})[ \t]+$/iu.test(
      message.text.slice(Math.max(0, match.index! - 25), match.index),
    );
  take(ALL_TIMES, "everywhere", states);
  take(ALL_EVENTS, "everywhere", states);
  take(SERVER, "server", states);
  // In "3pm on April 9, 2026 (ET)" the zone belongs to the clock.
  take(HEADING, "heading", ({ groups }) => !hasClock.test(groups!.keep));
  take(COLUMN, "heading");
  take(ALONE, "line", (match) => !followsClock(match));
  return notes;
}

/** The note that covers a time which writes no zone of its own. */
export function noteFor(all: ZoneNote[], index: number): ZoneNote | undefined {
  const notes = all.filter((note) => !note.server);
  const inside = notes.filter(
    (note) => note.start < index && index <= note.end,
  );
  const above = inside.filter((note) => note.index <= index);
  const everywhere = notes.filter((note) => note.everywhere);
  return (
    above
      .filter((note) => !note.everywhere)
      .sort((a, b) => b.index - a.index)[0] ??
    // A footnote closes its own section; a single one covers everything.
    inside.find((note) => note.everywhere) ??
    everywhere
      .filter((note) => note.index <= index)
      .sort((a, b) => b.index - a.index)[0] ??
    everywhere[0]
  );
}

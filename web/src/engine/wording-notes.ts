import {
  abbreviations,
  clockEnd,
  countries,
  iana,
  names,
  offset,
  rule,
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
// A zone below "3:00 PM" belongs to that time, as in text copied from a page.
const clockAbove = rule(`${clockEnd}[ \\t]{0,3}\\n$`, "i");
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
  const add = (index: number, everywhere: boolean, token: string) => {
    const { text } = message;
    const breaks = [...text.matchAll(/\n[ \t]*(?=\n)/g)].map(
      (match) => match.index!,
    );
    const later = [...breaks.filter((at) => at >= index), text.length];
    // A blank line under a heading does not end what it heads.
    const end =
      everywhere || hasClock.test(text.slice(index, later[0]))
        ? later[0]
        : (later[1] ?? later[0]);
    notes.push({
      index,
      start: breaks.filter((at) => at < index).at(-1) ?? 0,
      end,
      everywhere,
      token,
    });
  };
  const take = (
    pattern: RegExp,
    everywhere: boolean,
    belongs: (before: string, match: RegExpMatchArray) => boolean = () => true,
  ) =>
    message.blank(pattern, (match, index) => {
      const { zone: written } = match.groups!;
      if (!belongs(message.text.slice(0, match.index!), match)) return false;
      const zone = read(written) ?? read(written.split(/[ \t]and\b/i)[0]);
      if (!zone) return false;
      add(index, everywhere, zone.token);
      return true;
    });
  for (const match of message.text.matchAll(RECURRING)) {
    const zone = read(match.groups!.zone);
    if (zone) add(match.index! + match[0].length, false, zone.token);
  }
  const statement = (_: string, match: RegExpMatchArray) =>
    message.text[match.index! + match[0].length] !== "?";
  take(ALL_TIMES, true, statement);
  take(ALL_EVENTS, true, statement);
  // In "3pm on April 9, 2026 (ET)" the zone belongs to the clock.
  take(HEADING, false, (_, { groups }) => !hasClock.test(groups!.keep));
  take(COLUMN, false);
  take(ALONE, false, (before) => !clockAbove.test(before));
  return notes;
}

/** The note that covers a time which writes no zone of its own. */
export function noteFor(
  notes: ZoneNote[],
  index: number,
): ZoneNote | undefined {
  const inside = notes.filter(
    (note) => note.start <= index && index <= note.end,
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

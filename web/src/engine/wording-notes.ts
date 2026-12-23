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
  /** A note in a heading reaches to the end of its paragraph. */
  end?: number;
  token: string;
}

const token = `(?:${offset}|${iana}|${abbreviations})\\b(?!/)`;
const named = `(?:${token}|(?:US[ \\t])?(?:Pacific|Eastern|Central|Mountain)(?:[ \\t]time)?\\b|(?:${names})\\b)`;
const place = `(?:${countries})\\b|\\p{L}[\\p{L}.'-]*(?:[ \\t]\\p{L}[\\p{L}.'-]*){0,2}`;
const verb =
  "(?:are|is|shown|listed|given|displayed|stated|quoted|noted|below|above|in|as|local[ \\t]to)";

const everywhere = (subject: string, zone: string) =>
  rule(
    `${subject}:?[ \\t]\\(?(?:(?<zone>${zone})\\)?)(?:(?<=\\))[ \\t]\\p{L}[\\p{L}., &'-]{2,80}(?=\\n))?`,
    "giu",
  );
// "All times ET", "All times UK and Ireland".
const ALL_TIMES = everywhere(
  `\\ball[ \\t](?:times?|timestamps|hours|dates[ \\t]and[ \\t]times)\\b(?:[ \\t]${verb}\\b){0,4}`,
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
// "Central time" on a line of its own.
const ALONE = rule(
  `^(?<keep>[ \\t]{0,3})\\(?(?<zone>${named})\\)?[ \\t]{0,3}(?=\\n)`,
  "gim",
);
// The Zoom list "Time: Apr 7, 2026 09:00 AM PT / Every week on Tue / ...".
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
  const paragraphEnd = (index: number) => {
    const rest = message.text.slice(index).search(/\n[ \t]*\n/);
    return rest < 0 ? message.text.length : index + rest;
  };
  const take = (pattern: RegExp, everywhere: boolean) =>
    message.blank(pattern, ({ groups }, index) => {
      // "UK and Ireland": the shortest reading that names a zone.
      const words = groups!.zone.split(/[ \t]/);
      const zone =
        read(groups!.zone) ??
        words
          .map((_, i) => read(words.slice(0, words.length - i).join(" ")))
          .find(Boolean);
      if (!zone) return false;
      notes.push({
        index,
        end: everywhere ? undefined : paragraphEnd(index),
        token: zone.token,
      });
      return true;
    });
  for (const match of message.text.matchAll(RECURRING)) {
    const zone = read(match.groups!.zone);
    const index = match.index! + match[0].length;
    if (zone)
      notes.push({ index, end: paragraphEnd(index), token: zone.token });
  }
  take(ALL_TIMES, true);
  take(ALL_EVENTS, true);
  take(HEADING, false);
  take(COLUMN, false);
  take(ALONE, false);
  return notes;
}

/** The note that covers a time which writes no zone of its own. */
export function noteFor(
  notes: ZoneNote[],
  index: number,
): ZoneNote | undefined {
  const heading = notes
    .filter((note) => note.end !== undefined)
    .filter((note) => note.index <= index && index <= note.end!)
    .sort((a, b) => b.index - a.index)[0];
  if (heading) return heading;
  const everywhere = notes
    .filter((note) => note.end === undefined)
    .sort((a, b) => a.index - b.index);
  // A later note starts a new section; a single one may be a footnote.
  return (
    everywhere.filter((note) => note.index <= index).at(-1) ?? everywhere[0]
  );
}

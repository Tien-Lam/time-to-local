/**
 * The one list of weekday and month names. Patterns differ in how much of a
 * name they accept, but all of them are built from these.
 */
export const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
/** The first three letters: "mon|tue|…" and "jan|feb|…", without a group. */
export const dayStart = [...DAYS.slice(1), DAYS[0]].join("|");
export const monthStart = MONTHS.join("|");
export const dateStart = `${dayStart}|${monthStart}`;
/** Whole weekday names, without the "day" that ends them. */
export const dayStem = "mon|tues|wednes|thurs|fri|satur|sun";
/** A captured weekday, short or whole. */
export const dayName = `(${dayStart})(?:day|s|sday|nesday|rs|rsday|urday)?`;
/** Usual spellings, short or whole, without a group. */
export const daySpellings =
  "mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?";
export const monthSpellings =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
/** The weekday a name stands for, counted from Sunday. */
export const dayIndex = (name: string): number =>
  DAYS.indexOf(name.slice(0, 3).toLowerCase());

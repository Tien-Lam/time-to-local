import { resultGroups, type ResultGroup } from "./presentation";
import type { TimeResult } from "./types";

/** Readings chosen by the user, keyed by the question each one answers. */
export type Choices = Readonly<Record<string, string>>;

export interface Question {
  id: string;
  /** What has several readings: "CST", or the time as written. */
  subject: string;
  /** Whether the readings differ only in the place the sender meant. */
  places: boolean;
  options: { id: string; label: string }[];
  chosen?: string;
}

/** "CST" from "CST · China Standard". */
const zoneWord = (result: TimeResult) => result.sourceLabel.split(" · ")[0];

const reading = (result: TimeResult) =>
  `${result.sourceZone}|${result.interpretation ?? ""}|${result.edited?.civil ?? ""}`;

/** The entries of one mention, which are alternatives to each other. */
function mentions(group: ResultGroup): TimeResult[][] {
  const found = new Map<string, TimeResult[]>();
  for (const entry of group.entries)
    found.set(entry.group, [...(found.get(entry.group) ?? []), entry]);
  return [...found.values()];
}

/** Whether these readings differ only in what their timezone word means. */
function byPlace(entries: readonly TimeResult[]): boolean {
  return (
    new Set(entries.map((entry) => entry.sourceZone)).size === entries.length &&
    new Set(entries.map(zoneWord)).size === 1 &&
    entries.every(
      ({ interpretation }) =>
        interpretation &&
        !/occurrence|Read as|Starting|Date context/.test(interpretation),
    )
  );
}

/** What a reading is called on its button. */
function label(result: TimeResult): string {
  return (result.interpretation ?? result.sourceLabel)
    .replace(/ Standard\b/, "")
    .replace(" (clocks move back)", "");
}

/** What the group asks. One answer about "CST" covers each CST in a message,
 * while two times that lack am or pm can each mean something else. */
export function question(
  group: ResultGroup,
  choices: Choices = {},
): Question | undefined {
  if (!group.ambiguous) return;
  const open = mentions(group).filter((entries) => entries.length > 1);
  const all = open.flat();
  const places = open.every(byPlace);
  const options = [
    ...new Map(
      all.map((entry) => [
        places ? entry.sourceZone : reading(entry),
        { id: places ? entry.sourceZone : reading(entry), label: label(entry) },
      ]),
    ).values(),
  ];
  // A range's ends can fail to share readings. Then no one button settles it.
  if (
    options.length < 2 ||
    new Set(options.map((option) => option.label)).size < options.length ||
    !open.every((entries) => entries.length === options.length)
  )
    return;
  const id = places
    ? `${zoneWord(all[0])}|${options.map((option) => option.id).join("|")}`
    : `${group.id}|${options.map((option) => option.id).join("|")}`;
  return {
    id,
    subject: places ? zoneWord(all[0]) : `“${all[0].original}”`,
    places,
    options,
    ...(choices[id] ? { chosen: choices[id] } : {}),
  };
}

/** The questions a message leaves open or has had answered, each one once. */
export function questions(
  results: TimeResult[],
  choices: Choices = {},
): Question[] {
  const found = new Map<string, Question>();
  for (const group of resultGroups(results)) {
    const asked = question(group, choices);
    if (asked && !found.has(asked.id)) found.set(asked.id, asked);
  }
  return [...found.values()];
}

/** Drops the readings that a choice has ruled out. */
export function applyChoices(
  results: TimeResult[],
  choices: Choices,
): TimeResult[] {
  if (!Object.keys(choices).length) return results;
  return resultGroups(results).flatMap((group) => {
    const asked = question(group, choices);
    if (!asked?.chosen) return group.entries;
    return mentions(group).flatMap((entries) => {
      const kept = entries.filter(
        (entry) =>
          (asked.places ? entry.sourceZone : reading(entry)) === asked.chosen,
      );
      if (!kept.length) return entries;
      // "3pm CST, so 3pm in China": the second mention gives only one of the
      // readings of the first, and keeps it whatever the first turns out to be.
      const own = entries
        .filter((entry) => !kept.includes(entry))
        .flatMap((entry) => {
          const alone = (entry.mentions ?? []).filter((mention) =>
            entries.every(
              (other) =>
                other === entry ||
                !other.mentions?.some(({ index }) => index === mention.index),
            ),
          );
          return alone.length
            ? [
                {
                  ...entry,
                  group: `${entry.group}-${entry.sourceZone}`,
                  mentions: alone,
                  occurrences: alone.length,
                },
              ]
            : [];
        });
      return [...kept, ...own];
    });
  });
}

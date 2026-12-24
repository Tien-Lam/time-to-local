import {
  alternatives,
  clockEnd,
  gap,
  rule,
  writtenDate,
} from "./wording-patterns";
import type { Rule } from "./wording-patterns";
import {
  cityZones,
  contradictingState,
  placeInRegion,
  regionNames,
} from "./zones";

const region = alternatives([...regionNames]);
const words = "\\p{L}[\\p{L}.’'-]*(?:[ \\t]\\p{L}[\\p{L}.’'-]*){0,3}?";
const clockAndDate = `${clockEnd}(?:${gap},?${gap}(?:on[ \\t])?${writtenDate})?`;

const hasDate = rule(`${writtenDate}|\\b\\d{1,2}/\\d{1,2}/\\d{2,4}\\b`, "i");

/** Codes of states that are also words or initials in a message. */
const WORD_CODES = /^(?:HI|ID|IN|LA|MA|ME|OK|ON|OR|PA)$/;

/** Places written with punctuation that the parser would take for an ending. */
export const PLACE_NAMES: Rule[] = [
  // "St. John’s" and "Xi’an" as phones and word processors write them.
  [/(?<keep>\p{L})’(?=\p{L})/gu, () => "'"],
  [/\bU\.K\.?(?!\w)/g, () => "UK"],
  // "3pm in St. Louis", "6am in Washington, D.C."
  [
    /\bSt\.(?=[ \t](?<name>\p{Lu}[\p{L}’'-]+))/gu,
    ({ groups }) => (cityZones(`St ${groups!.name}`).length ? "St" : undefined),
  ],
  [/\bWashington,?[ \t]D(?:\.[ \t]?C\.|C\b)/gi, () => "Washington DC"],
  // "6am in Denver, CO on 2 Jan", "3pm in Cambridge, UK 5pm", "Houston, TX 77002".
  [
    rule(
      `(?<keep>${clockAndDate})${gap}(?<in>(?:in|at)[ \\t])?(?<city>${words}),[ \\t]?(?<region>${region})(?![\\p{L}\\d])(?:[ \\t]\\d{5}(?!\\d))?(?![ \\t:]{1,3}\\d{1,2}(?:[:.]\\d\\d|[ \\t]?[ap]\\.?m))(?<list>,?[ \\t](?:and|or|&)[ \\t])?`,
      "giu",
    ),
    ({ groups, input, index, 0: whole }) => {
      const { city, region: written, in: placed, list } = groups!;
      // "London, New York and Tokyo" is a list.
      if (list && (/^washington$/i.test(written) || cityZones(written).length))
        return;
      const rest = input!.slice(index! + whole.length - (list?.length ?? 0));
      const ends = /^(?:[ \t]*(?:$|[\n.,;)])|[ \t]+on[ \t])/.test(rest);
      const known = cityZones(city, !!placed).length > 0;
      // "IN LONDON, ON FRIDAY", "in London, OK?", "in Slack, HI all".
      if (
        WORD_CODES.test(written) &&
        (!/^(?:in|at)/.test(placed ?? "") || !(ends || (known && list)))
      )
        return;
      if (!/^\p{Lu}/u.test(written)) return;
      if (written.length <= 3 && written !== written.toUpperCase()) return;
      if (!known && (!placed || !/^\p{Lu}/u.test(city))) return;
      // "3PM IN PERSON, OK": capitals make any word look like a code.
      if (
        !known &&
        (city === city.toUpperCase() || /^(?:OK|HI)$/.test(written))
      )
        return;
      const zone = placeInRegion(city, written);
      if (zone) return ` ${zone}${list ?? ""}`;
      // Say so for a town like "Melbourne, KY", rather than use its namesake.
      const state =
        known &&
        ends &&
        !WORD_CODES.test(written) &&
        contradictingState(city, written);
      return state ? ` in ${city} ${state}${list ?? ""}` : undefined;
    },
  ],
  // "In London, 6am on 2 Jan" is "London: 6am on 2 Jan".
  [
    rule(
      `(?<keep>(?:^|[\\n.;|])[ \\t]{0,3})in[ \\t](?<city>${words}),(?=[ \\t]{1,3}\\d)`,
      "giu",
    ),
    ({ groups }) =>
      cityZones(groups!.city, true).length === 1
        ? `${groups!.city}:`
        : undefined,
  ],
  // "2 Jan 2027, 6am, London" ends with its place. Without a date, the name
  // after "3pm, Austin" may be who wrote it.
  [
    rule(
      `(?<keep>${clockAndDate}),(?=[ \\t]{1,3}(?<city>${words})[ \\t]{0,3}(?:$|[\\n;)]))`,
      "gimu",
    ),
    ({ groups, input, index }) =>
      /^\p{Lu}/u.test(groups!.city) &&
      cityZones(groups!.city).length === 1 &&
      hasDate.test(
        input!.slice(input!.lastIndexOf("\n", index!) + 1, index) +
          groups!.keep,
      )
        ? " in"
        : undefined,
  ],
];

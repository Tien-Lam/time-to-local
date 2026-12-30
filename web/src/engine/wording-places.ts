import {
  alternatives,
  clockEnd,
  gap,
  rule,
  weekday,
  writtenDate,
} from "./wording-patterns";
import { COUNTRIES, EVERYDAY_NAMES } from "./gazetteer";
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

const day = `(?:today|tonight|tomorrow|(?:this[ \\t]|next[ \\t])?${weekday}|${writtenDate})`;
const clock =
  "(?:\\d{1,2}(?:[:.]\\d\\d)?[ \\t]?[ap]\\.?m\\b\\.?|\\d{1,2}:\\d\\d\\b|noon\\b|midnight\\b)";
const clocks = `(?:\\d{1,2}(?::\\d\\d)?[ \\t]?(?:-|–|to)[ \\t]?)?${clock}(?:[ \\t]?(?:-|–|to)[ \\t]?${clock})?`;

/** The one place that lower-case letters name, as the parser reads it. */
function typedPlace(written: string): string | undefined {
  const name = written.trim();
  // Also people and food: "chad 4pm", "Turkey 4pm".
  if (/^(?:chad|georgia|israel|jordan|turkey)$/i.test(name)) return;
  const country = COUNTRIES[name.toLowerCase()];
  if (country && !EVERYDAY_NAMES.test(name)) return country;
  return cityZones(name).length === 1
    ? // The dot of "st. louis" would end the name.
      name
        .replace(/^st\./i, "St")
        .replace(/(?<![\p{L}'’])\p{L}/gu, (letter) => letter.toUpperCase())
    : undefined;
}

const inPlace = (place: string) =>
  place.includes("/") ? place : `in ${place}`;

/** Places written with punctuation that the parser would take for an ending. */
export const PLACE_NAMES: Rule[] = [
  // "4pm et": the parser would take these lower-case letters for UTC.
  [
    rule(
      `(?<keep>${clockEnd}[ \\t]?)(?<zone>[ecmp]t)(?=[ \\t]{0,3}(?:$|[\\n,.;:!?)/&–-]|(?:on|and|or|to)\\b|${day}))`,
      "g",
    ),
    ({ groups }) => groups!.zone.toUpperCase(),
  ],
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
  // "tokyo 4pm", "Tokyo time tomorrow 4pm", "tomorrow in japan 9am": typed in a
  // hurry, with nothing else on the line that could give the timezone.
  [
    rule(
      `(?<keep>^[ \\t]{0,3})(?<first>${day}[ \\t]{1,3})?(?:in[ \\t])?(?<city>${words})(?:[ \\t]time)?[ \\t]{1,3}(?<clock>(?:${day}[ \\t]{1,3})?${clocks})(?=(?:[ \\t]{1,3}(?:on[ \\t])?${day})?[ \\t]{0,3}$)`,
      "gimu",
    ),
    ({ groups }) => {
      const { first = "", city, clock } = groups!;
      const place = typedPlace(city);
      return place && `${first}${clock} ${inPlace(place)}`;
    },
  ],
  // "4pm, tokyo", "4pm in the uk", "tomorrow 4pm tokyo time".
  [
    rule(
      `(?<keep>^[ \\t]{0,3}(?:${day}[ \\t]{1,3}(?:at[ \\t])?)?${clocks})(?<mark>[ \\t]{0,3}[,–-])?[ \\t]{1,3}(?:in[ \\t](?:the[ \\t])?)?(?<city>${words})(?:[ \\t]time)?(?=(?:[ \\t]{1,3}(?:on[ \\t])?${day})?[ \\t]{0,3}$)`,
      "gimu",
    ),
    ({ groups }) => {
      const { city, mark } = groups!;
      // "3pm, Austin" may end with who wrote it.
      if (mark && /^\p{Lu}/u.test(city)) return;
      const place = typedPlace(city);
      return place && ` ${inPlace(place)}`;
    },
  ],
  // "Raid 4pm tokyo tomorrow": the place must not come between time and day.
  [
    rule(
      `(?<keep>${clockEnd})[ \\t]{1,3}(?<city>\\p{Ll}[\\p{L}.’'-]*(?:[ \\t]\\p{Ll}[\\p{L}.’'-]*){0,3}?)(?:[ \\t]time)?(?=[ \\t]{1,3}(?:on[ \\t])?(?:today|tonight|tomorrow|\\p{L}{3,6}day|${writtenDate})\\b)`,
      "gu",
    ),
    ({ groups }) => {
      const place = typedPlace(groups!.city);
      return place && !place.includes("/") ? ` in ${place}` : undefined;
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

const capitals = (name: string) =>
  /^(?:dc|hcmc|hk|la|nyc|sf|uae|uk|usa?)$/.test(name)
    ? name.toUpperCase()
    : name.replace(
        /(?<![\p{L}'’])(?!(?:am|au|da|de|del|es|of|the)(?!\p{L}))\p{L}/gu,
        (letter) => letter.toUpperCase(),
      );

/** The name of a place as the message has it, where a result's label is the
 * city that its timezone is called after: "boston" for New York. */
export function writtenPlace(quote: string, zone: string): string | undefined {
  const found = quote.match(/\p{L}[\p{L}.’'-]*/gu) ?? [];
  for (let count = Math.min(4, found.length); count; count--)
    for (let from = 0; from + count <= found.length; from++) {
      const name = found.slice(from, from + count).join(" ");
      if (!quote.includes(name)) continue;
      const country = COUNTRIES[name.toLowerCase()];
      if (country !== zone && !cityZones(name, true).includes(zone)) continue;
      return name === name.toLowerCase() ? capitals(name) : name;
    }
  return undefined;
}

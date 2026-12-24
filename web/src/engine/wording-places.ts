import { COUNTRY_ZONES, STATES } from "./gazetteer";
import {
  alternatives,
  clockEnd,
  gap,
  rule,
  writtenDate,
} from "./wording-patterns";
import type { Rule } from "./wording-patterns";
import { agree, cityZones } from "./zones";

const regions = new Map<string, string[]>([
  ...STATES.map(([name, , ...zones]): [string, string[]] => [
    name.toLowerCase(),
    zones,
  ]),
  ...Object.entries(COUNTRY_ZONES),
]);
const states = new Set(STATES.map(([name]) => name.toLowerCase()));
const codes = new Map(
  STATES.map(([, code, ...zones]): [string, string[]] => [code, zones]),
);
const region = alternatives([...regions.keys(), ...codes.keys()]);
const words = "\\p{L}[\\p{L}.’'-]*(?:[ \\t]\\p{L}[\\p{L}.’'-]*){0,3}?";
const clockAndDate = `${clockEnd}(?:${gap},?${gap}(?:on[ \\t])?${writtenDate})?`;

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
  // "6am in Denver, CO on 2 Jan", "3pm in Cambridge, UK". The state or country
  // settles the clock of a city that is unknown or that shares its name.
  [
    rule(
      `(?<keep>${clockAndDate})${gap}(?<in>(?:in|at)[ \\t])?(?<city>${words}),[ \\t]?(?<region>${region})(?![\\p{L}\\d])(?![ \\t:]{1,3}\\d{1,2}(?:[:.]\\d\\d|[ \\t]?[ap]\\.?m))`,
      "giu",
    ),
    ({ groups }) => {
      const { city, region: written, in: placed } = groups!;
      const code = codes.get(written);
      const zones =
        code ??
        (/^\p{Lu}/u.test(written)
          ? regions.get(written.toLowerCase())
          : undefined);
      if (!zones) return;
      const own = cityZones(city, !!placed);
      const known =
        own.find((zone) => zones.includes(zone)) ??
        own.find((zone) => zones.some((other) => agree(zone, other)));
      const state = states.has(written.toLowerCase()) || !!code;
      // Vancouver, WA keeps Washington's clock, not that of its namesake.
      if (known) return ` ${zones.length === 1 && state ? zones[0] : known}`;
      if (!placed || !/^\p{Lu}/u.test(city)) return;
      if (!own.length) return zones.length === 1 ? ` ${zones[0]}` : undefined;
      // "in Boston, CT" may name Central Time, and "in London, France" two places.
      if (!state || /^[CM]T$/.test(written)) return;
      // Another Paris: Texas has two clocks, so the city must be corrected.
      return zones.length === 1 ? ` ${zones[0]}` : ` in ${city} ${written}`;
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
  // "2 Jan 2027, 6am, London" ends with its place.
  [
    rule(
      `(?<keep>${clockAndDate}),(?=[ \\t]{1,3}(?<city>${words})[ \\t]{0,3}(?:$|[\\n;)]))`,
      "gimu",
    ),
    ({ groups }) =>
      /^\p{Lu}/u.test(groups!.city) && cityZones(groups!.city).length === 1
        ? " in"
        : undefined,
  ],
];

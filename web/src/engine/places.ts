import { SHARED, SINGLE } from "./abbreviations";
import { cityZones, offsetMinutes } from "./zones";

/** Places by source label: "EST", or "CST · China Standard" if it is shared. */
const PLACES_BY_LABEL = new Map([
  ...Object.entries(SINGLE).map(([label, { places = [] }]) => [label, places]),
  ...Object.entries(SHARED).flatMap(([label, meanings]) =>
    Object.entries(meanings).map(([meaning, { places = [] }]) => [
      `${label} · ${meaning}`,
      places,
    ]),
  ),
] as [string, string[]][]);

/** Source labels that name a timezone without naming a place or an offset. */
export const placelessLabels = [...PLACES_BY_LABEL.keys()].filter(
  (label) => !["UTC", "ZULU"].includes(label),
);

/**
 * Up to three places whose clocks agree with the source timezone at that
 * moment. "3pm EST" in July is not New York time, so it names Panama City; no
 * large city is on PST then, so it names none.
 */
export function sourcePlaces(
  label: string,
  zone: string,
  instant: string,
): string[] {
  const offset = offsetMinutes(zone, instant);
  return (PLACES_BY_LABEL.get(label) ?? [])
    .filter((place) => {
      const [own] = cityZones(place, true);
      return own !== undefined && offsetMinutes(own, instant) === offset;
    })
    .slice(0, 3);
}

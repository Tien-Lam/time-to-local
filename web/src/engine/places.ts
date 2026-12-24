import { AMBIGUOUS, FIXED, offsetMinutes } from "./zones";

/** An IANA timezone, then well-known places that keep its clock. */
type Places = [zone: string, ...names: string[]];

const NEW_YORK: Places = ["America/New_York", "New York", "Miami"];
const TORONTO: Places = ["America/Toronto", "Toronto"];
const CHICAGO: Places = ["America/Chicago", "Chicago", "Dallas", "Houston"];
const DENVER: Places = ["America/Denver", "Denver", "Salt Lake City"];
const PACIFIC: Places = [
  "America/Los_Angeles",
  "Los Angeles",
  "Seattle",
  "San Francisco",
];
const ALASKA: Places = ["America/Anchorage", "Anchorage", "Fairbanks"];
const NEWFOUNDLAND: Places = ["America/St_Johns", "St. John’s"];
const LISBON: Places = ["Europe/Lisbon", "Lisbon", "Porto"];
const CENTRAL_EUROPE: Places[] = [
  ["Europe/Paris", "Paris"],
  ["Europe/Berlin", "Berlin"],
  ["Europe/Madrid", "Madrid"],
];
const EASTERN_EUROPE: Places[] = [
  ["Europe/Athens", "Athens"],
  ["Europe/Helsinki", "Helsinki"],
  ["Europe/Kyiv", "Kyiv"],
];
const SYDNEY: Places = ["Australia/Sydney", "Sydney", "Melbourne"];
const ADELAIDE: Places = ["Australia/Adelaide", "Adelaide"];
const NEW_ZEALAND: Places = [
  "Pacific/Auckland",
  "Auckland",
  "Wellington",
  "Christchurch",
];

/**
 * Where each abbreviation is used, best known first. Places that keep it all
 * year follow those that leave it in summer. UTC belongs to no place.
 */
const PLACES: Record<string, Places[]> = {
  GMT: [
    ["Europe/London", "London"],
    ["Europe/Dublin", "Dublin"],
    ["Africa/Accra", "Accra"],
    ["Atlantic/Reykjavik", "Reykjavik"],
    ["Africa/Dakar", "Dakar"],
  ],
  EST: [
    NEW_YORK,
    TORONTO,
    ["America/Panama", "Panama City"],
    ["America/Jamaica", "Kingston"],
    ["America/Cancun", "Cancún"],
  ],
  EDT: [NEW_YORK, TORONTO],
  CDT: [CHICAGO],
  MST: [DENVER, ["America/Phoenix", "Phoenix", "Tucson"]],
  MDT: [DENVER, ["America/Boise", "Boise"]],
  PST: [PACIFIC],
  PDT: [PACIFIC],
  AKST: [ALASKA],
  AKDT: [ALASKA],
  HST: [["Pacific/Honolulu", "Honolulu", "Hilo"]],
  NST: [NEWFOUNDLAND],
  NDT: [NEWFOUNDLAND],
  WET: [LISBON],
  WEST: [LISBON],
  CET: [
    ...CENTRAL_EUROPE,
    ["Africa/Algiers", "Algiers"],
    ["Africa/Tunis", "Tunis"],
  ],
  CEST: CENTRAL_EUROPE,
  EET: [
    ...EASTERN_EUROPE,
    ["Europe/Kaliningrad", "Kaliningrad"],
    ["Africa/Tripoli", "Tripoli"],
  ],
  EEST: EASTERN_EUROPE,
  MSK: [["Europe/Moscow", "Moscow", "St. Petersburg"]],
  JST: [["Asia/Tokyo", "Tokyo", "Osaka"]],
  KST: [["Asia/Seoul", "Seoul", "Busan"]],
  HKT: [["Asia/Hong_Kong", "Hong Kong"]],
  SGT: [["Asia/Singapore", "Singapore"]],
  PHT: [["Asia/Manila", "Manila", "Cebu"]],
  ICT: [
    ["Asia/Bangkok", "Bangkok"],
    ["Asia/Ho_Chi_Minh", "Hanoi"],
    ["Asia/Phnom_Penh", "Phnom Penh"],
  ],
  WIB: [["Asia/Jakarta", "Jakarta", "Bandung"]],
  PKT: [["Asia/Karachi", "Karachi", "Lahore", "Islamabad"]],
  NPT: [["Asia/Kathmandu", "Kathmandu"]],
  AEST: [SYDNEY, ["Australia/Brisbane", "Brisbane", "Cairns"]],
  AEDT: [SYDNEY, ["Australia/Hobart", "Hobart"]],
  ACST: [ADELAIDE, ["Australia/Darwin", "Darwin"]],
  ACDT: [ADELAIDE],
  AWST: [["Australia/Perth", "Perth"]],
  NZST: [NEW_ZEALAND],
  NZDT: [NEW_ZEALAND],
  WAT: [
    ["Africa/Lagos", "Lagos"],
    ["Africa/Kinshasa", "Kinshasa"],
    ["Africa/Luanda", "Luanda"],
  ],
  CAT: [
    ["Africa/Harare", "Harare"],
    ["Africa/Lusaka", "Lusaka"],
    ["Africa/Maputo", "Maputo"],
  ],
  EAT: [
    ["Africa/Nairobi", "Nairobi"],
    ["Africa/Addis_Ababa", "Addis Ababa"],
    ["Africa/Kampala", "Kampala"],
  ],
  SAST: [["Africa/Johannesburg", "Johannesburg", "Cape Town", "Durban"]],
  BRT: [["America/Sao_Paulo", "São Paulo", "Rio de Janeiro", "Brasília"]],
  ART: [["America/Argentina/Buenos_Aires", "Buenos Aires"]],
  TRT: [["Europe/Istanbul", "Istanbul", "Ankara"]],
  VET: [["America/Caracas", "Caracas"]],
  PYT: [["America/Asuncion", "Asunción"]],
  ALMT: [["Asia/Almaty", "Almaty", "Astana"]],
  YEKT: [["Asia/Yekaterinburg", "Yekaterinburg", "Chelyabinsk"]],
  OMST: [["Asia/Omsk", "Omsk"]],
  NOVT: [["Asia/Novosibirsk", "Novosibirsk"]],
  KRAT: [["Asia/Krasnoyarsk", "Krasnoyarsk"]],
  IRKT: [["Asia/Irkutsk", "Irkutsk"]],
  YAKT: [["Asia/Yakutsk", "Yakutsk"]],
  VLAT: [["Asia/Vladivostok", "Vladivostok"]],
  MAGT: [["Asia/Magadan", "Magadan"]],
  // Shared abbreviations, under the label each meaning is shown with.
  "CST · US Central Standard": [CHICAGO],
  "CST · China Standard": [
    ["Asia/Shanghai", "Beijing", "Shanghai", "Shenzhen"],
  ],
  "IST · India Standard": [["Asia/Kolkata", "Mumbai", "Delhi", "Bengaluru"]],
  "IST · Irish Standard": [["Europe/Dublin", "Dublin", "Cork"]],
  "BST · British Summer": [["Europe/London", "London", "Edinburgh", "Cardiff"]],
  "BST · Bangladesh Standard": [["Asia/Dhaka", "Dhaka", "Chittagong"]],
  "AST · Atlantic Standard": [
    ["America/Halifax", "Halifax"],
    ["America/Puerto_Rico", "San Juan"],
    ["America/Santo_Domingo", "Santo Domingo"],
  ],
  "AST · Arabia Standard": [
    ["Asia/Riyadh", "Riyadh"],
    ["Asia/Kuwait", "Kuwait City"],
    ["Asia/Qatar", "Doha"],
  ],
};

/** Source labels that name a timezone without naming a place or an offset. */
export const placelessLabels = [
  ...Object.keys(FIXED).filter((label) => !["UTC", "ZULU"].includes(label)),
  ...Object.entries(AMBIGUOUS).flatMap(([label, meanings]) =>
    meanings.map(([, meaning]) => `${label} · ${meaning}`),
  ),
];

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
  if (!Object.hasOwn(PLACES, label)) return [];
  const offset = offsetMinutes(zone, instant);
  return PLACES[label]
    .filter(([place]) => offsetMinutes(place, instant) === offset)
    .flatMap(([, ...names]) => names)
    .slice(0, 3);
}

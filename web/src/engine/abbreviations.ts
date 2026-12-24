/**
 * The one list of timezone abbreviations: what each means, the full names that
 * mean the same, and where it is used. Reading, the picker and the places shown
 * beside a result are all derived from it.
 */
export interface Meaning {
  /** Minutes ahead of UTC. */
  offset: number;
  /** Full names, in lower case. */
  names?: string[];
  /**
   * Places in the gazetteer that use it, best known first. Those that keep it
   * all year follow those that leave it in summer. UTC belongs to no place.
   */
  places?: string[];
}
const at = (offset: number, names = "", places = ""): Meaning => ({
  offset,
  names: names ? names.split("|") : [],
  places: places ? places.split("|") : [],
});

const CENTRAL_EUROPE = "Paris|Berlin|Madrid";
const EASTERN_EUROPE = "Athens|Helsinki|Kyiv";
const PACIFIC = "Los Angeles|Seattle|San Francisco";
const NEW_ZEALAND = "Auckland|Wellington|Christchurch";

export const SINGLE: Record<string, Meaning> = {
  UTC: at(0, "coordinated universal time"),
  GMT: at(0, "greenwich mean time", "London|Dublin|Accra|Reykjavik|Dakar"),
  ZULU: at(0),
  EST: at(
    -300,
    "eastern standard time",
    "New York|Miami|Toronto|Panama City|Kingston|Cancún",
  ),
  EDT: at(-240, "eastern daylight time", "New York|Miami|Toronto"),
  CDT: at(-300, "central daylight time", "Chicago|Dallas|Houston"),
  MST: at(
    -420,
    "mountain standard time",
    "Denver|Salt Lake City|Phoenix|Tucson",
  ),
  MDT: at(-360, "mountain daylight time", "Denver|Salt Lake City|Boise"),
  PST: at(-480, "pacific standard time", PACIFIC),
  PDT: at(-420, "pacific daylight time", PACIFIC),
  AKST: at(-540, "alaska standard time", "Anchorage|Fairbanks"),
  AKDT: at(-480, "alaska daylight time", "Anchorage|Fairbanks"),
  HST: at(
    -600,
    "hawaii standard time|hawaii-aleutian standard time",
    "Honolulu|Hilo",
  ),
  NST: at(-210, "newfoundland standard time", "St. John’s"),
  NDT: at(-150, "newfoundland daylight time", "St. John’s"),
  WET: at(0, "western european time", "Lisbon|Porto"),
  WEST: at(60, "western european summer time", "Lisbon|Porto"),
  CET: at(
    60,
    "central european time|central european standard time",
    `${CENTRAL_EUROPE}|Algiers|Tunis`,
  ),
  CEST: at(120, "central european summer time", CENTRAL_EUROPE),
  EET: at(
    120,
    "eastern european time|eastern european standard time",
    `${EASTERN_EUROPE}|Kaliningrad|Tripoli`,
  ),
  EEST: at(180, "eastern european summer time", EASTERN_EUROPE),
  MSK: at(180, "moscow standard time", "Moscow|St. Petersburg"),
  JST: at(540, "japan standard time", "Tokyo|Osaka"),
  KST: at(540, "korea standard time|korean standard time", "Seoul|Busan"),
  HKT: at(480, "hong kong time", "Hong Kong"),
  SGT: at(480, "singapore time|singapore standard time", "Singapore"),
  PHT: at(480, "philippine time|philippine standard time", "Manila|Cebu"),
  ICT: at(420, "indochina time", "Bangkok|Hanoi|Phnom Penh"),
  WIB: at(420, "western indonesia time", "Jakarta|Bandung"),
  PKT: at(300, "pakistan standard time", "Karachi|Lahore|Islamabad"),
  NPT: at(345, "nepal time", "Kathmandu"),
  AEST: at(
    600,
    "australian eastern standard time",
    "Sydney|Melbourne|Brisbane|Cairns",
  ),
  AEDT: at(660, "australian eastern daylight time", "Sydney|Melbourne|Hobart"),
  ACST: at(570, "australian central standard time", "Adelaide|Darwin"),
  ACDT: at(630, "australian central daylight time", "Adelaide"),
  AWST: at(480, "australian western standard time", "Perth"),
  NZST: at(720, "new zealand standard time", NEW_ZEALAND),
  NZDT: at(780, "new zealand daylight time", NEW_ZEALAND),
  WAT: at(
    60,
    "west africa time|west africa standard time",
    "Lagos|Kinshasa|Luanda",
  ),
  CAT: at(120, "central africa time", "Harare|Lusaka|Maputo"),
  EAT: at(180, "east africa time", "Nairobi|Addis Ababa|Kampala"),
  SAST: at(
    120,
    "south africa standard time|south african standard time",
    "Johannesburg|Cape Town|Durban",
  ),
  BRT: at(
    -180,
    "brasilia time|brasília time",
    "São Paulo|Rio de Janeiro|Brasília",
  ),
  ART: at(-180, "argentina time", "Buenos Aires"),
  TRT: at(180, "", "Istanbul|Ankara"),
  // Chrono's built-in offsets for these predate changes in the IANA rules.
  VET: at(-240, "", "Caracas"),
  PYT: at(-180, "", "Asunción"),
  ALMT: at(300, "", "Almaty|Astana"),
  YEKT: at(300, "", "Yekaterinburg|Chelyabinsk"),
  OMST: at(360, "", "Omsk"),
  NOVT: at(420, "", "Novosibirsk"),
  KRAT: at(420, "", "Krasnoyarsk"),
  IRKT: at(480, "", "Irkutsk"),
  YAKT: at(540, "", "Yakutsk"),
  VLAT: at(600, "", "Vladivostok"),
  MAGT: at(660, "", "Magadan"),
};

/** Abbreviations that different regions share, by the label of each meaning. */
export const SHARED: Record<string, Record<string, Meaning>> = {
  CST: {
    "US Central Standard": at(
      -360,
      "central standard time",
      "Chicago|Dallas|Houston",
    ),
    "China Standard": at(
      480,
      "china standard time",
      "Beijing|Shanghai|Shenzhen",
    ),
  },
  IST: {
    "India Standard": at(
      330,
      "india standard time|indian standard time",
      "Mumbai|Delhi|Bengaluru",
    ),
    "Irish Standard": at(60, "irish standard time", "Dublin|Cork"),
  },
  BST: {
    "British Summer": at(60, "british summer time", "London|Edinburgh|Cardiff"),
    "Bangladesh Standard": at(
      360,
      "bangladesh standard time",
      "Dhaka|Chittagong",
    ),
  },
  AST: {
    "Atlantic Standard": at(
      -240,
      "atlantic standard time",
      "Halifax|San Juan|Santo Domingo",
    ),
    "Arabia Standard": at(
      180,
      "arabia standard time|arabian standard time",
      "Riyadh|Kuwait City|Doha",
    ),
  },
};

/** Full names of fixed zones that have no abbreviation of their own here. */
export const NAMED_OFFSETS: Record<string, string> = {
  "atlantic daylight time": "UTC-03:00",
  "gulf standard time": "UTC+04:00",
};

/** Generic names of clocks that change with the season. */
export const REGIONAL: Record<string, string> = {
  PT: "America/Los_Angeles",
  ET: "America/New_York",
  CT: "America/Chicago",
  MT: "America/Denver",
  AT: "America/Halifax",
  AET: "Australia/Sydney",
  NZT: "Pacific/Auckland",
};
/** The US regions as words, "3pm Pacific", by the generic name of each. */
export const US_REGIONS: Record<string, string> = {
  pacific: "PT",
  eastern: "ET",
  central: "CT",
  mountain: "MT",
};

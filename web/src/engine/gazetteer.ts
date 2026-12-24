/**
 * The one list of places. What the converter recognises, the timezone picker
 * offers and the results show all come from here, so a place that is shown is
 * always a place that can be written.
 *
 * Each row is a timezone, the name it is shown with, then other places on its
 * clock and other spellings. Every city that names a zone in the browser's own
 * list is recognised without being repeated here.
 *
 * Leave out a name that well-known places in different timezones share, such as
 * Birmingham, Cambridge, Richmond or San Jose. People can still write the state
 * or country after it.
 */
export const PLACES: [zone: string, shown: string, ...others: string[]][] = [
  // North America
  [
    "America/New_York",
    "New York",
    ..."New York City|NYC|Manhattan|Brooklyn|DC|Washington DC|Boston|Miami|Atlanta|Philadelphia".split(
      "|",
    ),
    ..."Pittsburgh|Baltimore|Buffalo|Cleveland|Cincinnati|Raleigh|Charlotte|Orlando|Tampa|Jacksonville|Fort Lauderdale|Savannah".split(
      "|",
    ),
  ],
  ["America/Toronto", "Toronto", "Ottawa", "Montreal", "Quebec City"],
  [
    "America/Chicago",
    "Chicago",
    ..."Dallas|Houston|Austin|San Antonio|Fort Worth|Minneapolis|St. Louis|Saint Louis|Kansas City|Milwaukee".split(
      "|",
    ),
    ..."New Orleans|Nashville|Memphis|Oklahoma City|Tulsa|Omaha|Des Moines|Madison".split(
      "|",
    ),
  ],
  [
    "America/Denver",
    "Denver",
    "Salt Lake City",
    "Albuquerque",
    "Colorado Springs",
    "El Paso",
  ],
  ["America/Phoenix", "Phoenix", "Tucson"],
  [
    "America/Los_Angeles",
    "Los Angeles",
    ..."LA|Seattle|San Francisco|SF|San Diego|Portland|Las Vegas|Sacramento|Oakland|Palo Alto|Silicon Valley|Tacoma|Spokane".split(
      "|",
    ),
  ],
  ["America/Anchorage", "Anchorage", "Fairbanks"],
  ["Pacific/Honolulu", "Honolulu", "Hawaii", "Hilo"],
  ["America/Vancouver", "Vancouver"],
  ["America/Edmonton", "Edmonton", "Calgary"],
  ["America/St_Johns", "St. John’s"],
  // Latin America and the Caribbean
  ["America/Mexico_City", "Mexico City", "Guadalajara"],
  ["America/Cancun", "Cancún"],
  ["America/Jamaica", "Jamaica", "Kingston"],
  ["America/Panama", "Panama", "Panama City"],
  ["America/Guatemala", "Guatemala", "Guatemala City"],
  ["America/Puerto_Rico", "Puerto Rico", "San Juan"],
  ["America/Santo_Domingo", "Santo Domingo"],
  ["America/Bogota", "Bogotá", "Medellín", "Cali"],
  ["America/Lima", "Lima"],
  ["America/Guayaquil", "Guayaquil", "Quito"],
  ["America/Caracas", "Caracas"],
  ["America/Asuncion", "Asunción"],
  [
    "America/Sao_Paulo",
    "São Paulo",
    ..."Rio de Janeiro|Rio|Brasília|Belo Horizonte|Curitiba|Porto Alegre".split(
      "|",
    ),
  ],
  ["America/Argentina/Buenos_Aires", "Buenos Aires"],
  // Europe
  [
    "Europe/London",
    "London",
    ..."Edinburgh|Glasgow|Cardiff|Belfast|Manchester|Liverpool|Leeds|Bristol|Sheffield|Nottingham|Oxford|Brighton|Aberdeen".split(
      "|",
    ),
  ],
  ["Europe/Dublin", "Dublin", "Cork", "Galway"],
  ["Europe/Lisbon", "Lisbon", "Porto"],
  [
    "Europe/Madrid",
    "Madrid",
    ..."Barcelona|Seville|Málaga|Bilbao|Zaragoza".split("|"),
  ],
  [
    "Europe/Paris",
    "Paris",
    ..."Lyon|Marseille|Toulouse|Bordeaux|Lille|Nantes|Strasbourg|Nice|Cannes".split(
      "|",
    ),
  ],
  ["Europe/Brussels", "Brussels", "Antwerp", "Ghent", "Bruges"],
  [
    "Europe/Amsterdam",
    "Amsterdam",
    ..."Rotterdam|The Hague|Utrecht|Eindhoven".split("|"),
  ],
  [
    "Europe/Berlin",
    "Berlin",
    ..."Munich|München|Frankfurt|Hamburg|Cologne|Köln|Stuttgart|Düsseldorf|Leipzig|Dresden|Hanover|Nuremberg".split(
      "|",
    ),
  ],
  [
    "Europe/Zurich",
    "Zürich",
    ..."Geneva|Bern|Basel|Lausanne|Lucerne|Davos".split("|"),
  ],
  ["Europe/Vienna", "Vienna", "Salzburg", "Innsbruck", "Graz"],
  [
    "Europe/Rome",
    "Rome",
    ..."Milan|Milano|Naples|Turin|Florence|Venice|Bologna|Palermo".split("|"),
  ],
  ["Europe/Copenhagen", "Copenhagen", "Aarhus"],
  ["Europe/Stockholm", "Stockholm", "Gothenburg", "Malmö"],
  ["Europe/Oslo", "Oslo", "Bergen", "Trondheim"],
  ["Europe/Helsinki", "Helsinki", "Tampere"],
  [
    "Europe/Warsaw",
    "Warsaw",
    ..."Kraków|Cracow|Gdańsk|Wrocław|Poznań".split("|"),
  ],
  ["Europe/Prague", "Prague", "Brno"],
  ["Europe/Athens", "Athens", "Thessaloniki"],
  ["Europe/Bucharest", "Bucharest", "Cluj"],
  ["Europe/Kyiv", "Kyiv", "Kiev", "Lviv", "Odesa", "Odessa", "Kharkiv"],
  ["Europe/Istanbul", "Istanbul", "Ankara", "Izmir", "Antalya"],
  ["Europe/Moscow", "Moscow", "St. Petersburg", "Saint Petersburg"],
  ["Europe/Kaliningrad", "Kaliningrad"],
  // Africa
  ["Africa/Accra", "Accra"],
  ["Africa/Dakar", "Dakar"],
  ["Atlantic/Reykjavik", "Reykjavik"],
  ["Africa/Algiers", "Algiers"],
  ["Africa/Tunis", "Tunis"],
  ["Africa/Tripoli", "Tripoli"],
  ["Africa/Cairo", "Cairo", "Giza"],
  ["Africa/Casablanca", "Casablanca", "Marrakech", "Marrakesh", "Rabat"],
  ["Africa/Lagos", "Lagos", "Abuja"],
  ["Africa/Kinshasa", "Kinshasa"],
  ["Africa/Luanda", "Luanda"],
  ["Africa/Harare", "Harare"],
  ["Africa/Lusaka", "Lusaka"],
  ["Africa/Maputo", "Maputo"],
  ["Africa/Nairobi", "Nairobi", "Mombasa"],
  ["Africa/Addis_Ababa", "Addis Ababa"],
  ["Africa/Kampala", "Kampala"],
  [
    "Africa/Johannesburg",
    "Johannesburg",
    ..."Joburg|Cape Town|Durban|Pretoria".split("|"),
  ],
  // Middle East and Asia
  ["Asia/Dubai", "Dubai", "Abu Dhabi", "Sharjah"],
  ["Asia/Riyadh", "Riyadh", "Jeddah", "Mecca", "Medina"],
  ["Asia/Kuwait", "Kuwait", "Kuwait City"],
  ["Asia/Qatar", "Qatar", "Doha"],
  ["Asia/Bahrain", "Bahrain", "Manama"],
  ["Asia/Jerusalem", "Jerusalem", "Tel Aviv", "Haifa"],
  ["Asia/Karachi", "Karachi", "Lahore", "Islamabad", "Rawalpindi"],
  [
    "Asia/Kolkata",
    "Kolkata",
    ..."Calcutta|Mumbai|Bombay|Delhi|New Delhi|Bengaluru|Bangalore|Chennai|Madras|Pune|Ahmedabad|Jaipur|Gurgaon|Gurugram|Noida|Kochi|Goa".split(
      "|",
    ),
  ],
  ["Asia/Kathmandu", "Kathmandu", "Katmandu"],
  ["Asia/Dhaka", "Dhaka", "Chittagong", "Chattogram"],
  ["Asia/Yangon", "Yangon", "Rangoon"],
  ["Asia/Bangkok", "Bangkok", "Phuket", "Chiang Mai", "Pattaya"],
  [
    "Asia/Ho_Chi_Minh",
    "Ho Chi Minh City",
    ..."Ho Chi Minh|HCMC|Saigon|Hanoi|Ha Noi|Da Nang|Danang|Hai Phong|Nha Trang|Can Tho".split(
      "|",
    ),
  ],
  ["Asia/Phnom_Penh", "Phnom Penh", "Siem Reap"],
  ["Asia/Kuala_Lumpur", "Kuala Lumpur", "Penang", "Johor Bahru"],
  ["Asia/Singapore", "Singapore"],
  ["Asia/Jakarta", "Jakarta", "Bandung", "Surabaya", "Yogyakarta"],
  ["Asia/Makassar", "Makassar", "Bali", "Denpasar"],
  ["Asia/Manila", "Manila", "Cebu", "Cebu City", "Quezon City", "Davao"],
  ["Asia/Hong_Kong", "Hong Kong"],
  [
    "Asia/Shanghai",
    "Shanghai",
    ..."Beijing|Peking|Shenzhen|Guangzhou|Chengdu|Hangzhou|Wuhan|Nanjing|Xi’an|Tianjin|Chongqing".split(
      "|",
    ),
  ],
  ["Asia/Taipei", "Taipei", "Kaohsiung", "Taichung"],
  ["Asia/Seoul", "Seoul", "Busan", "Incheon"],
  [
    "Asia/Tokyo",
    "Tokyo",
    ..."Osaka|Kyoto|Yokohama|Nagoya|Sapporo|Fukuoka|Kobe|Hiroshima".split("|"),
  ],
  ["Asia/Almaty", "Almaty", "Astana"],
  ["Asia/Yekaterinburg", "Yekaterinburg", "Chelyabinsk"],
  ["Asia/Omsk", "Omsk"],
  ["Asia/Novosibirsk", "Novosibirsk"],
  ["Asia/Krasnoyarsk", "Krasnoyarsk"],
  ["Asia/Irkutsk", "Irkutsk"],
  ["Asia/Yakutsk", "Yakutsk"],
  ["Asia/Vladivostok", "Vladivostok"],
  ["Asia/Magadan", "Magadan"],
  // Oceania
  ["Australia/Sydney", "Sydney", "Canberra"],
  ["Australia/Melbourne", "Melbourne"],
  ["Australia/Brisbane", "Brisbane", "Cairns", "Gold Coast"],
  ["Australia/Adelaide", "Adelaide"],
  ["Australia/Darwin", "Darwin"],
  ["Australia/Perth", "Perth"],
  ["Australia/Hobart", "Hobart"],
  ["Pacific/Auckland", "Auckland", "Wellington", "Christchurch"],
];

/**
 * Places that are also ordinary words or people's names. "6pm in Nice" is a
 * place, but "6pm Nice to meet you" and "Charlotte: 3pm" are not.
 */
export const EVERYDAY_NAMES =
  /^(?:buffalo|cali|casey|center|charlotte|christmas|cork|davis|easter|florence|knox|madison|midway|nice|orlando|reunion|savannah|troll|wake)$/i;

/** Browsers may list a zone under its former name; it is shown once. */
export const FORMER_ZONES: Record<string, string> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Godthab": "America/Nuuk",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
};

/** Countries by timezone, the best known first where there are several. */
export const COUNTRY_ZONES: Record<string, string[]> = {
  uk: ["Europe/London"],
  "united kingdom": ["Europe/London"],
  britain: ["Europe/London"],
  england: ["Europe/London"],
  scotland: ["Europe/London"],
  wales: ["Europe/London"],
  "northern ireland": ["Europe/London"],
  ireland: ["Europe/Dublin"],
  france: ["Europe/Paris"],
  germany: ["Europe/Berlin"],
  italy: ["Europe/Rome"],
  netherlands: ["Europe/Amsterdam"],
  belgium: ["Europe/Brussels"],
  switzerland: ["Europe/Zurich"],
  austria: ["Europe/Vienna"],
  poland: ["Europe/Warsaw"],
  "czech republic": ["Europe/Prague"],
  czechia: ["Europe/Prague"],
  hungary: ["Europe/Budapest"],
  romania: ["Europe/Bucharest"],
  bulgaria: ["Europe/Sofia"],
  croatia: ["Europe/Zagreb"],
  serbia: ["Europe/Belgrade"],
  sweden: ["Europe/Stockholm"],
  norway: ["Europe/Oslo"],
  denmark: ["Europe/Copenhagen"],
  finland: ["Europe/Helsinki"],
  estonia: ["Europe/Tallinn"],
  latvia: ["Europe/Riga"],
  lithuania: ["Europe/Vilnius"],
  ukraine: ["Europe/Kyiv"],
  greece: ["Europe/Athens"],
  turkey: ["Europe/Istanbul"],
  spain: ["Europe/Madrid", "Atlantic/Canary"],
  portugal: ["Europe/Lisbon", "Atlantic/Azores"],
  israel: ["Asia/Jerusalem"],
  egypt: ["Africa/Cairo"],
  morocco: ["Africa/Casablanca"],
  ghana: ["Africa/Accra"],
  nigeria: ["Africa/Lagos"],
  kenya: ["Africa/Nairobi"],
  ethiopia: ["Africa/Addis_Ababa"],
  "south africa": ["Africa/Johannesburg"],
  uae: ["Asia/Dubai"],
  "united arab emirates": ["Asia/Dubai"],
  "saudi arabia": ["Asia/Riyadh"],
  india: ["Asia/Kolkata"],
  pakistan: ["Asia/Karachi"],
  bangladesh: ["Asia/Dhaka"],
  nepal: ["Asia/Kathmandu"],
  "sri lanka": ["Asia/Colombo"],
  myanmar: ["Asia/Yangon"],
  thailand: ["Asia/Bangkok"],
  vietnam: ["Asia/Ho_Chi_Minh"],
  "viet nam": ["Asia/Ho_Chi_Minh"],
  cambodia: ["Asia/Phnom_Penh"],
  laos: ["Asia/Vientiane"],
  malaysia: ["Asia/Kuala_Lumpur"],
  philippines: ["Asia/Manila"],
  indonesia: ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"],
  china: ["Asia/Shanghai"],
  taiwan: ["Asia/Taipei"],
  japan: ["Asia/Tokyo"],
  korea: ["Asia/Seoul"],
  "south korea": ["Asia/Seoul"],
  australia: [
    "Australia/Sydney",
    "Australia/Brisbane",
    "Australia/Adelaide",
    "Australia/Darwin",
    "Australia/Perth",
  ],
  "new zealand": ["Pacific/Auckland", "Pacific/Chatham"],
  canada: [
    "America/Toronto",
    "America/Vancouver",
    "America/Edmonton",
    "America/Winnipeg",
    "America/Regina",
    "America/Halifax",
    "America/St_Johns",
  ],
  usa: [
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Phoenix",
    "America/Los_Angeles",
    "America/Anchorage",
    "Pacific/Honolulu",
  ],
  mexico: ["America/Mexico_City", "America/Cancun", "America/Tijuana"],
  brazil: ["America/Sao_Paulo", "America/Manaus", "America/Rio_Branco"],
  argentina: ["America/Argentina/Buenos_Aires"],
  colombia: ["America/Bogota"],
};
for (const name of ["us", "u.s.", "u.s.a.", "united states"])
  COUNTRY_ZONES[name] = COUNTRY_ZONES.usa;

/** Countries that keep one clock, so naming the country names the zone. */
export const COUNTRIES: Record<string, string> = Object.fromEntries(
  Object.entries(COUNTRY_ZONES)
    .filter(([, zones]) => zones.length === 1)
    .map(([name, [zone]]) => [name, zone]),
);

const EASTERN = "America/New_York";
const CENTRAL = "America/Chicago";
const MOUNTAIN = "America/Denver";
const PACIFIC = "America/Los_Angeles";
/** States and provinces, read only after a city: "Denver, CO". */
export const STATES: [name: string, code: string, ...zones: string[]][] = [
  ["Alabama", "AL", CENTRAL],
  ["Alaska", "AK", "America/Anchorage"],
  ["Arizona", "AZ", "America/Phoenix"],
  ["Arkansas", "AR", CENTRAL],
  ["California", "CA", PACIFIC],
  ["Colorado", "CO", MOUNTAIN],
  ["Connecticut", "CT", EASTERN],
  ["Delaware", "DE", EASTERN],
  ["Florida", "FL", EASTERN, CENTRAL],
  ["Georgia", "GA", EASTERN],
  ["Hawaii", "HI", "Pacific/Honolulu"],
  ["Idaho", "ID", MOUNTAIN, PACIFIC],
  ["Illinois", "IL", CENTRAL],
  ["Indiana", "IN", EASTERN, CENTRAL],
  ["Iowa", "IA", CENTRAL],
  ["Kansas", "KS", CENTRAL, MOUNTAIN],
  ["Kentucky", "KY", EASTERN, CENTRAL],
  ["Louisiana", "LA", CENTRAL],
  ["Maine", "ME", EASTERN],
  ["Maryland", "MD", EASTERN],
  ["Massachusetts", "MA", EASTERN],
  ["Michigan", "MI", EASTERN, CENTRAL],
  ["Minnesota", "MN", CENTRAL],
  ["Mississippi", "MS", CENTRAL],
  ["Missouri", "MO", CENTRAL],
  ["Montana", "MT", MOUNTAIN],
  ["Nebraska", "NE", CENTRAL, MOUNTAIN],
  ["Nevada", "NV", PACIFIC, MOUNTAIN],
  ["New Hampshire", "NH", EASTERN],
  ["New Jersey", "NJ", EASTERN],
  ["New Mexico", "NM", MOUNTAIN],
  ["New York", "NY", EASTERN],
  ["North Carolina", "NC", EASTERN],
  ["North Dakota", "ND", CENTRAL, MOUNTAIN],
  ["Ohio", "OH", EASTERN],
  ["Oklahoma", "OK", CENTRAL],
  ["Oregon", "OR", PACIFIC, MOUNTAIN],
  ["Pennsylvania", "PA", EASTERN],
  ["Rhode Island", "RI", EASTERN],
  ["South Carolina", "SC", EASTERN],
  ["South Dakota", "SD", CENTRAL, MOUNTAIN],
  ["Tennessee", "TN", CENTRAL, EASTERN],
  ["Texas", "TX", CENTRAL, MOUNTAIN],
  ["Utah", "UT", MOUNTAIN],
  ["Vermont", "VT", EASTERN],
  ["Virginia", "VA", EASTERN],
  ["Washington", "WA", PACIFIC],
  ["West Virginia", "WV", EASTERN],
  ["Wisconsin", "WI", CENTRAL],
  ["Wyoming", "WY", MOUNTAIN],
  ["District of Columbia", "DC", EASTERN],
  ["Alberta", "AB", "America/Edmonton"],
  ["British Columbia", "BC", "America/Vancouver", "America/Edmonton"],
  ["Manitoba", "MB", "America/Winnipeg"],
  ["Nova Scotia", "NS", "America/Halifax"],
  ["Ontario", "ON", "America/Toronto", "America/Winnipeg"],
  ["Quebec", "QC", "America/Toronto"],
  ["Saskatchewan", "SK", "America/Regina"],
];

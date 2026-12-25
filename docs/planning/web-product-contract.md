# ChronoShift web product contract

Implementation contract for TIE-292. The app is a private, English-first timezone converter on a phone or computer. The main task is paste/type → Convert → inspect → Copy. No account, server conversion, cloud inference or conversion history.

## Input and interpretation

- Support natural-language dates/times, ISO timestamps, explicit offsets/IANA zones, supported timezone abbreviations and city aliases, relative dates, ranges and Unix seconds.
- Limit input to 10,000 characters. A limit/error does not erase the input. Treat everything as text; never render or fetch a shared URL.
- Inject a reference instant and a source/default timezone into the engine. Default source timezone is the device timezone, independently of the selected target timezone.
- Missing source zone uses the source/default timezone, labeled on the result. Missing dates use the reference date in the source zone and are labeled. Explicit input wins over correction defaults.
- Relative dates are resolved from the reference date; the user can choose a reference date for an old message. Numeric dates default to the order used in the region of the browser's language; the preference is explicit and visible in More options, and a converted message states the order used and offers the other. Never infer the numeric date convention from an ambiguous timezone abbreviation.
- Share a date with subsequent times in the same sentence/list context. A new explicit date replaces that context. Do not propagate a date globally into unrelated paragraphs.
- Times listed side by side share the one stated date: `10am PT / 1pm ET on 19 May`. In `9am UTC, 10am UTC tomorrow` only the second moves to tomorrow, because the times are different moments. When a listed time is exactly a day away from its neighbour, as in `9pm EST / 6pm PST / 2am GMT`, it moves to the date that makes them one moment, and the result says so. A range end, or the first of `8pm and 10pm EST`, takes the zone written beside its partner, unless it says `my time` or `local`.
- Shorthand needs a zone beside it before digits count as a clock: `2000-2300 EST`, `8:30p EST`, `15h30 CET`, `1500Z`. An open end (`8pm-late EST`) keeps the start only. In `9pm EST/6 PST` the bare hour is read only when it names the same moment. An arrow or em dash is a range only when the second time is later and names no other zone, because `3pm EST → 12pm PST` converts.
- A city after a time is its zone with or without `in`, in either letter case after `in`, and keeps the date that follows it (`6am in Ho Chi Minh City on 2 Jan 2027`). A state or country after the city settles which one it is (`Cambridge, MA`). A bare name that well-known places in different timezones share (`Birmingham`) is not guessed, and a place that is also an everyday word or a person's name (`Nice`, `Charlotte`) needs `in`.
- A city before a time that stands alone is its zone (`London: 4pm`), but `Austin: 4pm works for me` may name a person and `London: 4pm - 5pm EST` writes its zone. A label is dropped when the time writes its own zone (`EMEA: 15:00 CEST`); an unknown label without one still needs correcting.
- A timezone stated once covers the times that write none, and each result says so. `All times ET` reaches the whole message, as a heading or a footnote. A zone in a date heading (`14 June 2026 (ET)`), after a column name (`Time (PDT):`) or on a line of its own reaches the end of its paragraph. A zone written on the time, or `my time`, still wins.
- Two seasonal names for one region (`PST/PDT`, `EST or EDT`, `CET/CEST`) mean that region's time on the date. `10pm ET/PT` is ten in each and shows both. `8/7c` and `9/8 Central` are the Eastern and Central clocks of one moment, in the evening unless it says am. Beside any other clock, `9/8 Central` is a date.
- `EST` in summer, or `EDT` in winter, keeps its literal offset and the result notes what the region uses on that date. An `Anywhere on Earth` date without a clock ends at 23:59 UTC-12:00, labelled as assumed.
- `server time` or `local time` without a timezone is never read in the device timezone: the app asks for the timezone, and the time's date still heads the times after it. `Server time is UTC` answers it for server times only. `your local time` is the reader's.
- A weekday on a line of its own is a heading for the times below it. `next day` and an itinerary's `+1` move a time one day on from the date it shares.
- A date with no year is the coming one, unless it was within the last 31 days or the message writes a past year. Dates of one year move together, so `Feb 14, Mar 14, Apr 18` stay in one year. When a weekday rules the nearest year out and fits the following one, it takes the following one; a weekday that fits a past date keeps it. `April 9 (Fri)` stays on 9 April.
- A weekday on its own is the coming one, or today; only `last Sunday`, `(yesterday)` or a date beside it looks back. `Friday, Saturday` and `Sunday 8pm ET / Monday 9am JST` keep their order. A weekday below a dated heading stays with that heading.
- `2 hours after 3pm EST` counts from the written clock in its own timezone, or in the source timezone when none is written.
- Repeating days (`Mon-Fri 9am-5pm`, `every Tuesday`, `daily`) show the next occurrence that has not passed, from the date of a heading if there is one, or from the first date written after it (`Daily at 9am ET, April 13-17`), and the result says what repeats. `every other Tuesday` and `2nd Thursday monthly` are not understood as repeating.
- The dash that starts a list item is never read as the dash of a range.
- Bare hours beside a zone (`8-11 EST`, `at 8 EST`) show both am and pm, unless the words that belong to the time say morning, afternoon, evening or tonight, or the other end settles it (`9 ET until 5pm`). An end with its own date keeps it. `18-20 CET`, `08 CET` and `8:30 EST` are 24-hour clocks. Scores and counts (`won 2-1 ET`, `5 CT scans`) are not times.
- In `9:00 - 5:00 pm` the start takes the half of the day that keeps the range under twelve hours. A time listed after a late one under the same date (`11pm, 1am`) keeps the written date, and the result notes that it may mean the next day.
- Keep range endpoints associated, in textual order, including overnight date changes. Date-only results remain plain dates and never invent noon as a timestamp.
- Keep unique instants/source-zone interpretations; merge true duplicate mentions and retain occurrence context. Formatting is not a deduplication key.

## Timezones and ambiguity

- EST/PST and other explicit standard/daylight abbreviations are fixed offsets even in another season. PT/ET/CT/MT are regional IANA zones and use the event date's DST rules.
- Supported ambiguous abbreviations follow the audited existing data: CST (-06:00, +08:00), IST (+05:30, +01:00), BST (+01:00, +06:00), AST (-04:00, +03:00). Show labeled alternatives together. Cities do not silently erase them. A bracket straight after the abbreviation does decide it when it allows only one reading, as in `3pm CST (UTC+8)` or `3pm IST (India)`.
- Spelled-out names follow their abbreviations: Eastern Standard Time and Central European Time are fixed offsets in every season, while Eastern Time is regional. In an Outlook label such as `(UTC-05:00) Eastern Time (US & Canada)` the region decides, because Windows prints the winter offset all year.
- An arbitrary UTC offset must be displayed as an offset, without inventing a city. IANA/city context retains its actual location label.
- A repeated local time at the autumn DST transition produces both instants. A nonexistent spring-forward local time requires correction and is not silently shifted.
- Unknown cities/zone-like tokens produce a correction warning; no online geocoder or longitude-based approximation. Fuzzy city matches must have one unique candidate and be disclosed; ties remain unresolved.
- Detect the device timezone and provide a searchable target override. If detection fails, use a visible UTC fallback. Preferences store an override or Auto; the Auto setting follows a device timezone change.

## Example acceptance values

These expectations are independent of parser output. Reference instant for unspecified dates: 2026-04-06T12:00:00Z; source default UTC; target Australia/Sydney.

| Input | Expected instant / behavior |
| --- | --- |
| April 9, 2026 at 3pm EST | 2026-04-09T20:00:00Z (fixed -05:00); Sydney 10 April 06:00 |
| July 15, 2026 at 3pm PT | 2026-07-15T22:00:00Z (Los Angeles summer -07:00) |
| January 15, 2026 at 3pm PT | 2026-01-15T23:00:00Z (Los Angeles winter -08:00) |
| April 9, 2026 at 3pm CST | 2026-04-09T21:00:00Z and 2026-04-09T07:00:00Z |
| 2026-04-09 15:00 UTC+05:45 | 2026-04-09T09:15:00Z |
| 2026-04-09 15:00 UTC-03:30 | 2026-04-09T18:30:00Z; label UTC-03:30 |
| Tomorrow at 9am UTC | 2026-04-07T09:00:00Z |
| March 8, 2026 2:30am America/New_York | Nonexistent time; correction warning, no manufactured instant |
| November 1, 2026 1:30am America/New_York | 2026-11-01T05:30:00Z and 2026-11-01T06:30:00Z |
| April 9, 2026 | Date-only output, no time/instant |

## Interface

One page, stable editable input, labeled Convert, examples, target timezone and readable results. Large target time, full date, offset/zone and source text appear together. Copy includes date/zone and the chosen interpretation. Errors explain the next step. More options contains source defaults, reference date, numeric date convention and display preferences. Honor system theme/reduced motion; no model management in the main flow.

Phone sketch:

```text
ChronoShift                      Offline ready
Time zone converter
[ multiline message                         ]
[Paste] [Clear]                    [Convert]
Convert to: [Your timezone / searchable zone]
More options ▸
---------------------------------------------
"3pm CST"                         2 possible zones
US Central Standard                [Copy]
7:00 AM · Fri 10 Apr · UTC+10 Sydney
China Standard                     [Copy]
5:00 PM · Thu 9 Apr · UTC+10 Sydney
```

Appearance offers Liquid Lens (separate input/result glass panels) and Glass Command (one stacked command window), with Dark, Light and System themes. The design/theme preferences persist; switching preserves the draft and conversion results. Keep the first screen focused on conversion: no large motto, marketing hero or confusing “their time” wording. Liquid Lens places input/results side by side when space allows; Glass Command keeps them in one centered stacked window. Phone layouts stack controls. No horizontal scroll at 320 CSS pixels or 200% zoom. Keyboard Enter remains a textarea newline; Ctrl/Cmd+Enter converts. Result/error announcements and labels support a screen reader. Copy/paste are user actions with manual fallbacks.

Adapt dynamically when a window resizes or a device folds/rotates, preserving draft input, results and preferences. Cover screens down to 280 CSS pixels, tablets, unfolded screens and short landscape windows must reflow without horizontal page scrolling. Respect display safe areas and offer controls at least 44 pixels high on touch screens. When supported, CSS viewport segments place input/results on separate sides of a vertical hinge; tabletop posture keeps the scrollable task within the upper segment. Other browsers use the fluid single/two-column layout. Actual folding and virtual-keyboard behavior require physical-device acceptance.

## Offline and privacy

Host on GitHub Pages at https://tien-lam.github.io/ChronoShift/. All asset URLs, manifest and service-worker scope use `/ChronoShift/`. Publish a preview from the migration branch while release gates remain open; reviewed main updates become the continuing publishing source. The user has retired native app support now; remaining web acceptance does not require native sources or tooling.

- Offline conversion becomes available after the first online visit completes all required cache assets. Only show Offline ready after successful preparation and control. Installation is optional.
- No text in URLs, conversion requests, analytics, server logs or permanent storage. Only preferences persist by default. Explicit update reload and shared-text entry may use a short-lived local handoff, consumed/deleted immediately with a five-minute maximum age.
- Cache parser, polyfill, worker, CSS, icons and any data on the same origin. No runtime CDN fonts/scripts. No automatic clipboard reads.
- Service-worker updates wait for user action and preserve active input only for that action. Partial updates retain the last usable version. Cleared/denied browser storage may require reconnecting and must not crash the app.
- Installed share reception is a browser capability enhancement via POST intercepted locally. Ordinary paste works on every supported browser. Extensions and native wrappers are outside this web product's scope.

## Supported matrix and release gates

Test current supported Chrome/Edge, Firefox and Safari on desktop; Android Chrome and iOS Safari on real devices before release acceptance. Automated Chromium, Firefox and WebKit checks supplement real-device evidence and do not replace it. Installation/share reception are separately feature-detected. Use a bundled Temporal compatibility path, browser Intl timezone data, and exact DST fixtures; no promise to freeze OS timezone rules forever.

The first release requires exact engine fixtures, fresh-input conversion after offline reopen, clipboard/storage/update fallbacks, keyboard/screen-reader checks, phone performance measurements, HTTPS release/rollback and local-only data audit. AI is an optional experiment and may only enhance deterministic results if benchmarks justify it. The repository is web-only at the user's request; native source and build/release/model maintenance are removed independently of remaining web acceptance.

## Known behavior changes

Do not copy Android defects: global first-date propagation, fuzzy span merges that disregard dates, fixed-offset-to-arbitrary-city labeling, date-only noon display, or assumed accuracy from synthetic model responses. Inventory all existing corpus patterns; use reviewed exact fixtures for launch fidelity and retain unsupported/AI-only cases as an explicit gap list.

# Changelog

All notable changes to Time to Local (formerly ChronoShift) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/), and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Private, adaptive offline web app with local Chrono/Temporal conversion, timezone corrections, ambiguity, copying and install support.
- GitHub Pages hosting, verified updates/rollback, exact web fixtures and browser/offline checks.
- Desktop, phone, tablet and foldable layouts with safe-area and hinge-aware enhancements.

- A sent or pasted message is shown again with its times converted in place, and Copy message takes that text. A time that could mean two things stays as it was sent.
- An abbreviation with two meanings, such as CST, can be settled once for the whole message, and changed again.
- Detected dates, times and timezones can be corrected in the result before they are converted.
- A Pick a time tab converts one date and time between two timezones, without a message.
- Results name up to three places that use the source timezone's abbreviation, and show its UTC offset.
- Time format (Auto, 12-hour or 24-hour) is a switch beside the results, and date order (month/day or day/month) is a switch under the message, each showing every choice. The Display preferences section is gone.

- Times written with a city are read for many more places, including Ho Chi Minh City, New York City, Doha and St. Louis, and for a city with its state or country, such as `6am in Denver, CO on 2 Jan`. Every place that the app shows or offers can also be written.

### Changed

- Each converted time starts with the time and place that were read, such as "4:00 pm Tokyo", in large text, and says when the message gave no timezone. On a phone the answer moved up, above the keyboard.
- Places and US timezone letters typed in lower case are read: "tokyo 4pm", "4pm japan", "4pm tokyo tomorrow" and "4pm et".

- A new look, Skyline, replaces Original: each converted time stands in the sky of its hour, across the page. Light is the default for new visitors, saved choices are kept, and Aqua remains. The Message and Pick a time tabs moved into the header.
- In Pick a time, the date, time and timezones come first, above both skies.
- Dates and times are set by typing or with a calendar. A mouse also gets arrows on each part, and a phone keeps its scrolling wheels.
- Places, countries, timezone abbreviations and date words each have one list, shared by reading, the timezone picker and the results.
- The converted time comes first in each result, and on phones it no longer needs scrolling. How it was read, its original text and single-end copies of a range are folded into one line below it.
- Date order, Time format and the defaults for a missing timezone or date form one settings block: beside the results on wide screens, below them on phones. Convert to stands with the results it changes.
- Pressing a timezone field selects what it holds and opens the list, so typing replaces it. The list opens with UTC and well-known timezones, and a search puts exact names first.
- Date order follows the region of the browser's language until one is chosen. A converted message says which order was read, with a button for the other, and which day was assumed when none was written.
- The example messages use a date about a month ahead.
- Only Copy is solidly coloured; chosen settings are outlined. The guide, diagnostics and reset are under Help and support.
- Send sits below the message, where Paste used to be, and takes you to the result; Ctrl/Cmd+Enter does the same. Paste and Clear moved up beside the Message heading.

### Fixed

- Timezone fields find abbreviations and everyday names, such as PST, Pacific Time and California.
- The logo no longer erases the message.
- Changing a setting in one tab no longer undoes one changed in another.
- Pick a time reads a typed afternoon time such as 1530 as a 24-hour time, and moves a day past the end of its month to the last day.
- A date after a city is no longer dropped when the city is in lower case, follows "at", or stands before a numeric date or "next Friday".

### Removed

- Native Android application, Gradle tooling, APK release/test workflows and native model maintenance.
- Native dependency maintenance and source-dependent corpus generation. The conversion input corpus is maintained as standalone web data.

## [0.1.0] - 2026-04-11

Initial release.

### Added

- Text selection integration via `ACTION_PROCESS_TEXT` — select any text, tap ChronoShift
- Streaming two-stage NLP pipeline with immediate Stage 1 results
  - **ML Kit** entity extraction for datetime span detection
  - **Chrono.js** (via Zipline/QuickJS) for instant datetime parsing
  - **Regex** extractor for unix timestamps and "time in City" patterns
  - **Gemma** (LiteRT) as on-device LLM
- Ambiguity expansion — ambiguous abbreviations (CST, ET, PT, etc.) show all interpretations
- Timezone display as `UTC+N CityName` with curated city labels
- Result merging with instant-based dedup (same instant + same timezone merges, different interpretations kept)
- Settings screen with model download from Hugging Face
- Dark-mode-only Material 3 Expressive theme
- Timestamp pattern corpus and unit test suites
- CI: GitHub Actions for unit tests on push/PR and APK release on version tags

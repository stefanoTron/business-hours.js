# Changelog

What changed in `business-hours.js`, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.0.0] - 2026-12-20

Version 3 answers the same questions from the same hours without moment.js.
The section "Migrating from version 2" of the README says what changes for
code that moves over.

### Added

- Hours past midnight: a `to` earlier than its `from` ends the next day.
- `exceptions`, hours for single dates, which come before holidays and
  weekdays.
- `nextClosingHour()`.
- `getOpeningPeriods(date)`, the periods of one calendar day as real time.
- `getHolidays(from)`, the holiday periods not yet over.
- `formatWeeklyHours(options)`, the regular week with weekday names and times
  in a chosen language.
- `BusinessHoursConfigError`, thrown for a configuration with a problem and
  listing every problem in it.
- A misspelt weekday or key is pointed at: `Found "Thuesday": did you mean
"Tuesday"?`.
- `new BusinessHours(config)`, an instance of its own beside the shared one.
- An ES module build. CommonJS is kept.
- TypeScript types.
- Tests of the zone rules against those of moment-timezone, and tests over
  random schedules.
- A package on JSR, `@stefanotron/business-hours`: the TypeScript sources, with
  the types and the documentation made by JSR. It is published at the same time
  and at the same version as the package on npm.
- An example on every method and on every exported type, a line on every
  parameter, and what each method throws, in the documentation an editor shows
  over a name. The same documentation is the API reference on JSR.
- A live copy of the example app at
  [stefanotron.github.io/business-hours.js](https://stefanotron.github.io/business-hours.js/).

### Changed

- **Breaking.** The methods take a `Date`, a number of milliseconds or
  anything with `valueOf()`, where version 2 took a moment object, and they
  answer with `Date` objects rather than moment objects.
- **Breaking.** A `to` earlier than its `from` ends the next day. Version 2
  was never open in such a period.
- **Breaking.** A `to` equal to its `from` is a mistake, as it was never open
  in version 2 either. Write `"open"` for a whole day.
- **Breaking.** A configuration with a problem throws. Version 2 wrote a
  malformed time to the console and carried on.
- **Breaking.** Without `timeZone` the zone of the runtime is used. Version 2
  used `Europe/Amsterdam`. An unknown zone is now refused.
- **Breaking.** The last day of a holiday range is a holiday.
- **Breaking.** `willBeOpenOn` counts the small hours that belong to the
  evening before, and for today only the part of the day still to come.
- **Breaking.** `require("business-hours.js")` returns an object whose
  `default` is the shared instance. Version 2 returned the instance itself.
- Dates may be written `YYYY-MM-DD`. `YYYY/MM/DD` is still accepted.
- A weekday may be written in any capitalisation, or as `"1"` to `"7"`.
- `nextOpeningDate()` answers `null` when nothing is ever open.
- The next opening and closing are found by jumping over closed stretches, so
  a closure of years costs microseconds and not seconds.
- Zone rules come from the runtime, so no zone database is shipped.
- The build is minified, and its source maps carry the TypeScript sources.
- Rewritten in TypeScript. Node 18 or later.
- Continuous integration runs on GitHub Actions, and a tag publishes to JSR
  and to npm.
- Development uses pnpm, TypeScript 7 and oxlint.

### Fixed

- `isOpenNow` answered closed at the exact instant of opening.
- `willBeOpenOn` answered no for a day that was still to open.
- `nextOpeningDate(true)` and `nextOpeningHour()` were wrong in roughly one
  call in 1,500: they read the clock more than once, and it could pass
  midnight in between.
- The last day of a holiday range was not a holiday, and a range of a single
  day never matched.
- Dates in `holidays` written `YYYY-MM-DD` were ignored without a word.
- Holiday ranges were read in the zone of the server, not of the hours.
- A malformed time was accepted: `25:00` to `99:99` drew no message.
- A weekday given as `{}` or `[]` crashed with a `TypeError`.
- An unknown `timeZone` was accepted without a word.
- With every day closed, `nextOpeningDate()` never returned.
- Dates written `YYYY/MM/DD` logged a deprecation warning.

### Security

- The library has no dependencies, so nothing that `npm audit` reported
  against the dependencies of version 2 reaches code that imports it.

### Removed

- The runtime dependencies `moment-timezone`, `lodash`, `@babel/preset-env`
  and `mockdate`. The library has none.
- The callback argument of `isOnHoliday`. It was never documented.
- `dist/` from the repository. It is built from `src/`.

## [2.0.2] - 2019-09-15

### Changed

- Dependencies updated.

## [2.0.1] - 2019-02-17

### Changed

- Dependencies updated, answering a security alert.

### Fixed

- A test.

## [2.0.0] - 2017-11-18

### Added

- Time zones: a `timeZone` key, `holidays`, `isOnHoliday` and
  `isOnHolidayInDays`.
- An example application and a live demo.

### Changed

- **Breaking.** Weekdays are keyed `Monday` to `Sunday`. In version 1 they
  were numbered.
- Dates moved from date-fns to moment-timezone.

## [1.0.3] - 2017-10-17

### Changed

- The build process.

### Fixed

- The configuration given to `init` is handled better.

## [1.0.2] - 2017-10-16

### Changed

- The built files in `dist/`.

## [1.0.1] - 2017-10-14

### Added

- Coverage reported by Codecov.

### Fixed

- The mocked date is reset after the tests.
- Codecov no longer stalls the build.

## [1.0.0] - 2017-10-05

- First release.

[3.0.0]: https://github.com/stefanoTron/business-hours.js/compare/2.0.2...v3.0.0
[2.0.2]: https://github.com/stefanoTron/business-hours.js/compare/2.0.1...2.0.2
[2.0.1]: https://github.com/stefanoTron/business-hours.js/compare/v2.0.0...2.0.1
[2.0.0]: https://github.com/stefanoTron/business-hours.js/compare/v1.0.3...v2.0.0
[1.0.3]: https://github.com/stefanoTron/business-hours.js/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/stefanoTron/business-hours.js/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/stefanoTron/business-hours.js/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/stefanoTron/business-hours.js/tree/v1.0.0

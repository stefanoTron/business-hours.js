# business-hours.js

Is the business open now? When does it next open, or next close? One small
library for the hours of a restaurant, a shop, an office or a support desk:
time zones, hours past midnight, holidays, and single dates with hours of
their own.

Written in TypeScript, with no dependencies. There is a page that runs it,
at [stefanotron.github.io/business-hours.js](https://stefanotron.github.io/business-hours.js/).

[![CI](https://github.com/stefanoTron/business-hours.js/actions/workflows/ci.yml/badge.svg)](https://github.com/stefanoTron/business-hours.js/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/business-hours.js)](https://www.npmjs.com/package/business-hours.js)
[![JSR](https://img.shields.io/jsr/v/@stefanotron/business-hours)](https://jsr.io/@stefanotron/business-hours)
[![gzipped size](https://img.shields.io/badge/gzipped-5.7%20kB-2ea44f)](#performance)
[![dependencies](https://img.shields.io/badge/dependencies-0-2ea44f)](#performance)

## Features

- **Hours as plain data.** A list of `from` and `to` times for each weekday,
  or `"closed"`, or `"open"` for around the clock.
- **Time zones**, named as `"Europe/Amsterdam"` or `"Asia/Kolkata"`, with
  every clock change answered from the platform's own zone data. There is no
  zone database to ship or to keep up to date.
- **Hours past midnight.** `18:00` to `01:00` is one period that ends the
  next day.
- **Holidays**, as single days or ranges, and **exceptions** that give one
  date hours of its own.
- **What comes next.** The next opening and the next closing as `Date`
  objects, found across days, closed weekdays and holidays.
- **Clear mistakes.** A configuration with a problem is refused with a list of
  every problem in it, not a warning in the console.
- **Ready to display.** Weekday names and times in the reader's language,
  taken from the platform.
- **Small.** One file of 15 kB, 5.7 kB compressed, and nothing else.

## Requirements

Node 18 or later, or a current browser. Zone rules come from the runtime, so
when a country changes its clocks the fix is a newer Node or browser, not a
newer version of this library.

## Installation

```sh
npm install business-hours.js
```

The same library is on JSR, as `@stefanotron/business-hours`:

```sh
pnpm add jsr:@stefanotron/business-hours
```

That needs pnpm 10.9 or later. With npm, `npx jsr add @stefanotron/business-hours`
does the same. A tag publishes both at once, at one version.

On npm the package is a build: minified, with a CommonJS file beside the ES
module, and types made by the compiler. The build is small, so to read a stack
trace in it, run Node with `--enable-source-maps`: the package carries the
maps, with the TypeScript sources. From CommonJS, take this one.

On JSR it is the TypeScript source itself, from which JSR makes the types and
the documentation, at
[jsr.io/@stefanotron/business-hours](https://jsr.io/@stefanotron/business-hours).

## Quick start

Write the hours once, as data. This is the example the rest of this page
uses: a restaurant in Amsterdam that closes on Christmas Eve at 14:00.

```json
{
  "Monday": [
    { "from": "10:00", "to": "13:30" },
    { "from": "18:00", "to": "22:00" }
  ],
  "Tuesday": "closed",
  "Wednesday": [
    { "from": "10:00", "to": "13:30" },
    { "from": "18:00", "to": "22:00" }
  ],
  "Thursday": [
    { "from": "10:00", "to": "13:30" },
    { "from": "18:00", "to": "22:00" }
  ],
  "Friday": [
    { "from": "10:00", "to": "13:30" },
    { "from": "18:00", "to": "01:00" }
  ],
  "Saturday": [{ "from": "10:00", "to": "01:00" }],
  "Sunday": [
    { "from": "10:00", "to": "13:30" },
    { "from": "17:00", "to": "24:00" }
  ],
  "holidays": ["2026-12-25-2026-12-26", "2026-12-31-2027-01-01"],
  "exceptions": { "2026-12-24": [{ "from": "10:00", "to": "14:00" }] },
  "timeZone": "Europe/Amsterdam"
}
```

Give them to the shared instance and ask:

```js
import businessHours from "business-hours.js";
import hours from "./hours.json";

businessHours.init(hours);

businessHours.isOpenNow();
businessHours.nextOpeningHour();
businessHours.nextClosingHour();
```

Or keep one instance for each set of hours, which needs no shared state:

```js
import { BusinessHours } from "business-hours.js";

const restaurant = new BusinessHours(restaurantHours);
const warehouse = new BusinessHours(warehouseHours);

restaurant.isOpenNow();
warehouse.isOpenNow();
```

## Configuration

| Key                  | Needed | Meaning                                                                                                   |
| -------------------- | ------ | --------------------------------------------------------------------------------------------------------- |
| `Monday` to `Sunday` | yes    | The hours of each weekday.                                                                                |
| `timeZone`           | no     | The zone the hours are written in, by IANA name. The zone of the runtime if left out.                     |
| `holidays`           | no     | Days closed all day: `"YYYY-MM-DD"`, or a range `"YYYY-MM-DD-YYYY-MM-DD"` that includes both of its ends. |
| `exceptions`         | no     | Hours for single dates, keyed `"YYYY-MM-DD"`. They come before holidays and weekdays.                     |

A weekday's hours are one of these:

- an array of `{ "from": "HH:MM", "to": "HH:MM" }`;
- `"closed"`, or an empty array;
- `"open"`, for 24 hours.

And these rules hold:

- A `to` earlier than its `from` ends the next day: `{ "from": "18:00", "to": "01:00" }`
  is open until one in the morning.
- `"24:00"` is accepted as a `to` and means the end of the day.
- A `to` equal to its `from` is a mistake, since it would mean nothing. Write
  `"open"` instead.
- Periods that overlap or touch are one opening, so a business that is open
  from 22:00 to 02:00 and from 01:00 to 06:00 never closes in between.
- A weekday may be written in any capitalisation, or as its ISO number from
  `"1"` for Monday to `"7"` for Sunday.
- Dates may use `/` in place of `-`, as they did in version 2.
- The configuration is only read. It is never changed.
- An exception wins over a holiday, and a holiday over the weekday.

### When something is wrong

A configuration is checked before it is used, and every problem in it is
reported at once. Past a hundred problems the first hundred are listed and the
rest counted:

```js
import { BusinessHours, BusinessHoursConfigError } from "business-hours.js";

try {
  new BusinessHours({ Monday: [{ from: "9:00", to: "17:00" }] });
} catch (error) {
  error instanceof BusinessHoursConfigError; // true
  error.errors.length; // 7
  error.errors[0]; // 'Monday[0]: "from" must be "HH:MM" with hours 00-23, got "9:00".'
  error.errors[1]; // 'Tuesday is missing from configuration.'
}
```

A misspelt key is pointed at: `"Thuesday"` earns `Found "Thuesday": did you
mean "Tuesday"?`, and `"hollidays"` earns `Unknown key "hollidays". Did you
mean "holidays"?`. A key within two letters of a weekday or of one of the three
keys above is a misspelling as long as the real one is missing. With the real
one there it is extra data, and so is any key further away: both are left
alone.

## Asking questions

```js
import { BusinessHours } from "business-hours.js";
import hours from "./hours.json";

const restaurant = new BusinessHours(hours);

// Monday 14 December 2026, 11:00 in Amsterdam.
const mondayLunch = new Date("2026-12-14T10:00:00Z");

restaurant.isOpenAt(mondayLunch); // true
restaurant.isClosedAt(mondayLunch); // false
restaurant.isOpenNow(mondayLunch); // true

restaurant.nextClosingHour(mondayLunch); // 2026-12-14T12:30:00.000Z
restaurant.nextOpeningHour(mondayLunch); // 2026-12-14T17:00:00.000Z
```

A method that asks about an instant takes it as an argument. With the `…Now`
methods it may be left out, and the current instant is used; the `…At` methods
require it. An instant is a `Date`, a number of milliseconds, or anything with a
`valueOf()`, such as a moment, a day.js or a Luxon object.

`nextOpeningHour` answers even while the business is open: it is the start of
the next opening after now. Both it and `nextClosingHour` answer `null` when
there is no such moment left, for a business that never opens or one that
never closes.

A `Date` is an instant, not a wall-clock time. To show one, say in which zone:

```js
const inAmsterdam = new Intl.DateTimeFormat("en-GB", {
  timeZone: restaurant.timeZone,
  dateStyle: "full",
  timeStyle: "short"
});

inAmsterdam.format(restaurant.nextOpeningHour(mondayLunch)); // 'Monday, 14 December 2026 at 18:00'
```

### Days

`willBeOpenOn` asks about a whole calendar day in the zone of the hours: the
day is open if the business is open at any instant of it, including the small
hours that belong to the evening before. For today only the part still to come
counts, and a past day is never open. The time of day in the argument is
ignored.

```js
// Monday at 23:00. Tuesday is closed, so Wednesday it is.
const mondayNight = new Date("2026-12-14T22:00:00Z");

restaurant.nextOpeningDate(false, mondayNight); // 2026-12-15T23:00:00.000Z
restaurant.willBeOpenOn(new Date("2026-12-16T08:00:00Z"), mondayNight); // true
restaurant.willBeOpenOn(new Date("2026-12-15T08:00:00Z"), mondayNight); // false

// Saturday 12 December, 00:30: still inside Friday's evening.
restaurant.isOpenAt(new Date("2026-12-11T23:30:00Z")); // true
```

`nextOpeningDate` is local midnight in the zone of the hours, of the first day
that `willBeOpenOn` holds for. With `true` as the first argument, today counts
too.

A day that a clock change brings round again, as happened in St John's until
2010, is open again while the business is open in it, and such a day is named
where it comes round again.

### Holidays and exceptions

```js
restaurant.isOnHoliday(new Date("2026-12-25T12:00:00Z")); // true

restaurant.getHolidays(new Date("2026-12-01T00:00:00Z"));
// [
//   { startDate: '2026-12-25', endDate: '2026-12-26' },
//   { startDate: '2026-12-31', endDate: '2027-01-01' }
// ]

restaurant.isOnHolidayInDays(2, new Date("2026-12-23T12:00:00Z")); // true
```

`getHolidays` lists the holiday periods that have not ended by the instant
given, earliest first. A date closed by an exception is a holiday too, and a
holiday that an exception opens is still a holiday.

```js
// Christmas Eve has hours of its own.
restaurant.getOpeningPeriods(new Date("2026-12-24T12:00:00Z"));
// [
//   {
//     start: 2026-12-24T09:00:00.000Z,
//     end: 2026-12-24T13:00:00.000Z,
//     from: '10:00',
//     to: '14:00',
//     endsNextDay: false
//   }
// ]
```

`getOpeningPeriods` gives the periods that start on that calendar day as real
time, after its holiday and exception are applied. It is empty for a day off.
`start` is the first instant of the period and `end` the first instant after
it. `from` and `to` are the times as configured, and `endsNextDay` says
whether the period ends on the following day. A day lists only the periods
that start on it: hours from 22:00 to 03:00 belong to the evening they begin
on, and where they meet the next day's own hours the two overlap in real time
without being joined here.

### For display

```js
restaurant.formatWeeklyHours({ locale: "en-GB" })[1];
// {
//   weekday: 'Tuesday',
//   closed: true,
//   periods: [],
//   text: 'Closed'
// }

restaurant.formatWeeklyHours({ locale: "en-GB" })[0].text; // '10:00 – 13:30, 18:00 – 22:00'

restaurant.formatWeeklyHours({ locale: "de-DE", closedLabel: "Geschlossen" })[1]
  .text; // 'Geschlossen'
```

`formatWeeklyHours` gives one row per weekday from Monday: the weekday's name,
whether it is closed, its periods with localised times, and `text`, the periods
on one line or, for a closed day, `closedLabel`. Without a `locale` the one of
the runtime is used. Weekday names and times come from the platform, so the
library carries no translations; the one word the platform cannot supply,
the label of a closed day, is `"Closed"` unless `closedLabel` says otherwise.
A period ending at the end of a day prints `24:00` in every language.

## Time zones and clock changes

The hours are wall-clock times in `timeZone`. Every answer is given in real
time, so a period is an interval between two instants, open at its start and
closed at its end.

On a day when the clocks change, the rule is the one the door sign implies:

- A time that does not exist, because the clocks jumped over it, begins at the
  instant of the jump.
- A period that lies entirely in that missing hour never opens that day.
- A time that happens twice, because the clocks went back, is taken the first
  time.
- A clock change that turns the calendar back over midnight, as St John's did
  until 2010, does not close an opening that has begun. Its closing time
  counts the first time it strikes, as always.

```js
const sundayOnly = {
  Monday: "closed",
  Tuesday: "closed",
  Wednesday: "closed",
  Thursday: "closed",
  Friday: "closed",
  Saturday: "closed",
  Sunday: [{ from: "02:30", to: "03:30" }],
  timeZone: "Europe/Amsterdam"
};

// Sunday 29 March 2026: at 02:00 the clocks jump to 03:00, and 02:30 never comes.
const earlyRiser = new BusinessHours(sundayOnly);

earlyRiser.getOpeningPeriods(new Date("2026-03-29T12:00:00Z"));
// [
//   {
//     start: 2026-03-29T01:00:00.000Z,
//     end: 2026-03-29T01:30:00.000Z,
//     from: '02:30',
//     to: '03:30',
//     endsNextDay: false
//   }
// ]
```

Half an hour is what is left of the hour that was written.

```js
// Sunday 25 October 2026: at 03:00 the clocks go back to 02:00.
const lateSleeper = new BusinessHours({
  ...sundayOnly,
  Sunday: [{ from: "01:30", to: "03:30" }]
});

lateSleeper.getOpeningPeriods(new Date("2026-10-25T12:00:00Z"));
// [
//   {
//     start: 2026-10-24T23:30:00.000Z,
//     end: 2026-10-25T02:30:00.000Z,
//     from: '01:30',
//     to: '03:30',
//     endsNextDay: false
//   }
// ]
```

From half past one to half past three, and yet three hours long, because the
hour from 02:00 comes twice. A closing time that comes twice is taken the
first time:

```js
const shortNight = new BusinessHours({
  ...sundayOnly,
  Sunday: [{ from: "01:00", to: "02:30" }]
});

shortNight.getOpeningPeriods(new Date("2026-10-25T12:00:00Z"));
// [
//   {
//     start: 2026-10-24T23:00:00.000Z,
//     end: 2026-10-25T00:30:00.000Z,
//     from: '01:00',
//     to: '02:30',
//     endsNextDay: false
//   }
// ]
```

So that business is closed the second time the clock says 02:15.

## The API

| Method                | Arguments               | Answers                                                            |
| --------------------- | ----------------------- | ------------------------------------------------------------------ |
| `isOpenNow`           | `now?`                  | Whether the business is open at that instant.                      |
| `isClosedNow`         | `now?`                  | The opposite of `isOpenNow`.                                       |
| `isOpenAt`            | `now`                   | The same question, with the instant required.                      |
| `isClosedAt`          | `now`                   | The opposite of `isOpenAt`.                                        |
| `willBeOpenOn`        | `date`, `now?`          | Whether the calendar day of `date` sees the business open.         |
| `isOpenTomorrow`      | `now?`                  | `willBeOpenOn` for tomorrow.                                       |
| `isOpenAfterTomorrow` | `now?`                  | `willBeOpenOn` for the day after.                                  |
| `nextOpeningDate`     | `includeToday?`, `now?` | Local midnight of the next day that will be open, or `null`.       |
| `nextOpeningHour`     | `now?`                  | The next opening after that instant, or `null`.                    |
| `nextClosingHour`     | `now?`                  | The next closing after that instant, or `null`.                    |
| `getOpeningPeriods`   | `date`                  | The periods that start on that calendar day.                       |
| `isOnHoliday`         | `date?`                 | Whether that calendar day is a holiday.                            |
| `isOnHolidayInDays`   | `days?`, `now?`         | Whether the day that many days away is a holiday; `1` if left out. |
| `getHolidays`         | `from?`                 | The holiday periods not yet over at that instant.                  |
| `formatWeeklyHours`   | `options?`              | The regular week, ready to display.                                |

Besides these, `init(config)` gives a new configuration to an instance and
returns it, and `timeZone` is the zone the hours are read in.

Every method, and every type the package exports, is documented with an
example, which an editor shows over its name. The same documentation is the
API reference on JSR, at
[jsr.io/@stefanotron/business-hours/doc](https://jsr.io/@stefanotron/business-hours/doc).

Five things can go wrong:

- An instant that is not a `Date`, a number or an object with `valueOf()`, or
  whose value is not a finite number, is refused with a `TypeError`.
- An instant outside the years 100 to 9999 is refused with a `TypeError` too.
  An answer can still lie past the year 9999, for hours that are open at the
  very end; such a `Date` cannot be asked about again.
- A question asked of an instance that has not been given a configuration
  throws an `Error`.
- A configuration with a problem throws a `BusinessHoursConfigError`, as
  above.
- A `locale` the platform cannot read throws the platform's `RangeError`, and
  a number of days that is not a whole number throws an `Error`.

## TypeScript

The types come with the package.

```ts
import { BusinessHours, type OpeningPeriod } from "business-hours.js";
import hours from "./hours.json";

// A JSON file is a valid configuration.
const restaurant = new BusinessHours(hours);

const today: OpeningPeriod[] = restaurant.getOpeningPeriods(new Date());
const first: OpeningPeriod | undefined = today[0];
```

The configuration is described by `BusinessHoursConfig`, the answers by
`OpeningPeriod`, `HolidayPeriod` and `WeekdayHours`, and anything that can name
an instant by `DateInput`.

## Migrating from version 2

Version 3 answers the same questions from the same hours, without moment.js.
What changed:

- **Answers are `Date` objects**, not moment objects. `isOpenNow()` and the
  others take a `Date`, a number, or anything with `valueOf()`.
- **`to` before `from` means the next day.** In version 2, `18:00` to `01:00`
  was never open.
- **A `to` equal to `from` is refused.** It was never open in version 2
  either. Write `"open"`.
- **A configuration with a problem throws**, listing every problem. Version 2
  wrote a malformed time to the console and carried on, and stopped at the
  first weekday it missed.
- **`timeZone` left out means the zone of the runtime.** Version 2 silently
  used `Europe/Amsterdam`; now an unknown name is also refused.
- **The last day of a holiday range is a holiday.** Version 2 left it out.
- **`willBeOpenOn` counts the small hours that belong to the evening before**,
  and, for today, only the part of the day still to come.
- **`isOnHoliday(date, callback)` lost its callback.** The callback was never
  documented.
- **CommonJS users take the default export**: `require("business-hours.js").default`.

Two things to look for in code that moves over:

- A returned `Date` is an instant. Cutting `toISOString()` to its first ten
  characters gives the wrong calendar day east of UTC; format it with the
  `timeZone` of the hours, or take date strings from `getHolidays`.
- A period that fell entirely inside a missing hour is now closed for the day,
  where moment moved it past the jump.

## Performance

Measured on one machine on Node 24, with the hours of this page, twenty
thousand times each after a warm-up. Version 3 remembers a day once it has
been asked about.

| Question              | Version 2 | Version 3 |
| --------------------- | --------- | --------- |
| `isOpenNow(date)`     | 4.4 µs    | 0.7 µs    |
| `isClosedNow(date)`   | 4.3 µs    | 0.7 µs    |
| `willBeOpenOn(date)`  | 0.8 µs    | 0.7 µs    |
| `isOnHoliday(date)`   | 2.5 µs    | 0.7 µs    |
| `nextOpeningDate()`   | 6.3 µs    | 0.8 µs    |
| `nextOpeningHour()`   | 7.6 µs    | 0.8 µs    |
| First ask about a day | 3.6 µs    | 7.8 µs    |

The last row is the price of the others: the first question about a day costs
more than in version 2, because each opening and closing time is resolved
through the platform's zone data rather than read from a table that ships with
the package. `pnpm run bench` measures it again.

## Not included

Public holidays of a country or state. They are data that changes every year,
and every library that ships it is out of date within months. Compute the days
with a source you trust, and pass them as `holidays`.

## Development

The development tools need Node 22.22.2, 24.15 or 26, or a later release of
one of them; `.nvmrc` names 24. Packages are installed with pnpm, in the
version `package.json` names.

```sh
git clone https://github.com/stefanoTron/business-hours.js
cd business-hours.js
pnpm install
pnpm test
```

| Command                                    | Does                                                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                                | Builds, then runs every test: the library's and the example app's.                                                            |
| `pnpm run check`                           | Everything CI runs: lint, format, types, tests with coverage, the example, a smoke test of the build, a check of the package. |
| `pnpm run bench`                           | Builds, then times the six questions above.                                                                                   |
| `pnpm --filter business-hours-example dev` | Runs the example app of the next section.                                                                                     |

The tests hold the library to 100% coverage and include property-based tests
over random schedules. `FAST_CHECK_RUNS=25 pnpm test` looks twenty-five times
harder than the default.

### The example app

A page for one restaurant in Amsterdam that reads the library live: whether it
is open, when that changes, the hours of the week and the days off. It is in
[`example/`](example/), built with Vite and React. It is online at
[stefanotron.github.io/business-hours.js](https://stefanotron.github.io/business-hours.js/),
where a push to `master` puts each new version of it.

```sh
pnpm --filter business-hours-example dev
```

### Releasing

Pushing a tag such as `v3.1.0` publishes to JSR and to npm and makes a GitHub
release, provided the tag names the version in `package.json` and `jsr.json`.
No token is stored anywhere: each registry verifies where the package comes
from through OpenID Connect. That needs a one-time setup on each. On npmjs.com,
under the package's settings: a trusted publisher pointing at this repository,
the workflow `release.yml` and the tags `v*`. On jsr.io: the scope and the
package created once, and the package's settings linked to this repository.

Continuous integration runs the publish to JSR as a dry run, so a change that
JSR would refuse is caught before a release.

## License

[MIT](LICENSE)

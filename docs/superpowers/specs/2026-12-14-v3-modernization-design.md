# business-hours.js v3: modernization design

Date: 2026-12-14
Status: drafted. Every item marked **[my call]** is a decision made without the
maintainer, because this work ran unattended. All of them are cheap to reverse.

## 1. What was asked

The maintainer's request, in full:

> business-hours.js: check it out, then refactor it to use the latest tech
> stack, add more tests, check for vulnerable dependencies, add more features,
> check existing ones, optimize.

So the deliverables are: a modern toolchain, a much larger test suite, a real
answer on vulnerable dependencies, new features, a check of the existing
features, and optimisation. The "why" was not stated. The reasonable reading is
that the library has been untouched since 2020 and should be brought back to a
state worth publishing and depending on.

## 2. What exists today (v2.0.2), verified

30 tracked files. `src/index.js` is a 217-line class on moment-timezone and
lodash, exported as a singleton. One 300-line test file, 50 tests. Build with
Babel 7.6 to a committed `dist/`. CI on Travis with a long-dead npm deploy
token. An example app on Create React App 2.1.5.

### 2.1 Test suite is already red

`mocha` on master: **49 passing, 1 failing**. The failing test hardcodes
`2021-01-03` as "a future date", so it has failed since that date.

### 2.2 Defects reproduced against the compiled v2

Each was reproduced with a script against `dist/index.js` (frozen clock, or a
ticking clock where noted), not inferred from reading.

| # | Defect | Evidence |
|---|--------|----------|
| 1 | Closed at the exact opening instant | `isOpenNow(Mon 10:00:00.000)` → `false` |
| 2 | `willBeOpenOn(today)` ignores the time of day wrongly | at Mon 12:30, `willBeOpenOn(today 08:00)` → `false` although it opens at 18:00 |
| 3 | Millisecond race skips today | with a ticking clock, `nextOpeningDate(true)` wrong 14/20000 and `nextOpeningHour()` wrong 12/20000 (about 0.07%); invisible to the frozen-clock tests |
| 4 | Holiday range: last day is not a holiday | range `2017/12/23-2018/01/02`, `isOnHoliday(2018-01-02)` → `false` |
| 5 | One-day holiday range never matches | `2017/12/11-2017/12/11` → `false` on that day |
| 6 | ISO dates silently ignored | `holidays: ["2017-12-11"]` → `false` on that day; the README TODO claims ISO is supported |
| 7 | Holiday ranges use the server's timezone | server `America/Los_Angeles`, business `Asia/Tokyo`, range Dec 10-12: `isOpenNow(Dec 10 noon)` → `true` |
| 8 | Validation is log-only and partial | `Monday: 25:00-99:99` accepted with zero messages; a bad second interval accepted; problems are `console.error`, never thrown |
| 9 | Malformed weekday crashes with a raw `TypeError` | `Monday: {}` and `Monday: []` → "Cannot read properties of undefined (reading 'hasOwnProperty')" |
| 10 | Invalid timezone accepted silently | `timeZone: "Mars/Olympus_Mons"` accepted |
| 11 | Infinite loop | every day `closed` → `nextOpeningDate()` never returns (killed after 3s) |
| 12 | Runtime deprecation warning | `YYYY/MM/DD` holidays go through moment's non-ISO fallback, which logs a deprecation warning on first use |

### 2.3 Vulnerable dependencies, measured

- Root `package-lock.json`: `npm audit` → **54 vulnerabilities** (9 critical,
  26 high, 16 moderate, 3 low).
- GitHub Dependabot: **309 open alerts** (36 critical, 162 high, 82 medium,
  29 low): 222 in `example/yarn.lock`, 87 in the root lockfile. 39 stale
  Dependabot PRs, the newest from 2022.
- The published npm package lists `@babel/preset-env` and `mockdate` as
  runtime `dependencies`, so every consumer installs Babel at runtime. The
  alerts for `lodash`, `moment`, `moment-timezone`, `@babel/traverse` and
  `browserslist` are in runtime scope for that reason.

### 2.4 v2 speed, measured (Node 24.22.1, for the later comparison)

`isOpenNow(date)` 4.34 µs/op, `isOnHoliday(date)` 2.49, `willBeOpenOn(date)`
0.79, `nextOpeningDate()` 6.21, `nextOpeningHour()` 7.47. The library is
already fast in absolute terms, so the real optimisation targets are bundle
size, the runtime dependency tree, and the algorithmic defects above.

**v3, built, on the same machine, the same six operations on the same
schedule with the same inputs, three rounds, each figure the middle of its
range:** `isOpenNow(date)` 0.70 µs/op, `isClosedNow(date)` 0.68,
`willBeOpenOn(date)` 0.71, `isOnHoliday(date)` 0.66, `nextOpeningDate()` 0.77,
`nextOpeningHour()` 0.74: about six, six, one, four, eight and ten times v2.

One qualification, measured too. Those rows ask about one day again and
again, and v3 resolves a day once and remembers it. The first ask about a
day costs v3 7.5 µs, against 3.6 µs for v2 on every ask: v3 resolves each
opening and closing time through the platform's own zone data, two `Intl`
calls per time, where v2 read the tables moment-timezone had precomputed.
A per-day shortcut was considered and left out: it can return the later of
two equal wall-clock times, and the 24-hour clock reversal of Samoa in 2011
is the case that shows it. `pnpm run bench` prints the first-ask row last.

After the review that preceded the release the walk of `isOpen` also looks at
the next day, for clock changes that turn the calendar back over midnight.
`willBeOpenOn` counts the part of a day that such a change brings round again
by its last instant, since no period begins or ends inside it, while the day
itself still ends where the next one begins; a past day is never open. The
first ask measured 7.8 µs. The build is minified, with the names of its
classes kept: 15.0 kB, 5.7 kB gzipped, where the unminified build was
30.7 kB and 9.4 kB.

## 3. Intent

Make v3 a library worth depending on: correct, typed, tiny, dependency-free,
well tested, and pleasant to configure, while keeping the v2 call pattern
working.

## 4. Goals, non-goals, anti-goals

**Goals**

- Fix every defect in 2.1 and 2.2.
- Zero runtime dependencies; everything built on the platform's `Intl`.
- TypeScript, with types shipped to consumers.
- A test suite that is large, deterministic, and includes timezone-correctness
  tests against an independent oracle and property-based tests.
- New features: overnight hours, date-specific exceptions, ISO holiday dates,
  `nextClosingHour`, opening periods for a date, a localised weekly table,
  upcoming holidays.
- Modern toolchain and CI; no known vulnerabilities in any lockfile.
- Keep `businessHours.init(config)` plus the v2 method names working.

**Non-goals**

- Bundled public-holiday calendars per country. That is a data problem with a
  large dependency; `holidays` and `exceptions` are the integration point for
  any holiday source.
- Recurring rules ("first Sunday of the month"). Possible later; out of scope.
- HTML or React output. The library returns structured data only.
- Temporal API types. Node 24.22 has no global `Temporal`, and
  `@js-temporal/polyfill` is still 0.x.

**Anti-goals (a failure even if the tests pass)**

- Silently accepting a broken configuration.
- Any runtime dependency.
- Dropping the documented v2 usage pattern.

## 5. Approaches considered

### 5.1 Date and timezone engine

**(A) Zero-dependency engine on `Intl.DateTimeFormat` — chosen [my call].**
One cached formatter per zone converts an instant to wall-clock parts, and a
small offset search converts wall-clock back to an instant. Removes moment,
moment-timezone and lodash, which removes the entire runtime vulnerability
surface and most of the bundle. Cost: the timezone arithmetic is ours to get
right, so it is tested against moment-timezone as a dev-only oracle.

**(B) Depend on Luxon or date-fns' `TZDate`.** Mature zone handling, less code
to own. Rejected: adds a runtime dependency and roughly 5-25 kB, and works
against the "check for vulnerable dependencies" goal.

**(C) Temporal, with the polyfill.** The long-term future of the platform.
Rejected for now: not available natively in current Node, and the polyfill is
pre-1.0 and large.

### 5.2 TypeScript version and lint stack

**(A) TypeScript 6.0.3 with ESLint 10, typescript-eslint 8 and Prettier —
chosen [my call], then replaced.** `typescript-eslint` 8.75.0 declares
`typescript <6.1.0`, so TypeScript 7.0.2 cannot be installed next to it
without overriding a peer dependency. 6.0.3 was the newest TypeScript that
stack supports.

**(B) TypeScript 7.0.2 with oxlint and Prettier — asked for by the owner on
2026-12-16.** The reason (A) gave against it, a less type-aware lint stack, no
longer held: oxlint's type-aware linting has been stable since July 2026, and
it reads the types with the Go port of the TypeScript 7.0 compiler, so linter
and compiler agree by construction. Its rules are those of the `recommended`
and `recommended-type-checked` sets of typescript-eslint. Of the 68 rules the
old setup had on for TypeScript files, 47 are on by default, 20 are named in
`.oxlintrc.json`, and one, `no-octal`, has no counterpart: the parser refuses
an octal literal. For plain scripts the old setup had 13 more, the base rules
that typescript-eslint turns off for TypeScript files: ten are on by default,
`no-undef` and `no-redeclare` are named for them, and `no-dupe-args` is the
parser's too, in a module or a strict script. The rules on unsafe uses of
`any` are off for the tests, the bench and the plain scripts, where fixtures
are wrong on purpose and the plain scripts have no types; `no-explicit-any`
stays on. Prettier stays for the format: oxlint only lints.

### 5.3 API shape

**(A) `BusinessHours` class plus a compatibility singleton — chosen [my
call].** `new BusinessHours(config)` allows several schedules in one process
and is trivially testable; the default export stays a shared instance with
`init(config)`, so the v2 README code keeps working.

**(B) Keep only the singleton.** Rejected: global mutable state, no way to
hold two schedules.

### 5.4 Versioning

**(A) Major version 3.0.0 with a migration guide — chosen [my call].** The
return types change from moment objects to `Date`, invalid configuration now
throws, and the default timezone changes. Those are breaking by any honest
reading, so they belong in a major version.

### 5.5 Example app

**(A) Migrate to Vite 8 + React 19 + TypeScript as a workspace package —
chosen [my call].** The CRA 2 app is the source of 222 of the 309 alerts. As a
workspace package it builds against the local library, through `workspace:*`.

**(B) Delete the example.** Loses the demo. **(C) Leave it.** Leaves the
alerts open.

## 6. Design

### 6.1 Time model [my call]

All schedule arithmetic happens on integers; `Intl` is touched only at the
edges.

- A **day number** counts days since 1970-01-01 (a pure-arithmetic
  civil-date conversion; no `Date` allocation). Weekday 1 (Monday) to 7
  (Sunday) is `(dayNumber + 3) mod 7 + 1`; day 0 was a Thursday.
- A **wall period** on day `d` is `[start, end)` in minutes from the start
  of `d`. `end` may exceed 1440.
- A wall period becomes exactly one **period of real time**, a half-open
  interval of instants `[S, E)`, where `S` and `E` are resolved from `start`
  and `end` by the single policy below.

**Wall-clock to instant.** Exactly one policy, used for every start, end and
local-midnight the library produces:

> the earliest instant at which the zone's wall clock reads at least the
  requested wall time.

**Open means "the instant lies in a period of real time."** A period starting
on day `d` can run at most to the end of day `d + 1`, so `isOpenAt(t)` checks
the periods starting on `t`'s day and on the day before, and nothing else.

**Continuous openings cross midnight [my call].** Periods on consecutive days
that touch or overlap in real time (including Sunday to the next Monday, and
through holidays and exceptions) form one continuous opening. There is no
closing and reopening at midnight. So a business open `"open"` every day
never closes and `nextClosingHour()` returns `null`; Thursday `18:00-02:00`
followed by Friday `02:00-06:00` closes at Friday 06:00; Monday
`22:00-06:00` followed by Tuesday `05:00-08:00` has no opening at Tuesday
05:00. (Merging only within a day was the first draft and is wrong: it made a
24-hour business "close" every midnight.)

Because starts and ends of these continuous openings are the only
boundaries, `nextOpeningHour` and `nextClosingHour` are the smallest such
start or end strictly after `now`, and agree with `isOpenAt` at every instant
by construction.

Consequences, all deliberate and all tested:

- Open at the start instant, closed at the end instant.
- On a spring-forward (gap) day a start of 02:30 that does not exist becomes
  the instant of the jump (03:00): the first instant that exists. A period
  lying entirely inside the gap is **empty**, so the business never opens
  that day, exactly as the door sign implies. `01:30-03:30` is 60 real
  minutes, not 120, because the clock never shows anything from 02:00 to
  03:00; `01:30-02:30` is 30 real minutes.
- On a fall-back (ambiguous) day the earlier occurrence is used, so a period
  is one continuous interval that ends the first time the clock reaches
  `to`. `01:30-03:30` gains the repeated hour. This is also what v2 did
  through moment.js. (A pure "is the clock reading between from and to"
  rule was considered and rejected: it would make a business close at the
  first 02:30, reopen when the clock falls back to 02:00, and close again.)
- A "shift forward by the size of the gap" rule (moment's, Temporal's
  default) was rejected: applied to an end inside a gap it reports a
  closing time an hour after the business is already closed.

Algorithm: read the zone offset 24 h before and 24 h after the wall time
treated as UTC. Equal (the common case): two `Intl` calls. Different: test
both candidate instants against their own offsets, which distinguishes
unambiguous, ambiguous, and nonexistent wall times; only a nonexistent one
needs a bounded binary search for the transition instant.

**Caching [my call].** Period instants depend only on the configuration and
the day number, so each instance memoises them per day number in a bounded
map that is cleared by `init`. After the first touch of a day, `isOpenAt`
costs a single `Intl` call, to read the wall time of the instant asked
about.

**Overnight hours [my call].** `to` earlier than `from` means the period ends
the next day: `18:00` to `03:00`. `"24:00"` remains valid as a `to`. `from`
equal to `to` is a configuration error rather than 24 hours: it is too easy
to produce by a copy-and-paste slip, and it would silently open a business
around the clock. The 24-hour spellings are `"open"` and `00:00` to `24:00`.
A period belongs to the day it *starts* on, so Saturday 18:00-03:00 is still
open at Sunday 02:00 even when Sunday is closed or a holiday.

**Merging within a day [my call].** Overlapping or touching intervals on one
day are merged into one period. v2 accepted overlaps and they are legitimate
(kitchen 10-14, bar 12-22); merging is the truthful union. `getOpeningPeriods`
returns these per-day periods, so a day can list a period that continues the
previous day's opening.

### 6.2 Configuration

```ts
interface OpeningHoursInterval { from: string; to: string } // "HH:MM"
type DaySchedule = OpeningHoursInterval[] | "closed" | "open";
interface BusinessHoursConfig {
  Monday: DaySchedule; Tuesday: DaySchedule; Wednesday: DaySchedule;
  Thursday: DaySchedule; Friday: DaySchedule; Saturday: DaySchedule;
  Sunday: DaySchedule;
  timeZone?: string;                        // IANA. Default: runtime zone
  holidays?: readonly string[];             // closed all day
  exceptions?: Readonly<Record<string, DaySchedule>>;
}
```

- Weekday keys: full English names, any case, or ISO numbers `"1"`-`"7"` [my
  call]. All seven are required.
- `"open"` means open around the clock; `[]` means closed [my call].
- `from`: `00:00`-`23:59`. `to`: `00:00`-`24:00`. `to` earlier than `from`
  means overnight; `to` equal to `from` is an error [my call].
- `timeZone` omitted: the runtime's local zone [my call; v2 silently used
  `Europe/Amsterdam`]. An invalid name is a configuration error.
- Dates: `YYYY-MM-DD` (ISO) or the v2 `YYYY/MM/DD`. A range is two dates
  joined by `-` (v2) or by `/` (ISO 8601 interval style) [my call]. Both end
  days are **inclusive**.
- `holidays`: days closed all day.
- `exceptions`: hours for one specific date, or `"closed"`. Precedence, most
  specific first: `exceptions` > `holidays` > weekday [my call]. So a date
  can be opened specially on a listed holiday.
- Optional keys are matched case-insensitively where that is unambiguous: a
  misspelt `timezone` or `hollidays` is an error with a suggestion rather than
  a silent fallback [my call]. Other unknown keys are ignored, as in v2, so
  configs carrying extra metadata keep loading.

**Validation throws [my call].** Every problem is collected and reported at
once in a `BusinessHoursConfigError` whose `errors` array lists them, and
whose message reads:

```
Invalid business hours configuration:
  - Tuesday is missing from configuration. Found "Thuesday": did you mean "Tuesday"?
  - Monday[1]: "from" must be "HH:MM" with hours 00-23, got "25:00".
```

v2 logged the first problem of the first interval and carried on. Throwing is
a deliberate breaking change: a typo in a schedule currently produces silently
wrong answers.

### 6.3 Public API

```ts
class BusinessHours {
  constructor(config?: BusinessHoursConfig)
  init(config: BusinessHoursConfig): this
  readonly timeZone: string

  isOpenNow(date?: DateInput): boolean          isOpenAt(date): boolean
  isClosedNow(date?: DateInput): boolean        isClosedAt(date): boolean
  willBeOpenOn(date: DateInput): boolean
  isOpenTomorrow(now?: DateInput): boolean
  isOpenAfterTomorrow(now?: DateInput): boolean
  nextOpeningDate(includeToday?: boolean, now?: DateInput): Date | null
  nextOpeningHour(now?: DateInput): Date | null
  nextClosingHour(now?: DateInput): Date | null            // new
  getOpeningPeriods(date: DateInput): OpeningPeriod[]      // new
  isOnHoliday(date?: DateInput): boolean
  isOnHolidayInDays(days?: number, now?: DateInput): boolean
  getHolidays(from?: DateInput): HolidayPeriod[]           // new
  formatWeeklyHours(options?: FormatWeeklyHoursOptions): WeekdayHours[] // new
}
type DateInput = Date | number | { valueOf(): number };     // moment, dayjs, Luxon

interface OpeningPeriod {
  start: Date;        // first instant of the period
  end: Date;          // first instant after it
  from: string;       // "HH:MM" as configured, e.g. "18:00"
  to: string;         // "HH:MM"; "24:00", or an overnight time like "03:00"
  endsNextDay: boolean;
}
interface HolidayPeriod { startDate: string; endDate: string }   // "YYYY-MM-DD", inclusive
interface FormatWeeklyHoursOptions { locale?: string; closedLabel?: string }  // closedLabel default "Closed"
interface WeekdayHours { weekday: string; closed: boolean; periods: Array<{ from: string; to: string }> }
```

Semantics:

- `isOpenAt(t)`: true when `t` lies in a period of real time (6.1). Open at
  the start instant, closed at the end instant.
- `willBeOpenOn(d)`: the business is open at some instant of that calendar
  day, including an overnight tail from the day before [my call; a rule that
  counted only periods *starting* on the day was rejected: it reported
  "not open Sunday" at Sunday 02:00 while the business was open until 03:00].
  For a future day the whole day counts; for today only the part still to
  come; past days are `false`. The date identifies a calendar day in the
  business zone and its time of day is ignored.
- `isOpenTomorrow` / `isOpenAfterTomorrow`: `willBeOpenOn` of tomorrow and of
  the day after, relative to `now`.
- `nextOpeningHour` / `nextClosingHour`: the next start / end of a
  continuous opening strictly after `now`, even when the business is open
  now (v2 behaviour for opening). `null` when there is none.
- `nextOpeningDate`: local midnight, in the business zone, of the next day
  that satisfies `willBeOpenOn`, searching from tomorrow, or from today with
  `includeToday`. `null` when there is none.
- `isOnHoliday(d)`: membership, as in v2: the date is listed in `holidays`
  or has an `"exceptions"` entry of `"closed"`. A holiday with an opening
  exception is still a holiday, and can be open [my call; "closed all day
  because of a date rule" was rejected because it is contradicted by both of
  those cases].
- `getHolidays(from)`: the listed holidays as `{ startDate, endDate }` ISO
  date strings (closed exceptions included), merged and sorted, whose end
  day is on or after `from`'s day.
- `getOpeningPeriods(d)`: the periods of that calendar day, after holidays
  and exceptions are applied, as real-time intervals. `[]` when closed.
- `formatWeeklyHours(o)`: one row per weekday, Monday first. Weekday names
  and times are localised through `Intl` from `locale`; the one word the
  platform cannot supply, the closed label, comes from `closedLabel`. No
  translation strings ship with the library. Each row is
  `{ weekday, closed, periods, text }`: `text` is the periods joined by
  commas, or the closed label. In a locale whose day has twenty-four hours
  the hour has two digits, as timetables write it; elsewhere the locale's
  own form, day-part and numerals included. An hour cycle that counts 1 to
  24 is never used, so the start of a day is not printed as 24; a period
  ending at the end of a day prints `24:00` in every locale. The formatters
  are built once per locale and kept. The rows show the regular week:
  holidays and exceptions belong to dates, not to weekdays.
- Search bound: the later of today and the last `holidays`/`exceptions` date,
  plus fourteen days [my call]. Beyond that the schedule is purely weekly, so
  if no weekday has hours there is no next opening. Two weeks rather than
  one because a clock change can empty a whole period, pushing the next real
  opening of that weekday into the following week; a test found this. This
  is what replaces the infinite loop. Residual limit: a continuous opening
  that a clock change more than two weeks away will interrupt is reported as
  never closing until the interruption comes within the horizon.
- Outputs are `Date` objects. An invalid input (NaN) throws a `TypeError`.
- Calling a query on an instance that was never configured throws.

### 6.4 Package and toolchain [my call throughout]

- `typescript` 7.0.2, strict, `lib: ["ES2021"]` and no Node types in `src`,
  so the library cannot accidentally use a Node API. The lib is ES2021 where
  the plan said ES2022: `ResolvedDateTimeFormatOptions` gained `hourCycle`
  and `era` there, and nothing newer is used. One warning is live: tsdown
  0.23 says at each build that its declaration generator for TypeScript 7.0
  is deprecated and goes away in its next minor. 7.1 was at 7.1.1-rc on
  2026-12-16; move to it when it is stable.
- `tsdown` 0.23 (Rolldown) producing ESM, CJS, and `.d.ts` from one entry,
  with an `exports` map. `dist/` is no longer committed.
- `vitest` 5 with `@vitest/coverage-v8`; `fast-check` 4 for properties;
  `moment-timezone` 0.6 as the dev-only oracle.
- `oxlint` 1.98 with `oxlint-tsgolint` 7.0 for the rules that need types, and
  `prettier` 3, keeping the existing style (double quotes, no trailing
  commas, width 80). oxlint only warns by default, so the correctness
  category is set to error. The lint builds first, because the types of the
  example app are read from the build; the pre-commit hook runs the same
  script on the staged files, so a fresh clone can commit too.
- `husky` 9 + `lint-staged` 17. `engines.node >= 18` for consumers; the dev
  toolchain itself needs Node 22.18+, so the Vitest suite cannot run below
  22. To keep the floor honest, CI also runs a dependency-free smoke test of
  the built `dist/index.cjs` on Node 18 and 20, from a downloaded build
  artifact, with nothing installed [my call; the alternative was to declare
  `>= 22`, which shuts out runtimes the library works on].
- GitHub Actions: lint, typecheck, format check, coverage, build, a
  package-contents check and a dry run of the JSR publish on Node 24; the
  tests on Node 22, 24 and 26; the smoke test on Node 18 and 20. On every
  push to `master`, the example app is published to GitHub Pages.
  Replaces `.travis.yml`, which also holds a dead encrypted npm token.
- The JSDoc of the sources is the documentation: an example on every member
  of the public API, every parameter described and what each throws, which
  JSR renders and an editor shows over a name. A test runs each example on
  its own, with the clock stopped where the examples say it is; holds the
  members and the exports to those of the class and of the entry point, so
  that a new one is not documented by default; and compiles the examples
  together as one TypeScript file, the TypeScript block of the README
  included. The code blocks of the README run the same way.
- Release on a `v*` tag: `jsr publish` first, then `pnpm publish
  --provenance`. Both registries use trusted publishing (OIDC), so no token
  secret is needed; it is a one-time setup on npmjs.com and on jsr.io by the
  maintainer. pnpm and JSR were asked for by the owner after this design was
  written.
- `dependabot.yml` for the npm ecosystem, which covers the lockfile of pnpm
  (weekly), and for GitHub Actions.

### 6.5 Tests

- **Unit**, table-driven, every method: boundaries at the opening and closing
  instant and 1 ms either side, split hours, closed days, each holiday form,
  every validation error.
- **Timezones**: Europe/Amsterdam, America/New_York, Pacific/Auckland,
  Australia/Lord_Howe (+10:30/+11:00), Asia/Kolkata (+05:30),
  America/St_Johns (-03:30 with DST), Pacific/Chatham (+12:45/+13:45),
  Asia/Tokyo (no DST), UTC, each on its spring-forward and fall-back days.
- **Oracle**: `Intl` conversions compared with moment-timezone across many
  zones and instants, including every transition day.
- **Property-based** (fast-check): `isOpenAt` is `!isClosedAt`; the next
  opening is strictly in the future and the business is open then; openings
  are monotonic in `now`; periods are sorted and disjoint; the weekly
  schedule repeats every seven days away from holidays.
- **Clock**: Vitest fake timers (`vi.setSystemTime`) replace `mockdate`.
  Every date is an unambiguous instant.
- Coverage thresholds on `src`, enforced in CI.
- Type-level tests with `expectTypeOf`.
- The example app gets one render test.

### 6.6 Migration from v2 (documented in README and CHANGELOG)

Breaking: results are `Date`, not moment; invalid configuration throws
instead of logging; `timeZone` defaults to the local zone instead of
`Europe/Amsterdam`; holiday range end days are now inclusive; `to` before
`from` now means overnight instead of never open, and `to` equal to `from`
is an error; `willBeOpenOn` also counts an overnight tail from the evening
before, and for today only the part of the day still to come; the
undocumented `isOnHoliday(date, callback)` callback is removed; CommonJS
users write `require("business-hours.js").default`; weekday keys are no
longer validated by `console.error`.

Two traps spelled out in the migration guide: a returned `Date` is an
instant, so `toISOString().slice(0, 10)` gives the wrong calendar day east
of UTC (format with `timeZone` set to the business zone, or use
`getHolidays`' date strings); and `new BusinessHours()` without a
configuration no longer falls back to `Europe/Amsterdam`.

## 7. Left to the builder

- File and module layout inside `src/`.
- Whether the fast string-parsing path for `Intl` output is worth keeping,
  decided by measurement against a `formatToParts` path.
- Exact benchmark and bundle-size scripts.
- The example app's layout and styling.
- Test names and fixtures.

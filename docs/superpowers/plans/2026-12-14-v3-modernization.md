# business-hours.js v3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the moment.js-based v2 with a typed, dependency-free v3 that fixes the reproduced defects, adds the new features, and ships with a modern toolchain, a large test suite and CI.

**Architecture:** Configuration is validated once into a compiled weekly schedule of integer minute ranges plus holiday and exception day numbers. Each wall-clock period is resolved, through a small `Intl`-based zone engine, into one half-open interval of real instants, memoised per day number; every query is then integer comparison over those intervals.

**Tech Stack:** TypeScript 6.0.3, tsdown 0.23, Vitest 5, fast-check 4, moment-timezone 0.6 (dev-only oracle), ESLint 10 + typescript-eslint 8 + Prettier 3, Vite 8 + React 19 (example), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-14-v3-modernization-design.md`

## Global Constraints

- Zero runtime `dependencies` in the root `package.json`.
- `src/**` compiles against `lib: ["ES2022"]` with no Node types; no Node API in library code.
- All schedule arithmetic on integers. `Intl` is read only through `src/timezone.ts`.
- Single wall-to-instant policy: the earliest instant whose wall clock reads at least the requested wall time. A period is `[S, E)` in real time.
- `to` earlier than `from` means the period ends the next day. `to` equal to `from` is an error. `"24:00"` is valid only as `to`. `from` hours `00`-`23`, `to` hours `00`-`24`.
- Periods on consecutive days that touch or overlap in real time are one continuous opening; `nextClosingHour` is `null` for a business that never closes.
- Precedence: `exceptions` > `holidays` > weekday. `isOnHoliday` is membership (listed in `holidays`, or an `"exceptions"` entry of `"closed"`).
- Invalid configuration throws `BusinessHoursConfigError` listing every problem; never logs, never mutates the caller's object.
- Outputs are `Date`. "No such instant" is `null`. Invalid date input throws `TypeError`.
- v2 names preserved: `init`, `isOpenNow`, `isClosedNow`, `willBeOpenOn`, `isOpenTomorrow`, `isOpenAfterTomorrow`, `nextOpeningDate`, `nextOpeningHour`, `isOnHoliday`, `isOnHolidayInDays`, and the default-exported shared instance.
- Package: name `business-hours.js`, version `3.0.0`, `engines.node >= 18`, ESM + CJS + types behind an `exports` map, `files: ["dist"]`, `sideEffects: false`, `dist/` not committed.
- Style: double quotes, no trailing commas, width 80.
- Coverage thresholds in `vitest.config.ts` apply to `src/**` and CI fails below them.
- **This run leaves everything uncommitted** on branch `v3-modernization`: the session rule is to commit only when the maintainer asks. Steps that would commit are therefore omitted; the commit messages are given at the end of each task for the maintainer.

## Review Focus

Failure modes the tasks' primary tests do not reach; each has its pinning test in the task named.

1. **A frozen or shared configuration object** must load and must never be mutated (v2 wrote `hours.holidays = []` into the caller's object). Task 3.
2. **An invalid instant** (`NaN`, `Invalid Date`, a `valueOf()` that is not finite) must throw a clear `TypeError`, never return a confident boolean. Task 4.
3. **Instants at the edge of `Date`'s range** (near `±8.64e15`) must not crash or wrap. Task 4.
4. **Zones with non-whole-hour offsets and DST** (Lord Howe +10:30/+11:00, Chatham +12:45/+13:45, St Johns -03:30/-02:30) around midnight. Task 4.
4. **"Today" must be decided in the business zone**, not the machine's: the same instant is Monday in Tokyo and still Sunday in Los Angeles. Task 4.
5. **A holiday or closed day that an overnight period spills into**: the spill stays open, `willBeOpenOn` is false for that day. Task 4.

---

### Task 0: Toolchain scaffold

**Files:**
- Delete: `.travis.yml`, `dist/**`, `src/index.js`, `src/index.test.js`, `src/utils/index.js`, `src/hours2.json`, `src/hoursMissingHolidays.json`, `package-lock.json`, `example/yarn.lock`
- Move: `src/hours.json` → `tests/fixtures/hours.json`
- Create: `package.json` (rewrite), `tsconfig.json`, `tsconfig.test.json`, `tsdown.config.ts`, `vitest.config.ts`, `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `.editorconfig`, `.gitignore` (rewrite), `src/index.ts` (placeholder exporting `WEEKDAYS`)
- Keep for Task 8: `example/**` except `example/yarn.lock` (Vitest must not see `example/src/App.test.js`: exclude `example/**` in `vitest.config.ts` until Task 8)

**Interfaces:**
- Produces: scripts `build`, `test`, `test:watch`, `test:coverage`, `typecheck`, `lint`, `format`, `format:check`, `check`, `dev` (example). `workspaces: ["example"]`.

- [ ] **Step 1: Delete and move the v2 files listed above.**
- [ ] **Step 2: Write `package.json`** with `devDependencies`: `typescript@^6.0.3`, `tsdown@^0.23.10`, `vite@^8.4.3`, `vitest@^5.1.2`, `@vitest/coverage-v8@^5.1.2`, `fast-check@^4.11.0`, `moment-timezone@^0.6.6`, `eslint@^10.17.0`, `@eslint/js@^10.0.1`, `typescript-eslint@^8.75.0`, `eslint-config-prettier@^10.2.0`, `prettier@^3.10.3`, `husky@^9.1.7`, `lint-staged@^17.7.0`, `publint@^0.3.25`, `@types/node@^24`. `exports`:
  ```json
  { ".": { "types": { "import": "./dist/index.d.mts", "require": "./dist/index.d.cts" },
            "import": "./dist/index.mjs", "require": "./dist/index.cjs" },
    "./package.json": "./package.json" }
  ```
- [ ] **Step 3: Write the configs.** `vitest.config.ts`: `include: ["tests/**/*.test.ts"]`, `environment: "node"`, coverage provider `v8`, `include: ["src/**/*.ts"]`, `reporter: ["text", "lcov"]`, thresholds `statements: 100, branches: 100, functions: 100, lines: 100` (lowered only with a stated reason if a line is genuinely unreachable).
- [ ] **Step 4: Install and verify.** Run: `npm install`, then `npm run lint && npm run typecheck && npm test && npm run build && npx publint && npm audit`.
  Expected: all pass; `npm audit` reports `0 vulnerabilities`.

Suggested commit: `chore: scaffold TypeScript, tsdown, Vitest and ESLint toolchain`

### Task 1: Civil-date arithmetic — `src/time.ts`

**Files:** Create `src/time.ts`, test `tests/time.test.ts`.

**Interfaces — Produces:**
```ts
const MS_PER_DAY = 86400000; const MINUTES_PER_DAY = 1440;
const MIN_YEAR = 100; const MAX_YEAR = 9999;
function isLeapYear(year: number): boolean;
function daysInMonth(year: number, month: number): number;            // month 1-12
function dayNumberFrom(year: number, month: number, day: number): number;  // days since 1970-01-01
function civilFromDayNumber(dayNumber: number): { year: number; month: number; day: number };
function isoWeekday(dayNumber: number): number;                      // 1 = Monday … 7 = Sunday
function formatTimeOfDay(minutes: number): string;                   // 0..1440 → "HH:MM"; 1440 → "24:00"
function isoDate(dayNumber: number): string;                         // "YYYY-MM-DD"
```

- [ ] **Step 1: Write failing tests** `tests/time.test.ts`:
  - `dayNumberFrom(1970, 1, 1) === 0`, `dayNumberFrom(2026, 12, 14) === 20752`.
  - `isoWeekday`: `0 → 4` (Thursday), `20752 → 1` (Monday), `20758 → 7` (Sunday).
  - `daysInMonth`: `(2024, 2) → 29`, `(1900, 2) → 28`, `(2000, 2) → 29`, `(2026, 11) → 30`.
  - `civilFromDayNumber(20752)` equals `{ year: 2026, month: 12, day: 14 }`.
  - `formatTimeOfDay`: `0 → "00:00"`, `615 → "10:15"`, `1440 → "24:00"`.
  - Property: for day numbers −100000…800000, `civilFromDayNumber` then `dayNumberFrom` round-trips.
- [ ] **Step 2: Run** `npx vitest run tests/time.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement `src/time.ts`** with Howard Hinnant's `civil_from_days`/`days_from_civil` shift so no `Date` is allocated.
- [ ] **Step 4: Run** → PASS.

Suggested commit: `feat: add allocation-free civil date arithmetic`

### Task 2: Zone engine — `src/timezone.ts`

**Files:** Create `src/timezone.ts`, tests `tests/timezone.test.ts`, `tests/timezone-oracle.test.ts`.

**Interfaces:**
- Consumes: `MIN_YEAR`, `MAX_YEAR` from Task 1.
- Produces:
```ts
interface WallTime { year: number; month: number; day: number; hour: number; minute: number; second: number; millisecond: number }
interface Zone {
  readonly name: string;
  wallTimeAt(instant: number): WallTime;
  offsetAt(instant: number): number;        // ms, zone time minus UTC
  instantsForWall(wallMs: number): number[]; // ascending; wallMs = wall clock expressed as UTC ms
}
class InvalidTimeZoneError extends RangeError { readonly name = "InvalidTimeZoneError"; readonly timeZone: string }
function getZone(name: string): Zone;        // memoised formatter per name
function localTimeZoneName(): string;        // resolvedOptions().timeZone, else "UTC"
function wallTimeFromParts(parts: Record<string, string>): WallTime;  // the formatToParts fallback, exported for its test
```

- [ ] **Step 1: Write failing tests** `tests/timezone.test.ts` (Amsterdam: spring forward 2021-03-28 02:00→03:00 at `2021-03-28T01:00:00Z`; fall back 2021-10-31 03:00→02:00 at `2021-10-31T01:00:00Z`):
  - `wallTimeAt(Date.parse("2026-06-11T12:32:01.250Z"))` in `Europe/Amsterdam` → `{ 2021… }` hour `14`, minute `32`, second `1`, millisecond `250`.
  - Unambiguous wall `2021-06-11 14:32` → one instant, equal to `Date.UTC(2021, 5, 11, 12, 32)`.
  - Gap: wall `2021-03-28 02:30` → exactly `[Date.parse("2021-03-28T01:00:00Z")]` (the jump, not 01:30Z that moment gives).
  - Gap edges: `02:00` → the jump; `02:59:59.999` → the jump; `01:59:59.999` → that instant itself; `03:00` → that instant itself.
  - Fold: wall `2021-10-31 02:30` → `[Date.parse("2021-10-31T00:30:00Z"), Date.parse("2021-10-31T01:30:00Z")]`.
  - Fold edges: `02:00` → two instants one hour apart; `02:59:59.999` → two; `01:59:59.999` and `03:00` → one.
  - Whole-period examples: `01:30`–`03:30` on the gap day is 30 real minutes; on the fold day it is 3 real hours.
  - `offsetAt(Date.parse("2026-06-11T12:32:01.250Z"))` in `Asia/Kolkata` → `19800000`; in `America/St_Johns` on 2026-01-15 → `-12600000`.
  - `getZone("Mars/Olympus_Mons")` throws `InvalidTimeZoneError`; `getZone` returns the same object for the same name.
  - `localTimeZoneName()` is a string containing `/` or `UTC`.
  - `wallTimeFromParts` maps a `formatToParts` result to `WallTime`.
  - Property with fast-check: for any instant in 1995–2035 and any of 12 zones, `wallTimeAt(t)` round-trips: `instantsForWall(asUtcMs(wallTimeAt(t)))` contains `t`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `src/timezone.ts`.** One cached `Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })` per zone. Read with `format()` parsed by `/^(\d{1,2})\/(\d{1,2})\/(\d+), (\d{2}):(\d{2}):(\d{2})$/` (measured 0.51 µs against 1.39 µs for `formatToParts`); on a non-match fall back to `formatToParts` via `wallTimeFromParts`. `instantsForWall(W)`: offsets at `W − 24h` and `W + 24h`; equal → `[W − o]`; otherwise test `W − oA` against `oA` and `W − oB` against `oB` (both valid → both, ascending; one valid → that one; neither → binary-search the transition between them, return it). Treat a probe offset equal to the other probe as the end of a binary-search step only on an exact match.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Write the oracle test** `tests/timezone-oracle.test.ts`: for every `moment.tz.names()` zone, every transition from 2000 to 2032 (`moment.tz.zone(name).untils`), probe wall times at `T + min(oBefore, oAfter) ± {2h, 1ms, 0, 30min}`, the midpoint, `T + max(...) ± {30min, 1ms, 0, 2h}`. Classify independently by round trip through `moment.tz`: both candidates land → expect two ascending instants; one → that one; none → expect exactly `T`. Also compare `wallTimeAt(t)` with `moment.tz(t, zone)` for 20 random instants and the 7 instants around each transition. Skip a zone for the second half when the two databases disagree in the first. Run: PASS with zero mismatches (the throwaway spike measured 242040 wall checks and 165070 instant checks, all equal).

Suggested commit: `feat: add dependency-free time zone engine on Intl`

### Task 3: Configuration — `src/config.ts`

**Files:** Create `src/config.ts`, tests `tests/config.test.ts`.

**Interfaces:**
- Consumes: Task 1 date functions, `getZone`, `localTimeZoneName`, `InvalidTimeZoneError`.
- Produces:
```ts
interface OpeningHoursInterval { from: string; to: string }
type DaySchedule = OpeningHoursInterval[] | "closed" | "open";
interface BusinessHoursConfig { Monday: DaySchedule; Tuesday: DaySchedule; Wednesday: DaySchedule; Thursday: DaySchedule; Friday: DaySchedule; Saturday: DaySchedule; Sunday: DaySchedule; timeZone?: string; holidays?: readonly string[]; exceptions?: Readonly<Record<string, DaySchedule>> }
interface CompiledPeriod { start: number; end: number }     // minutes from start of day; end may exceed 1440
type CompiledDay = CompiledPeriod[];
interface CompiledSchedule { timeZone: string; week: CompiledDay[] /* index 0 = Monday */; hasOpenWeekday: boolean; hasOvernight: boolean; holidays: Array<{ startDay: number; endDay: number }> /* inclusive, sorted, merged */; exceptions: Map<number, CompiledDay>; lastSpecialDay: number /* -1 when none */ }
class BusinessHoursConfigError extends Error { readonly errors: string[] }
const WEEKDAYS: readonly string[];        // ["Monday" … "Sunday"]
function compileConfig(config: unknown): CompiledSchedule;
function dayScheduleFor(schedule: CompiledSchedule, dayNumber: number): CompiledDay;
```
Exact copy:
- Missing weekday: `Tuesday is missing from configuration. Found "Thuesday": did you mean "Tuesday"?` (second sentence only when an unknown key is within edit distance 2, case-insensitive).
- Bad time: `Monday[1]: "from" must be "HH:MM" with hours 00-23, got "25:00".` and `"to" must be "HH:MM" with hours 00-24`.
- Equal bounds: `Monday[0]: "to" must not equal "from". Use "open" or 00:00 to 24:00 for 24-hour opening.`
- Bad day value: `Monday must be "closed", "open" or an array of { from, to }.`
- Bad zone: `timeZone "Mars/Olympus_Mons" is not a valid IANA time zone.`
- Bad date: `holidays[2]: "2017-02-30" is not a real calendar date.`
- Bad range: `holidays[1]: range ends before it starts, "2018-01-02-2017-12-23".`
- Unrecognised: `holidays[0]: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got "christmas".`
- Near-miss key: `Unknown key "timezone". Did you mean "timeZone"?`
- Message: `Invalid business hours configuration:` then one `  - ` line per error.

- [ ] **Step 1: Write failing tests** `tests/config.test.ts` using `tests/fixtures/hours.json`:
  - The fixture compiles: Monday `[{10:00,13:30},{18:00,22:00}]`, Tuesday `[]`, Sunday three periods, `timeZone "Europe/Amsterdam"`, one holiday `2017-12-11` and one range `2017-12-23…2018-01-02` both inclusive.
  - Overnight: `{from:"18:00",to:"03:00"}` → `[{start:1080,end:1620}]`; `{from:"00:00",to:"24:00"}` and `"open"` → `[{0,1440}]`; `[]` → `[]`.
  - Equal bounds are an error: `{from:"10:00",to:"10:00"}` and `{from:"00:00",to:"00:00"}` both throw the equal-bounds message.
  - Merging: `[{10:00,14:00},{18:00,22:00},{13:00,19:00}]` → `[{600,1320}]`; touching `[{10:00,12:00},{12:00,14:00}]` → `[{600,840}]`; unsorted input is sorted.
  - Day keys: `monday`, `MONDAY`, `"1"` all mean Monday; `"Monday"` and `"monday"` together → error `Monday is defined more than once ("Monday", "monday").`
  - Dates: `2017-12-11`, `2017/12/11`; ranges `2017-12-23-2018-01-02`, `2017/12/23-2018/01/02`, `2017-12-23/2018-01-02`; `2017-12-11-2017-12-11` is one day.
  - Holiday ranges merge: `["2017-12-23-2017-12-25", "2017-12-26", "2017-12-24-2017-12-30"]` → one range `…23…30`.
  - Exceptions: keys must be single dates (`"2017-12-23-2017-12-25"` as a key → error); values validated like weekdays; `dayScheduleFor` returns the exception for an exception day, `[]` for a holiday, the weekday otherwise.
  - Validation table: every message above; all errors collected in one throw (two problems → `errors.length === 2`); `compileConfig(null)`, `(5)`, `([])`, `("x")` → `BusinessHoursConfigError`; `holidays` not an array; `exceptions` not an object; time not a string; interval not an object; missing `to`; `"24:15"`; `"24:00"` as `from`; full-width digits `"１０:００"`.
  - Review Focus 1: `Object.freeze` a deep-frozen config, compile twice → no throw, object unchanged (`structuredClone` comparison).
  - `timeZone` omitted → `localTimeZoneName()`.
  - Unknown harmless keys (`version`, `name`) are ignored.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `src/config.ts`.** Never touch `config` after reading. Weekday lookup: exact name, then case-insensitive full name, then `"1"`-`"7"`.
- [ ] **Step 4: Run** → PASS.

Suggested commit: `feat: validate and compile business hours configuration`

### Task 4: Queries — `src/BusinessHours.ts`

**Files:** Create `src/BusinessHours.ts`, tests `tests/business-hours.test.ts`, `tests/regressions.test.ts`.

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
```ts
type DateInput = Date | number | { valueOf(): number };
interface OpeningPeriod { start: Date; end: Date; from: string; to: string; endsNextDay: boolean }
class BusinessHours {
  constructor(config?: BusinessHoursConfig);
  init(config: BusinessHoursConfig): this;
  get timeZone(): string;
  isOpenNow(now?: DateInput): boolean;      isOpenAt(now: DateInput): boolean;
  isClosedNow(now?: DateInput): boolean;    isClosedAt(now: DateInput): boolean;
  willBeOpenOn(date: DateInput): boolean;
  isOpenTomorrow(now?: DateInput): boolean; isOpenAfterTomorrow(now?: DateInput): boolean;
  nextOpeningDate(includeToday?: boolean, now?: DateInput): Date | null;
  nextOpeningHour(now?: DateInput): Date | null; nextClosingHour(now?: DateInput): Date | null;
  getOpeningPeriods(date: DateInput): OpeningPeriod[];
  isOnHoliday(date?: DateInput): boolean;
  isOnHolidayInDays(days?: number, now?: DateInput): boolean;
}
```
Internal: `toInstant(input: DateInput): number` (throws `TypeError("Invalid date: <value>")` on non-finite), `dayInfo(dayNumber)` memoised in a `Map` capped at 400 entries and cleared by `init`, holding `{ start: number /* local midnight instant */, periods: Array<{ start: number; end: number; from: string; to: string }> }`. Continuous openings are found by walking days in order with a running end: a period whose start is greater than the running end begins a new opening. `nextOpeningHour` is the first such start after `now`; `nextClosingHour` is the running end at the next such break after `now`, or `null` at the search bound. `willBeOpenOn(day)` asks whether any period of `day - 1` or `day` intersects `[max(now, start(day)), start(day + 1))`. Search bound: `Math.max(today, schedule.lastSpecialDay) + 7`; `null` at once when `!hasOpenWeekday && lastSpecialDay < today`.

- [ ] **Step 1: Write failing tests** `tests/business-hours.test.ts`. Use `vi.useFakeTimers({ toFake: ["Date"] })` and `vi.setSystemTime(instant)`; every date an explicit instant (`Date.parse("2017-10-01T16:00:00Z")`). Cover:
  - The v2 scenarios (the 49 live v2 tests' intent): outside/inside hours, closed day, holiday, holiday range, `isOpenTomorrow`, `isOpenAfterTomorrow`, `nextOpeningDate` for each weekday with and without `includeToday`, `nextOpeningHour` for each v2 case, `isOnHoliday` each case, `isOnHolidayInDays` (3, `"3 days"`, `"3"`, `undefined`, `""`).
  - Boundaries: open at exactly `10:00:00.000`, closed at `09:59:59.999`, closed at exactly `13:30:00.000`; `"24:00"` as `to`.
  - `willBeOpenOn(today 08:00)` at Monday 12:30 → `true` (the time of day of the argument is ignored); yesterday → `false`; today at Monday 22:30, after the last period → `false`; tomorrow → `false` (Tuesday closed).
  - Ticking clock: `vi.setSystemTime` then `vi.advanceTimersByTime` in a loop of 5000 steps around `06:00:00.500`; every `nextOpeningDate(true)` is Monday and every `nextOpeningHour()` is Monday 10:00.
  - Holiday forms: last day of a range is a holiday; a one-day range; ISO dates.
  - Overnight: Saturday `18:00`–`03:00` with Sunday `"closed"` is open at Sunday `02:00` and closed at Sunday `03:00:00.000`; `isOpenTomorrow()` on Saturday is `true` and `willBeOpenOn(Sunday)` at Sunday 02:00 is `true` and at Sunday 03:30 is `false`; `nextClosingHour()` on Saturday 23:00 is Sunday 03:00.
  - Continuous openings: every day `"open"` → `nextOpeningHour()` and `nextClosingHour()` are both `null` and `isOpenAt` is true at 1000 random instants; Thursday `18:00`–`02:00` plus Friday `02:00`–`06:00` → `nextClosingHour(Thu 20:00)` is Friday 06:00; Monday `22:00`–`06:00` plus Tuesday `05:00`–`08:00` → `nextOpeningHour(Tue 04:00)` is not Tuesday 05:00; Sunday `21:00`–`24:00` plus Monday `00:00`–`10:00` → `nextClosingHour(Sun 23:00)` is Monday 10:00 (across the week boundary).
  - Exceptions: a date opened specially on a listed holiday is open and `isOnHoliday` stays `true` (membership); an exception `"closed"` makes `isOnHoliday` true; reduced hours on a date; an exception that touches the next day's first period is one opening.
  - `nextClosingHour` while open → today's end; while closed → the end after the next opening.
  - `null`: every day closed → `nextOpeningDate`, `nextOpeningHour`, `nextClosingHour` return `null` promptly (no hang); an exception far in the future is still found.
  - `getOpeningPeriods`: Monday two periods with `from`/`to` strings, `endsNextDay` false; overnight period `endsNextDay` true with `to === "03:00"`; closed day → `[]`.
  - DST in Amsterdam: period `02:00`–`03:30` on 2021-03-28 is open from `01:00:00Z` to `01:30:00Z`; `02:15`–`02:45` that day never opens and `willBeOpenOn` is `false`; `01:30`–`03:30` on 2021-10-31 runs `23:30:00Z`…`02:00:00Z`.
  - The same table for `America/New_York` (2021-03-14, 2021-11-07) and `Australia/Lord_Howe` (2021-10-03 02:00→02:30, 2021-04-04 02:00→01:30).
  - Fall-back consistency in `America/New_York` on 2026-11-01 (02:00 EDT → 01:00 EST): Saturday `20:00`–`01:30` → `isOpenAt("2026-11-01T06:15:00Z")` is `false`, `nextClosingHour("2026-10-31T23:00:00Z")` is `2026-11-01T05:30:00Z`; `01:30`–`03:00` → open from `05:30:00Z` to `08:00:00Z`, so `isOpenAt("2026-11-01T06:10:00Z")` is `true`.
  - Review Focus 4: `Pacific/Chatham` (+12:45) Monday `00:15`–`00:45`: open at `2026-12-13T11:20:00Z` (Monday 00:05? no, closed) and at `2026-12-13T11:40:00Z` (Monday 00:25, open).
  - Review Focus 5: Tokyo vs Los Angeles: at `2026-12-13T15:30:00Z`, Tokyo `isOpenNow()` uses Monday's hours and Los Angeles Sunday's.
  - Review Focus 2: `isOpenAt(new Date(NaN))`, `isOpenAt("2020-01-01")` (string), `isOpenAt({ valueOf: () => NaN })` → `TypeError`; `isOpenAt(momentLike)` with a plain `{ valueOf: () => ms }` works.
  - Review Focus 3: `nextOpeningHour(8.64e15 - 1)` and `nextOpeningHour(-8.64e15 + 1)` do not throw and return a valid `Date` or `null`.
  - Unconfigured: `new BusinessHours().isOpenNow()` throws `/not configured/`; `init` returns `this`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `src/BusinessHours.ts`.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Write `tests/regressions.test.ts`**, one test per row of the design's table 2.2 (1–12), each asserting the fixed behaviour with the value the v2 run produced in its name.
- [ ] **Step 6: Run** → PASS.

Suggested commit: `feat!: rewrite schedule queries on real-time periods`

### Task 5: Display helpers — `src/format.ts`, public entry — `src/index.ts`

**Files:** Create `src/format.ts`, rewrite `src/index.ts`, tests `tests/format.test.ts`, `tests/index.test.ts`.

**Interfaces:**
- Produces (public):
```ts
interface HolidayPeriod { startDate: string; endDate: string }
interface FormatWeeklyHoursOptions { locale?: string; closedLabel?: string }
interface WeekdayHours { weekday: string; closed: boolean; periods: Array<{ from: string; to: string }> }
// on BusinessHours:
getHolidays(from?: DateInput): HolidayPeriod[];
formatWeeklyHours(options?: FormatWeeklyHoursOptions): WeekdayHours[];
export class BusinessHours; export const businessHours: BusinessHours; export default businessHours;
// re-exported types: BusinessHoursConfig, DaySchedule, OpeningHoursInterval, DateInput, OpeningPeriod,
// HolidayPeriod, FormatWeeklyHoursOptions, WeekdayHours, BusinessHoursConfigError
```
- `formatWeeklyHours` formats a time by formatting `Date.UTC(2021, 0, 13, h, m)` with `timeZone: "UTC"`, so it never depends on the business zone; weekday names from `Date.UTC(2021, 0, 4 + i)`.

- [ ] **Step 1: Write failing tests** `tests/format.test.ts`:
  - `formatWeeklyHours()` with the fixture: Monday `[{ from: "10:00", to: "13:30" }, { from: "18:00", to: "22:00" }]`, Tuesday `{ closed: true }`, seven rows Monday first.
  - `locale: "en-US"` → `"10:00 AM"`, `"1:30 PM"`; `"de-DE"` → `"10:00"`, `"13:30"`; `"ja-JP"` → `"10:00"`.
  - Overnight `18:00`–`03:00` prints `"18:00"`–`"03:00"`.
  - `closedLabel: "Geschlossen"` appears for Tuesday.
  - `getHolidays()` with `from` 2017-12-20 → `[{ startDate: "2017-12-23", endDate: "2018-01-02" }]`; with `from` 2017-12-01 → also `2017-12-11`; with `from` 2018-01-02 → still the range; from 2018-01-03 → `[]`.
  - Tests `tests/index.test.ts`: default export is an instance of `BusinessHours` and the same object as the named `businessHours`; `expectTypeOf` checks on every exported type; `businessHours.init(fixture).isOpenNow()` works.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `src/format.ts` and `src/index.ts`.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Verify the built package both ways.** Run `npm run build`, then write `tests/smoke.cjs`: a plain script with `node:assert/strict` and no dependencies that `require`s `./dist/index.cjs`, configures the fixture, and asserts ten behaviours (open, closed, holiday, overnight, next opening, next closing, `null` when never, `getHolidays`, `formatWeeklyHours`, an invalid configuration throwing). It exists so CI can exercise the library on Node 18 and 20 with nothing installed. Run `node tests/smoke.cjs` → exit 0. Then in `node`: `import("./dist/index.mjs").then(m => m.default.init(c))` and `require("./dist/index.cjs").default.init(c)` both answer; `import("business-hours.js")` from inside `example/` resolves through the workspace link. Run `npx publint` → no errors; `npx @arethetypeswrong/cli --pack .` (npx, not a dependency) → no errors.

Suggested commit: `feat: add localised weekly hours and upcoming holidays`

### Task 6: Property tests, coverage, benchmark

**Files:** Create `tests/property.test.ts`, `bench/index.ts`; script `bench`.

**Interfaces:** Consumes Task 4/5 API.

- [ ] **Step 1: Write `tests/property.test.ts`** with fast-check arbitraries for a schedule (1–3 non-overlapping periods per day, some overnight, some closed days) and an instant. Assert for random `now` in 2024–2027 and 6 zones:
  - `isOpenAt(t) === !isClosedAt(t)`;
  - if `nextOpeningHour(now)` is `o` then `o > now`, `isOpenAt(o)`, and `!isOpenAt(o - 1)`;
  - if `nextClosingHour(now)` is `c` then `c > now`, `!isOpenAt(c)`, and `isOpenAt(c - 1)`;
  - `nextClosingHour(now)` is `null` only when `isOpenAt` is true at every instant sampled over the following seven days;
  - `getOpeningPeriods(d)` is sorted and disjoint, and each period's `start`/`end` agree with `isOpenAt` at both boundaries and 1 ms either side;
  - without holidays or exceptions, for any instant `t`, `isOpenAt(t) === isOpenAt(t + 7 × 86400000)` unless a DST transition lies in between;
  - `nextOpeningDate(false)` is `null` or local midnight of a day for which `willBeOpenOn` is true.
- [ ] **Step 2: Run** → PASS (a failure here is a bug in Task 4: fix it there, not in the test).
- [ ] **Step 3: Write `bench/index.ts`** running the same six operations as the v2 benchmark (`isOpenNow(date)`, `isClosedNow(date)`, `willBeOpenOn(date)`, `isOnHoliday(date)`, `nextOpeningDate()`, `nextOpeningHour()`) for 20000 iterations with `process.hrtime.bigint()`. Add script `"bench": "tsx bench/index.ts"`? No new dependency: run with `node --experimental-strip-types bench/index.ts`. Record the numbers next to v2's in the design doc section 2.4.
- [ ] **Step 4: Confirm coverage.** Run `npm run test:coverage`. Expected: 100/100/100/100 on `src`. Lower a threshold only for a line that cannot execute on this platform, with a comment saying why.

Suggested commit: `test: add property-based schedule tests and benchmark`

### Task 7: Example app — `example/`

**Files:** Delete `example/public/manifest.json`, `example/src/registerServiceWorker.js`, `example/src/App.js`, `example/src/App.test.js`, `example/src/index.js`, `example/src/logo.svg`, `example/.gitignore`, `example/src/App.css`, `example/src/index.css`. Create `example/package.json`, `example/index.html`, `example/vite.config.ts`, `example/tsconfig.json`, `example/src/main.tsx`, `example/src/App.tsx`, `example/src/useNow.ts`, `example/src/hours.json`, `example/src/styles.css`, `example/src/App.test.tsx`, `example/README.md`; keep `example/public/favicon.ico`.

**Interfaces:** `example/package.json` depends on `"business-hours.js": "^3.0.0"` (linked by the workspace locally, installed from npm once published), `react`, `react-dom`; dev: `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`; root dev: `jsdom`, `@testing-library/react`. Scripts `dev`, `build`, `preview`, `test`.

- [ ] **Step 1: Write the failing test** `example/src/App.test.tsx` (`// @vitest-environment jsdom`): with fake timers at `2026-12-14T06:00:00Z`, rendering `<App />` shows `CLOSED` and `Mon 14 Dec, 10:00`.
- [ ] **Step 2: Include `example/src/**/*.test.tsx` in `vitest.config.ts`; run** → FAIL.
- [ ] **Step 3: Implement the app.** Function components only. Show browser clock and business clock via `Intl.DateTimeFormat` in `useNow(1000)`, status, next opening and next closing, the `formatWeeklyHours()` table, and `getHolidays()`. `hours.json` demonstrates overnight hours and one exception.
- [ ] **Step 4: Run** → PASS. `npm run build -w example` → exit 0; `npm audit` still `0 vulnerabilities`.
- [ ] **Step 5: Manual check.** `npm run dev -w example`, open the printed URL, confirm status and table change with the time.

Suggested commit: `docs(example): migrate the example from CRA 2 to Vite and React 19`

### Task 8: CI, Dependabot, hooks

**Files:** Create `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/dependabot.yml`, `.husky/pre-commit`, `lint-staged` config in `package.json` (`"*.ts": "eslint --fix"`, `"*.{ts,tsx,json,md,css}": "prettier --write"`), `"prepare": "husky"`.

- [ ] **Step 1: `ci.yml`**: on push to `master` and pull requests. Job `quality` on Node 24: `npm ci`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run test:coverage`, `npm run build`, `npm run build -w example`, `npx publint`, then `actions/upload-artifact` of `dist/` and `tests/smoke.cjs` as `dist`. Job `test`: matrix Node `22, 24, 26`, `npm ci`, `npm test`, `npm run build -w example`. Job `smoke`: matrix Node `18, 20`, needs `quality`, installs nothing: `actions/download-artifact` of `dist` into `dist-artifact`, then `node dist-artifact/tests/smoke.cjs` (the script resolves `../dist/index.cjs` from its own location, so the artifact keeps `dist/` and `tests/` paths). `permissions: contents: read`. `timeout-minutes: 15`.
- [ ] **Step 2: `release.yml`**: on push of tags `v*`. Node 24, `permissions: { contents: write, id-token: write, attestations: write }`, `npm ci`, `npm test`, `npm run build`, `npm publish --provenance --access public`, then `gh release create "$TAG" --generate-release-notes`.
- [ ] **Step 3: `dependabot.yml`**: `npm` in `/` and `github-actions`, weekly, max 5 open PRs each.
- [ ] **Step 4: Validate locally.** Parse all three YAML files with `js-yaml` (already a transitive dependency) → no exception. `git config core.hooksPath` is `.husky/_` after `npm install`; `npx lint-staged --help` exits 0. Re-run the whole `npm run check` → PASS.
- [ ] **Step 5: Note in README** that publishing needs the one-time npm trusted-publisher setup.

Suggested commit: `ci: replace Travis with GitHub Actions, add Dependabot and hooks`

### Task 9: Documentation

**Files:** Rewrite `README.md`; create `CHANGELOG.md`; update the design doc's 2.4 with v3 numbers.

- [ ] **Step 1: `README.md`**: badges (GitHub Actions `ci`, npm version, bundle size, types) pointing at `stefanoTron/business-hours.js`; Features; Requirements (Node 18+, any browser with `Intl`, zero dependencies); Install; Quick start (`new BusinessHours(config)` and the `init` form); Configuration with the full JSON including `holidays`, `exceptions`, overnight; Time zones and DST with the three worked examples; API table for all 15 methods; TypeScript; **Migration from v2** with the 9 breaking changes; Development; License. Demo link → `https://codesandbox.io/s/github/stefanoTron/business-hours.js/tree/master/example`.
- [ ] **Step 2: `CHANGELOG.md`** (Keep a Changelog): `3.0.0` with Added / Changed / Fixed / Removed, then a short `2.0.2` and `1.x` entry.
- [ ] **Step 3: Verify every code block in the README runs.** Extract each ```js/```ts block into a scratch file against `dist/` and execute: no exception, outputs as commented.
- [ ] **Step 4: Check every URL** in README and CHANGELOG with `curl -s -o /dev/null -w "%{http_code}"`: all `200` or `301/302` to a `200`.

Suggested commit: `docs: rewrite README for v3 and add a changelog`

### Task 10: Final verification

- [ ] **Step 1:** `npm run check` (lint, typecheck, format, coverage, build) → PASS.
- [ ] **Step 2:** `npm pack --dry-run --json` → only `dist/**`, `README.md`, `CHANGELOG.md`, `LICENSE`, `package.json`; no `example/`, `tests/`, `docs/`.
- [ ] **Step 3:** `npm audit` at root → `0 vulnerabilities`.
- [ ] **Step 4:** `npm run bench` → record v3 numbers beside v2's; gzip and brotli sizes of `dist/index.mjs` beside v2's "less than 115kB".
- [ ] **Step 5:** `git status`: on `v3-modernization`, `master` untouched (`git diff master --stat` summarises), nothing committed, nothing staged.
- [ ] **Step 6:** Dispatch an independent code review of the whole diff; fix what it finds; re-run Steps 1–5.

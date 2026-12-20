/**
 * Business hours: whether a business is open, and when it next opens or closes.
 *
 * A configured instance answers questions about one schedule in one time zone.
 * The configuration is validated once; every period is then resolved to real
 * time the first time its day is asked about, and remembered.
 */

import {
  compileConfig,
  dayScheduleFor,
  firstDayWithHours,
  isHoliday,
  type BusinessHoursConfig,
  type CompiledSchedule
} from "./config";
import {
  MAX_DAY_NUMBER,
  MINUTES_PER_DAY,
  MIN_DAY_NUMBER,
  MS_PER_DAY,
  dayNumberFrom,
  formatTimeOfDay
} from "./time";
import { getZone, type Zone } from "./timezone";
import { formatWeeklyHours, holidaysFrom } from "./format";
import type {
  FormatWeeklyHoursOptions,
  HolidayPeriod,
  WeekdayHours
} from "./format";

/**
 * Anything that names an instant: a `Date`, a number of milliseconds since the
 * epoch, or an object whose `valueOf()` returns them, such as a moment, a
 * day.js object or a Luxon `DateTime`.
 *
 * @example
 * ```ts
 * // `shop` is the shop of the example of the class.
 * const fromADate = new Date("2026-12-14T10:00:00Z");
 * const fromMilliseconds = Date.parse("2026-12-14T10:00:00Z");
 *
 * // The same instant, named in each of the three ways.
 * shop.isOpenAt(fromADate); // true
 * shop.isOpenAt(fromMilliseconds); // true
 * shop.isOpenAt({ valueOf: () => fromMilliseconds }); // true
 * ```
 */
type DateInput = Date | number | { valueOf(): number };

/**
 * One opening period of a day, as real time.
 *
 * @example
 * ```ts
 * // `shop` is the shop of the example of the class. Its evening opening on a
 * // Friday ends after midnight.
 * shop.getOpeningPeriods(new Date("2026-12-18T10:00:00Z"))[1];
 * // {
 * //   start: 2026-12-18T18:00:00.000Z,
 * //   end: 2026-12-19T00:00:00.000Z,
 * //   from: '19:00',
 * //   to: '01:00',
 * //   endsNextDay: true
 * // }
 * ```
 */
interface OpeningPeriod {
  /** First instant of the period. */
  start: Date;
  /** First instant after the period. */
  end: Date;
  /** Opening time as written in the configuration, "HH:MM". */
  from: string;
  /** Closing time as written in the configuration: "HH:MM", "24:00" at the end of a day. */
  to: string;
  /** Whether the period ends on the following calendar day. */
  endsNextDay: boolean;
}

/** A period resolved to real time. */
interface RealPeriod {
  start: number;
  end: number;
  from: string;
  to: string;
  endsNextDay: boolean;
}

interface DayInfo {
  /** Earliest instant of the day: local midnight, the first time it comes. */
  start: number;
  /**
   * Local midnight the last time it comes. The same instant, unless a clock
   * change brings it round again: by turning the calendar back over it, or by
   * falling back to midnight of the same date.
   */
  lastStart: number;
  /** The periods that start on the day, in order. Empty when it is closed. */
  periods: RealPeriod[];
}

interface Compiled {
  schedule: CompiledSchedule;
  zone: Zone;
  /** Days whose periods have been resolved, at most 400, oldest dropped first. */
  days: Map<number, DayInfo>;
}

// Instants are limited to the years a configuration date may name.
const FIRST_INSTANT = MIN_DAY_NUMBER * MS_PER_DAY;
const LAST_INSTANT = (MAX_DAY_NUMBER + 1) * MS_PER_DAY;
const DAY_CACHE_LIMIT = 400;
const NOT_CONFIGURED =
  "Business hours are not configured. Call init(config), or pass the configuration to new BusinessHours(config).";
const INVALID_DATE =
  "Invalid date: expected a Date, a number of milliseconds, or an object whose valueOf() returns milliseconds.";
const OUT_OF_RANGE =
  "Date out of range: instants must lie within the years 100 to 9999.";

function toInstant(input: DateInput): number {
  const value =
    typeof input === "object" && input !== null
      ? typeof input.valueOf === "function"
        ? input.valueOf()
        : Number.NaN
      : input;
  const instant = typeof value === "number" ? Math.trunc(value) : Number.NaN;
  if (!Number.isFinite(instant)) {
    throw new TypeError(INVALID_DATE);
  }
  if (instant < FIRST_INSTANT || instant >= LAST_INSTANT) {
    throw new TypeError(OUT_OF_RANGE);
  }
  return instant;
}

function dayNumberAt(zone: Zone, instant: number): number {
  const wall = zone.wallTimeAt(instant);
  return dayNumberFrom(wall.year, wall.month, wall.day);
}

function resolveDay(compiled: Compiled, dayNumber: number): DayInfo {
  const cached = compiled.days.get(dayNumber);
  if (cached) {
    return cached;
  }
  const { schedule, zone } = compiled;
  const midnight = dayNumber * MS_PER_DAY;
  const periods: RealPeriod[] = [];
  for (const period of dayScheduleFor(schedule, dayNumber)) {
    const start = zone.instantsForWall(midnight + period.start * 60000)[0]!;
    const end = zone.instantsForWall(midnight + period.end * 60000)[0]!;
    // A period inside the hour a clock change removes has no real time.
    if (end > start) {
      periods.push({
        start,
        end,
        from: formatTimeOfDay(period.start),
        to:
          period.end > MINUTES_PER_DAY
            ? formatTimeOfDay(period.end - MINUTES_PER_DAY)
            : formatTimeOfDay(period.end),
        endsNextDay: period.end > MINUTES_PER_DAY
      });
    }
  }
  const midnights = zone.instantsForWall(midnight);
  const info: DayInfo = {
    start: midnights[0]!,
    lastStart: midnights[midnights.length - 1]!,
    periods
  };
  if (compiled.days.size >= DAY_CACHE_LIMIT) {
    compiled.days.clear();
  }
  compiled.days.set(dayNumber, info);
  return info;
}

/** Whether an instant falls in one of a day's periods. */
function includes(day: DayInfo, instant: number): boolean {
  for (const period of day.periods) {
    if (instant < period.start) {
      return false;
    }
    if (instant < period.end) {
      return true;
    }
  }
  return false;
}

function isOpen(compiled: Compiled, instant: number): boolean {
  const day = dayNumberAt(compiled.zone, instant);
  if (includes(resolveDay(compiled, day), instant)) {
    return true;
  }
  // Only a period that runs past midnight can reach into the next day.
  if (
    compiled.schedule.hasOvernight &&
    includes(resolveDay(compiled, day - 1), instant)
  ) {
    return true;
  }
  // Only a clock change that turns the calendar back over midnight can make
  // the next day's hours begin while this one is still on the sign.
  return includes(resolveDay(compiled, day + 1), instant);
}

/**
 * Last day worth looking at. Past the last holiday or exception the week
 * repeats, and two weeks show every weekday twice: one more time than a clock
 * change can empty.
 */
function searchLimit(schedule: CompiledSchedule, today: number): number {
  return Math.max(today, schedule.lastSpecialDay) + 14;
}

/**
 * Walks the periods in time order, tracking where the current continuous
 * opening ends, and reports the first start or first end strictly after `now`.
 * A stretch of days without hours is jumped over, not walked.
 */
function nextBoundary(
  compiled: Compiled,
  now: number,
  wanted: "start" | "end"
): number | null {
  const today = dayNumberAt(compiled.zone, now);
  const limit = searchLimit(compiled.schedule, today);
  let openUntil = Number.NEGATIVE_INFINITY;
  for (let day = today - 1; day <= limit; day++) {
    const withHours = firstDayWithHours(compiled.schedule, day);
    if (withHours > day) {
      day = withHours - 1;
      continue;
    }
    for (const period of resolveDay(compiled, day).periods) {
      // A start beyond the current opening begins a new one, so the previous
      // one has just ended.
      if (period.start > openUntil) {
        if (wanted === "start" && period.start > now) {
          return period.start;
        }
        if (wanted === "end" && openUntil > now) {
          return openUntil;
        }
      }
      openUntil = Math.max(openUntil, period.end);
    }
  }
  if (wanted !== "end" || openUntil <= now) {
    return null;
  }
  // No further opening began before the horizon, so this one ends at
  // `openUntil` unless the next day continues it, in which case the repeating
  // week never interrupts it.
  const nextDay = resolveDay(compiled, limit + 1).periods[0];
  return nextDay !== undefined && nextDay.start <= openUntil ? null : openUntil;
}

/**
 * Whether the day still has an instant at which the business is open: under
 * the hours of the day, under the small hours of an opening that began the
 * evening before, or in the part of the day that a clock change brought round
 * again. Past days are never open.
 */
function willBeOpenOnDay(
  compiled: Compiled,
  day: number,
  now: number
): boolean {
  const info = resolveDay(compiled, day);
  const after = resolveDay(compiled, day + 1);
  // The day runs from its first midnight to the next day's.
  const from = Math.max(now, info.start);
  const until = after.start;
  if (until > from) {
    const overlaps = (info: DayInfo) =>
      info.periods.some((period) => period.start < until && period.end > from);
    if (
      overlaps(info) ||
      // Only a period that runs past midnight can reach into the next day.
      (compiled.schedule.hasOvernight &&
        overlaps(resolveDay(compiled, day - 1)))
    ) {
      return true;
    }
  }
  // A clock change that turned the calendar back over midnight brings the day
  // round again, until the next day's midnight strikes a second time. No
  // period begins or ends inside that last part, so it is open all through or
  // not at all: its last instant says which.
  return (
    after.lastStart > after.start &&
    day >= dayNumberAt(compiled.zone, now) &&
    after.lastStart > from &&
    dayNumberAt(compiled.zone, after.lastStart - 1) === day &&
    isOpen(compiled, after.lastStart - 1)
  );
}

/**
 * The hours of one business. A configured instance answers questions about
 * one schedule in one time zone. The configuration is validated once; every
 * period is then resolved to real time the first time its day is asked about,
 * and remembered.
 *
 * @example
 * ```ts
 * import { BusinessHours } from "business-hours.js";
 *
 * // A shop in Amsterdam: weekdays from nine to five, and on Friday evening
 * // again from seven until one in the morning. Saturday and Sunday have no
 * // hours of their own, and neither has Christmas Day.
 * const hours = {
 *   Monday: [{ from: "09:00", to: "17:00" }],
 *   Tuesday: [{ from: "09:00", to: "17:00" }],
 *   Wednesday: [{ from: "09:00", to: "17:00" }],
 *   Thursday: [{ from: "09:00", to: "17:00" }],
 *   Friday: [
 *     { from: "09:00", to: "17:00" },
 *     { from: "19:00", to: "01:00" }
 *   ],
 *   Saturday: "closed",
 *   Sunday: "closed",
 *   holidays: ["2026-12-25"],
 *   timeZone: "Europe/Amsterdam"
 * };
 *
 * // The examples of the members, and of the types they answer with, ask this
 * // shop and its hours. Where an example does not name the time, it is ten in
 * // the morning of Monday 14 December 2026.
 * const shop = new BusinessHours(hours);
 *
 * shop.isOpenAt(new Date("2026-12-14T10:00:00Z")); // true
 * ```
 */
class BusinessHours {
  private compiled: Compiled | null = null;

  /**
   * @param config - The hours. Without it, call {@link BusinessHours.init}
   * before asking anything.
   *
   * @example
   * ```ts
   * import { BusinessHours, BusinessHoursConfigError } from "business-hours.js";
   *
   * const shop = new BusinessHours(hours);
   *
   * // Or without hours, for one that is configured later with `init`.
   * const later = new BusinessHours();
   * later.init(hours) === later; // true
   *
   * // A configuration with a problem is refused.
   * try {
   *   new BusinessHours({ ...hours, Monday: [{ from: "9:00", to: "17:00" }] });
   * } catch (error) {
   *   error instanceof BusinessHoursConfigError; // true
   * }
   * ```
   *
   * @throws {BusinessHoursConfigError} When the configuration has a problem.
   * Every problem is listed in `errors`.
   */
  constructor(config?: BusinessHoursConfig) {
    if (config !== undefined) {
      this.init(config);
    }
  }

  /**
   * Validates `config` and makes this instance answer from it.
   *
   * @param config - The hours, which replace any earlier configuration.
   *
   * @example
   * ```ts
   * const warehouse = new BusinessHours();
   * const other = { ...hours, timeZone: "Asia/Kolkata" };
   *
   * // The hours are checked here, and they replace any earlier ones.
   * warehouse.init(other) === warehouse; // true
   * warehouse.timeZone; // 'Asia/Kolkata'
   * ```
   *
   * @throws {BusinessHoursConfigError} When the configuration has a problem.
   * Every problem is listed in `errors`.
   */
  init(config: BusinessHoursConfig): this {
    const schedule = compileConfig(config);
    this.compiled = {
      schedule,
      zone: getZone(schedule.timeZone),
      days: new Map()
    };
    return this;
  }

  /**
   * The IANA zone the hours are written in.
   *
   * @example
   * ```ts
   * shop.timeZone; // 'Europe/Amsterdam'
   * ```
   *
   * @throws {Error} When the instance has no hours yet.
   */
  get timeZone(): string {
    return this.require().schedule.timeZone;
  }

  /**
   * Whether the business is open at the given instant, by default now.
   *
   * @param now - The instant to ask about. Now, when left out.
   *
   * @example
   * ```ts
   * shop.isOpenNow(); // true
   * // At six in the evening the shop is closed.
   * shop.isOpenNow(new Date("2026-12-14T17:00:00Z")); // false
   * ```
   *
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  isOpenNow(now: DateInput = Date.now()): boolean {
    return isOpen(this.require(), toInstant(now));
  }

  /**
   * Whether the business is open at the given instant.
   *
   * @param now - The instant to ask about.
   *
   * @example
   * ```ts
   * shop.isOpenAt(new Date("2026-12-14T10:00:00Z")); // true
   * // Closed at the closing time itself.
   * shop.isOpenAt(new Date("2026-12-14T16:00:00Z")); // false
   * // A number of milliseconds since the epoch names an instant too.
   * shop.isOpenAt(Date.parse("2026-12-14T15:00:00Z")); // true
   * ```
   *
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  isOpenAt(now: DateInput): boolean {
    return isOpen(this.require(), toInstant(now));
  }

  /**
   * The opposite of {@link BusinessHours.isOpenNow}.
   *
   * @param now - The instant to ask about. Now, when left out.
   *
   * @example
   * ```ts
   * shop.isClosedNow(); // false
   * // Half past midnight on Saturday is still inside the evening opening of
   * // Friday, which ends at one.
   * shop.isClosedNow(new Date("2026-12-18T23:30:00Z")); // false
   * // From one in the morning on, Saturday is closed.
   * shop.isClosedNow(new Date("2026-12-19T10:00:00Z")); // true
   * ```
   *
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  isClosedNow(now: DateInput = Date.now()): boolean {
    return !this.isOpenNow(now);
  }

  /**
   * The opposite of {@link BusinessHours.isOpenAt}.
   *
   * @param now - The instant to ask about.
   *
   * @example
   * ```ts
   * // Saturday afternoon, long after the evening opening of Friday ended.
   * shop.isClosedAt(new Date("2026-12-19T10:00:00Z")); // true
   * ```
   *
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  isClosedAt(now: DateInput): boolean {
    return !this.isOpenAt(now);
  }

  /**
   * Whether the business is open at some point of the calendar day that
   * contains `date` in the business zone: the whole day for a future day, the
   * part still to come for today. Past days are never open. The time of day of
   * `date` is ignored.
   *
   * @param date - An instant anywhere in the calendar day to ask about.
   * @param now - The instant that counts as today. Now, when left out.
   *
   * @example
   * ```ts
   * // The day of the date, as seen from now: Monday is open, Sunday is not.
   * shop.willBeOpenOn(new Date("2026-12-14T12:00:00Z")); // true
   * shop.willBeOpenOn(new Date("2026-12-20T12:00:00Z")); // false
   * // Asked at six in the evening, only the rest of Monday counts.
   * shop.willBeOpenOn(
   *   new Date("2026-12-14T12:00:00Z"),
   *   new Date("2026-12-14T17:00:00Z")
   * ); // false
   * ```
   *
   * @throws {TypeError} When `date` or `now` is not a valid instant, or lies
   * outside the years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  willBeOpenOn(date: DateInput, now: DateInput = Date.now()): boolean {
    const compiled = this.require();
    const instant = toInstant(now);
    return willBeOpenOnDay(
      compiled,
      dayNumberAt(compiled.zone, toInstant(date)),
      instant
    );
  }

  /**
   * {@link BusinessHours.willBeOpenOn} for tomorrow.
   *
   * @param now - The instant from which tomorrow is counted. Now, when left
   * out.
   *
   * @example
   * ```ts
   * shop.isOpenTomorrow(); // true
   * // Asked on Christmas Eve, of Christmas Day.
   * shop.isOpenTomorrow(new Date("2026-12-24T10:00:00Z")); // false
   * ```
   *
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  isOpenTomorrow(now: DateInput = Date.now()): boolean {
    return this.isOpenInDays(1, now);
  }

  /**
   * {@link BusinessHours.willBeOpenOn} for the day after tomorrow.
   *
   * @param now - The instant from which the day after tomorrow is counted. Now,
   * when left out.
   *
   * @example
   * ```ts
   * shop.isOpenAfterTomorrow(); // true
   * // Asked on Friday, of Sunday.
   * shop.isOpenAfterTomorrow(new Date("2026-12-18T10:00:00Z")); // false
   * ```
   *
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  isOpenAfterTomorrow(now: DateInput = Date.now()): boolean {
    return this.isOpenInDays(2, now);
  }

  private isOpenInDays(days: number, now: DateInput): boolean {
    const compiled = this.require();
    const instant = toInstant(now);
    return willBeOpenOnDay(
      compiled,
      dayNumberAt(compiled.zone, instant) + days,
      instant
    );
  }

  /**
   * Local midnight, in the business zone, of the next day that
   * {@link BusinessHours.willBeOpenOn} is true for: searching from tomorrow, or
   * from today with `includeToday`. `null` if there is no such day.
   *
   * @param includeToday - Whether today counts, for the part of it still to
   * come. It does not, when left out.
   * @param now - The instant to search from. Now, when left out.
   *
   * @example
   * ```ts
   * // Midnight of the next day with hours, in the zone of the hours.
   * shop.nextOpeningDate(); // 2026-12-14T23:00:00.000Z
   * // With `true`, today counts while part of its day is still to come.
   * shop.nextOpeningDate(true); // 2026-12-13T23:00:00.000Z
   * // Asked on Christmas Eve: Christmas Day is a holiday, and so is the
   * // weekend that follows, so it is Monday the 28th.
   * shop.nextOpeningDate(false, new Date("2026-12-24T10:00:00Z"));
   * // 2026-12-27T23:00:00.000Z
   * ```
   *
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  nextOpeningDate(
    includeToday = false,
    now: DateInput = Date.now()
  ): Date | null {
    const compiled = this.require();
    const instant = toInstant(now);
    const today = dayNumberAt(compiled.zone, instant);
    const limit = searchLimit(compiled.schedule, today);
    for (let day = includeToday ? today : today + 1; day <= limit; day++) {
      if (willBeOpenOnDay(compiled, day, instant)) {
        const { start, lastStart } = resolveDay(compiled, day);
        // A day still to come that has begun once already, because the clock
        // was turned back, is named where it comes round again.
        return new Date(day === today || start > instant ? start : lastStart);
      }
      // The days jumped over have no hours of their own, so only the last of
      // them can be open, in the part of it that a clock change brings round
      // again on the hours of the day the jump lands on.
      day = Math.max(day, firstDayWithHours(compiled.schedule, day) - 2);
    }
    return null;
  }

  /**
   * When the business next opens: the start of the next continuous opening
   * strictly after `now`, even if it is open at `now`. `null` if it never does.
   *
   * @param now - The instant to search from. Now, when left out.
   *
   * @example
   * ```ts
   * // The next opening is strictly after now, even while the shop is open.
   * shop.nextOpeningHour(); // 2026-12-15T08:00:00.000Z
   * // At six on Friday evening, the evening opening comes first.
   * shop.nextOpeningHour(new Date("2026-12-18T17:00:00Z"));
   * // 2026-12-18T18:00:00.000Z
   * ```
   *
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  nextOpeningHour(now: DateInput = Date.now()): Date | null {
    const opening = nextBoundary(this.require(), toInstant(now), "start");
    return opening === null ? null : new Date(opening);
  }

  /**
   * When the business next closes: the end of a continuous opening strictly
   * after `now`. `null` if it never does.
   *
   * @param now - The instant to search from. Now, when left out.
   *
   * @example
   * ```ts
   * shop.nextClosingHour(); // 2026-12-14T16:00:00.000Z
   * // The Friday evening opening ends at one in the morning.
   * shop.nextClosingHour(new Date("2026-12-18T17:00:00Z"));
   * // 2026-12-19T00:00:00.000Z
   * ```
   *
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  nextClosingHour(now: DateInput = Date.now()): Date | null {
    const closing = nextBoundary(this.require(), toInstant(now), "end");
    return closing === null ? null : new Date(closing);
  }

  /**
   * The periods that start on the calendar day containing `date`, after
   * holidays and exceptions. Empty when closed.
   *
   * @param date - An instant anywhere in the calendar day to list.
   *
   * @example
   * ```ts
   * // Friday has two periods, and the second ends after midnight.
   * shop.getOpeningPeriods(new Date("2026-12-18T10:00:00Z"));
   * // [
   * //   {
   * //     start: 2026-12-18T08:00:00.000Z,
   * //     end: 2026-12-18T16:00:00.000Z,
   * //     from: '09:00',
   * //     to: '17:00',
   * //     endsNextDay: false
   * //   },
   * //   {
   * //     start: 2026-12-18T18:00:00.000Z,
   * //     end: 2026-12-19T00:00:00.000Z,
   * //     from: '19:00',
   * //     to: '01:00',
   * //     endsNextDay: true
   * //   }
   * // ]
   * ```
   *
   * @throws {TypeError} When `date` is not a valid instant, or lies outside
   * the years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  getOpeningPeriods(date: DateInput): OpeningPeriod[] {
    const compiled = this.require();
    const day = dayNumberAt(compiled.zone, toInstant(date));
    return resolveDay(compiled, day).periods.map((period) => ({
      start: new Date(period.start),
      end: new Date(period.end),
      from: period.from,
      to: period.to,
      endsNextDay: period.endsNextDay
    }));
  }

  /**
   * The holidays that have not ended by `from`, by default now: the listed
   * holidays and the days closed by an exception, with touching days joined.
   * `from` is read in the zone of the hours.
   *
   * @param from - The instant the holidays must not have ended by. Now, when
   * left out.
   *
   * @example
   * ```ts
   * // The holidays that have not ended by the instant: Christmas Day, the
   * // day before it; none, the day after it.
   * shop.getHolidays(new Date("2026-12-24T00:00:00Z"));
   * // [ { startDate: '2026-12-25', endDate: '2026-12-25' } ]
   * shop.getHolidays(new Date("2026-12-26T00:00:00Z")); // []
   * ```
   *
   * @throws {TypeError} When `from` is not a valid instant, or lies outside
   * the years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  getHolidays(from: DateInput = Date.now()): HolidayPeriod[] {
    const compiled = this.require();
    const fromDay = dayNumberAt(compiled.zone, toInstant(from));
    return holidaysFrom(compiled.schedule, fromDay);
  }

  /**
   * The regular week as text for a person to read, one row per weekday from
   * Monday. Holidays and exceptions belong to dates, so they are not in it.
   *
   * @param options - The locale and the label of a day without hours, as
   * {@link FormatWeeklyHoursOptions}. The locale of the runtime and "Closed",
   * when left out.
   *
   * @example
   * ```ts
   * // In German, with another word for a day without hours.
   * const options = { locale: "de-DE", closedLabel: "geschlossen" };
   * shop.formatWeeklyHours(options)[0];
   * // {
   * //   weekday: 'Montag',
   * //   closed: false,
   * //   periods: [ { from: '09:00', to: '17:00' } ],
   * //   text: '09:00 – 17:00'
   * // }
   * ```
   *
   * @throws {RangeError} When `options.locale` is a language tag the platform
   * cannot read.
   * @throws {Error} When the instance has no hours yet.
   */
  formatWeeklyHours(options: FormatWeeklyHoursOptions = {}): WeekdayHours[] {
    return formatWeeklyHours(this.require().schedule, options);
  }

  /**
   * Whether the calendar day containing `date` is a holiday: listed in
   * `holidays`, or closed by an entry of `exceptions`.
   *
   * @param date - An instant anywhere in the calendar day to ask about. Now,
   * when left out.
   *
   * @example
   * ```ts
   * shop.isOnHoliday(new Date("2026-12-25T10:00:00Z")); // true
   * shop.isOnHoliday(new Date("2026-12-24T10:00:00Z")); // false
   * ```
   *
   * @throws {TypeError} When `date` is not a valid instant, or lies outside
   * the years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  isOnHoliday(date: DateInput = Date.now()): boolean {
    const compiled = this.require();
    return isHoliday(
      compiled.schedule,
      dayNumberAt(compiled.zone, toInstant(date))
    );
  }

  /**
   * {@link BusinessHours.isOnHoliday} for the day `days` from now; negative
   * looks back.
   *
   * @param days - How many days from today that day is. One, when left out.
   * @param now - The instant that counts as today. Now, when left out.
   *
   * @example
   * ```ts
   * // Asked on Christmas Eve, of Christmas Day.
   * shop.isOnHolidayInDays(1, new Date("2026-12-24T10:00:00Z")); // true
   * // A negative number looks back.
   * shop.isOnHolidayInDays(-1, new Date("2026-12-26T10:00:00Z")); // true
   * ```
   *
   * @throws {Error} When `days` is not a whole number.
   * @throws {TypeError} When `now` is not a valid instant, or lies outside the
   * years 100 to 9999.
   * @throws {Error} When the instance has no hours yet.
   */
  isOnHolidayInDays(days = 1, now: DateInput = Date.now()): boolean {
    if (!Number.isInteger(days)) {
      throw new Error("isOnHolidayInDays(:int) only accepts integers.");
    }
    const compiled = this.require();
    const today = dayNumberAt(compiled.zone, toInstant(now));
    return isHoliday(compiled.schedule, today + days);
  }

  private require(): Compiled {
    if (!this.compiled) {
      throw new Error(NOT_CONFIGURED);
    }
    return this.compiled;
  }
}

export { BusinessHours };
export type { DateInput, OpeningPeriod };
export type {
  BusinessHoursConfig,
  DaySchedule,
  OpeningHoursInterval
} from "./config";

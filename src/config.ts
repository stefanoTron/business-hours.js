/**
 * Configuration: the public shape, and its validation into a compiled weekly
 * schedule.
 *
 * Validation reads the configuration and never writes to it. Every problem is
 * collected, so one mistake at a time is not how a caller learns about five.
 */

import {
  MINUTES_PER_DAY,
  dayNumberFrom,
  isValidCivilDate,
  isoWeekday
} from "./time";
import { getZone, localTimeZoneName } from "./timezone";

/**
 * One opening period on a weekday, as wall-clock times "HH:MM".
 *
 * @example
 * ```ts
 * const lunch = { from: "12:00", to: "14:00" };
 * // A `to` earlier than its `from` ends the next day.
 * const evening = { from: "22:00", to: "02:00" };
 *
 * // `hours` is the configuration of the example of the class. One period of
 * // its Friday, as a configuration holds it.
 * hours.Friday[1]; // { from: '19:00', to: '01:00' }
 * ```
 */
interface OpeningHoursInterval {
  /** Opening time, "HH:MM", hours 00 to 23. */
  from: string;
  /** Closing time, "HH:MM", hours 00 to 24. Earlier than `from` means after midnight. */
  to: string;
}

/**
 * The hours of one day: a list of periods, or `"closed"`, or `"open"` for
 * around the clock. An empty list is closed.
 *
 * The type also lets any other string through, so that an imported JSON file
 * type-checks: TypeScript reads `"closed"` in JSON as a plain `string`. The
 * words are checked when the configuration is validated.
 *
 * @example
 * ```ts
 * const week = {
 *   Monday: [{ from: "09:00", to: "17:00" }], // periods of the day
 *   Tuesday: "closed",
 *   Wednesday: "open", // around the clock
 *   Thursday: [] // closed as well
 * };
 *
 * // `hours` is the configuration of the example of the class: `Saturday` is
 * // the word for a day without hours, and `Friday` holds its periods.
 * hours.Saturday; // 'closed'
 * hours.Friday;
 * // [ { from: '09:00', to: '17:00' }, { from: '19:00', to: '01:00' } ]
 * ```
 */
type DaySchedule =
  OpeningHoursInterval[] | "closed" | "open" | (string & Record<never, never>);

/**
 * The hours of a business: its week, its zone, its holidays and the dates
 * with hours of their own. A plain object, as a JSON file holds.
 *
 * @example
 * ```ts
 * import { BusinessHours } from "business-hours.js";
 *
 * const restaurant = new BusinessHours({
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
 *   // The first and the last day of a range are holidays, and so is each day
 *   // in between.
 *   holidays: ["2026-12-25-2026-12-26"],
 *   // A date with hours of its own, which come before holidays and weekdays.
 *   exceptions: { "2026-12-24": [{ from: "09:00", to: "14:00" }] },
 *   timeZone: "Europe/Amsterdam"
 * });
 *
 * // Christmas Eve, a Thursday: open until two.
 * restaurant.isOpenAt(new Date("2026-12-24T12:00:00Z")); // true
 * restaurant.isOpenAt(new Date("2026-12-24T13:00:00Z")); // false
 * ```
 */
interface BusinessHoursConfig {
  Monday: DaySchedule;
  Tuesday: DaySchedule;
  Wednesday: DaySchedule;
  Thursday: DaySchedule;
  Friday: DaySchedule;
  Saturday: DaySchedule;
  Sunday: DaySchedule;
  /** IANA zone the hours are written in. Defaults to the runtime's zone. */
  timeZone?: string;
  /** Days closed all day: "YYYY-MM-DD", or a range "YYYY-MM-DD-YYYY-MM-DD" (both ends inclusive). */
  holidays?: readonly string[];
  /** Hours for single dates, keyed by "YYYY-MM-DD". They win over holidays and weekdays. */
  exceptions?: Readonly<Record<string, DaySchedule>>;
}

/** A period in minutes from the start of its day. `end` may exceed 1440. */
interface CompiledPeriod {
  start: number;
  end: number;
}

type CompiledDay = CompiledPeriod[];

interface DayRange {
  /** First day of the range, inclusive. */
  startDay: number;
  /** Last day of the range, inclusive. */
  endDay: number;
}

interface CompiledSchedule {
  timeZone: string;
  /** Seven days, index 0 Monday. Each is sorted with touching periods merged; empty means closed. */
  week: CompiledDay[];
  /** Whether any weekday has hours. */
  hasOpenWeekday: boolean;
  /** Whether any period, weekday or exception, ends after midnight. */
  hasOvernight: boolean;
  /**
   * Days with no hours: holiday ranges, inclusive, sorted, with overlapping
   * and adjacent ones merged. A day closed by an exception is among them.
   */
  holidays: DayRange[];
  exceptions: Map<number, CompiledDay>;
  /** The days of `exceptions`, in order. */
  exceptionDays: number[];
  /** The last day a holiday or exception mentions; negative infinity when there is none. */
  lastSpecialDay: number;
}

/**
 * The problems of one configuration. The first hundred are kept as written
 * and the rest are counted, so that a long broken array cannot make a message
 * of a hundred megabytes.
 */
class Problems {
  private readonly listed: string[] = [];
  private more = 0;

  add(message: string): void {
    if (this.listed.length < MAX_LISTED) {
      this.listed.push(message);
    } else {
      this.more += 1;
    }
  }

  /** Every problem for the error: the list, then how many more there are. */
  get all(): string[] {
    return this.more === 0
      ? this.listed
      : [...this.listed, `… and ${this.more} more.`];
  }
}

/**
 * Thrown for a configuration with a problem. The message holds every problem,
 * one to a line; {@link BusinessHoursConfigError.errors} holds them as a list.
 *
 * @example
 * ```ts
 * import { BusinessHours, BusinessHoursConfigError } from "business-hours.js";
 *
 * // `hours` is the configuration of the example of the class.
 * const problems = [];
 * try {
 *   new BusinessHours({ ...hours, Monday: [{ from: "9:00", to: "17:00" }] });
 * } catch (error) {
 *   if (error instanceof BusinessHoursConfigError) {
 *     problems.push(...error.errors);
 *   }
 * }
 * problems;
 * // [ 'Monday[0]: "from" must be "HH:MM" with hours 00-23, got "9:00".' ]
 * ```
 */
class BusinessHoursConfigError extends Error {
  /** Every problem found, in the order they were checked; past a hundred, the last line counts the rest. */
  readonly errors: string[];

  constructor(errors: string[]) {
    super(
      `Invalid business hours configuration:\n${errors.map((error) => `  - ${error}`).join("\n")}`
    );
    this.name = "BusinessHoursConfigError";
    this.errors = errors;
  }
}

const WEEKDAYS: readonly string[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

const OPTIONAL_KEYS: readonly string[] = ["timeZone", "holidays", "exceptions"];

// How many problems are listed before the rest are only counted.
const MAX_LISTED = 100;

const FROM_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^(\d{4})([-/])(\d{2})\2(\d{2})$/;
const RANGE =
  /^(\d{4})([-/])(\d{2})\2(\d{2})([-/])(\d{4})([-/])(\d{2})\7(\d{2})$/;
const DATE_OR_RANGE =
  /^(\d{4})([-/])(\d{2})\2(\d{2})(?:([-/])(\d{4})([-/])(\d{2})\7(\d{2}))?$/;

type UntrustedObject = Record<string, unknown>;

function isObject(value: unknown): value is UntrustedObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Whether the value is an object whose own keys can be the entries of a
 * mapping, as a JSON file or a literal makes one, in this realm or another: not
 * a map or a set, whose entries are not keys.
 */
function isMapping(value: unknown): value is UntrustedObject {
  return (
    isObject(value) &&
    Object.prototype.toString.call(value) === "[object Object]"
  );
}

/** Whether the object gives the key a value other than `undefined`. */
function isSet(object: UntrustedObject, key: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(object, key) &&
    object[key] !== undefined
  );
}

/** A value as a person should read it in an error message. */
function describe(value: unknown): string {
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "an array";
  }
  if (!isObject(value)) {
    return String(value);
  }
  // A map, a set, a date, an error.
  const kind = Object.prototype.toString.call(value).slice(8, -1).toLowerCase();
  if (kind === "object") {
    return "an object";
  }
  // "A uint8array": a name that begins with u takes "a", because it is said "you".
  return /^[aeio]/.test(kind) ? `an ${kind}` : `a ${kind}`;
}

function parseTime(value: unknown, field: "from" | "to"): number | null {
  if (typeof value !== "string") {
    return null;
  }
  if (field === "to" && value === "24:00") {
    return MINUTES_PER_DAY;
  }
  const match = FROM_TIME.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function mergePeriods(periods: CompiledPeriod[]): CompiledDay {
  const merged: CompiledPeriod[] = [];
  for (const period of [...periods].sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && period.start <= last.end) {
      last.end = Math.max(last.end, period.end);
    } else {
      merged.push({ start: period.start, end: period.end });
    }
  }
  return merged;
}

function compileDay(
  value: unknown,
  label: string,
  problems: Problems
): CompiledDay {
  if (typeof value === "string") {
    const word = value.toLowerCase();
    if (word === "closed") {
      return [];
    }
    if (word === "open") {
      return [{ start: 0, end: MINUTES_PER_DAY }];
    }
  }
  if (!Array.isArray(value)) {
    problems.add(
      `${label} must be "closed", "open" or an array of { from, to }.`
    );
    return [];
  }
  const periods: CompiledPeriod[] = [];
  // By index, so that a hole in the array is reported and not skipped.
  for (let index = 0; index < value.length; index++) {
    const entry: unknown = value[index];
    const path = `${label}[${index}]`;
    if (!isObject(entry)) {
      problems.add(`${path} must be an object with "from" and "to".`);
      continue;
    }
    const from = parseTime(entry.from, "from");
    const to = parseTime(entry.to, "to");
    if (from === null) {
      problems.add(
        `${path}: "from" must be "HH:MM" with hours 00-23, got ${describe(entry.from)}.`
      );
    }
    if (to === null) {
      problems.add(
        `${path}: "to" must be "HH:MM" with hours 00-24, got ${describe(entry.to)}.`
      );
    }
    if (from === null || to === null) {
      continue;
    }
    if (from === to) {
      problems.add(
        `${path}: "to" must not equal "from". Use "open" or 00:00 to 24:00 for 24-hour opening.`
      );
      continue;
    }
    periods.push({ start: from, end: to < from ? to + MINUTES_PER_DAY : to });
  }
  return mergePeriods(periods);
}

function parseDateParts(
  year: string | undefined,
  month: string | undefined,
  date: string | undefined
): number | null {
  const y = Number(year);
  const m = Number(month);
  const d = Number(date);
  return isValidCivilDate(y, m, d) ? dayNumberFrom(y, m, d) : null;
}

function parseDateOrRange(
  entry: unknown,
  label: string,
  problems: Problems
): DayRange | null {
  if (typeof entry !== "string") {
    problems.add(
      `${label}: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got ${describe(entry)}.`
    );
    return null;
  }
  const match = DATE_OR_RANGE.exec(entry);
  if (!match) {
    problems.add(
      `${label}: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got ${describe(entry)}.`
    );
    return null;
  }
  const separator = match[2];
  const first = `${match[1]}${separator}${match[3]}${separator}${match[4]}`;
  const startDay = parseDateParts(match[1], match[3], match[4]);
  if (startDay === null) {
    problems.add(`${label}: "${first}" is not a real calendar date.`);
    return null;
  }
  if (match[6] === undefined) {
    return { startDay, endDay: startDay };
  }
  const secondSeparator = match[7];
  const second = `${match[6]}${secondSeparator}${match[8]}${secondSeparator}${match[9]}`;
  const endDay = parseDateParts(match[6], match[8], match[9]);
  if (endDay === null) {
    problems.add(`${label}: "${second}" is not a real calendar date.`);
    return null;
  }
  if (endDay < startDay) {
    problems.add(`${label}: range ends before it starts, "${entry}".`);
    return null;
  }
  return { startDay, endDay };
}

function parseExceptionKey(key: string, problems: Problems): number | null {
  const label = `exceptions["${key}"]`;
  const single = DATE.exec(key);
  if (!single) {
    const advice = RANGE.test(key)
      ? "use a single date as the key, not a range."
      : 'expected a date "YYYY-MM-DD".';
    problems.add(`${label}: ${advice}`);
    return null;
  }
  const dayNumber = parseDateParts(single[1], single[3], single[4]);
  if (dayNumber === null) {
    problems.add(`${label}: "${key}" is not a real calendar date.`);
    return null;
  }
  return dayNumber;
}

/** The keys that name a weekday: the exact name, then any spelling of it, then its ISO number. */
function locateWeekday(
  config: UntrustedObject,
  keys: readonly string[],
  name: string,
  isoNumber: number
): string[] {
  const found: string[] = [];
  if (isSet(config, name)) {
    found.push(name);
  }
  const lowerName = name.toLowerCase();
  for (const key of keys) {
    if (key !== name && key.toLowerCase() === lowerName) {
      found.push(key);
    }
  }
  const number = String(isoNumber);
  if (isSet(config, number)) {
    found.push(number);
  }
  return found;
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
      const deletion = previous[j]! + 1;
      const insertion = current[j - 1]! + 1;
      current.push(Math.min(substitution, deletion, insertion));
    }
    previous = current;
  }
  return previous[b.length]!;
}

function mergeRanges(ranges: DayRange[]): DayRange[] {
  const merged: DayRange[] = [];
  for (const range of [...ranges].sort((a, b) => a.startDay - b.startDay)) {
    const last = merged[merged.length - 1];
    if (last && range.startDay <= last.endDay + 1) {
      last.endDay = Math.max(last.endDay, range.endDay);
    } else {
      merged.push({ startDay: range.startDay, endDay: range.endDay });
    }
  }
  return merged;
}

function compileConfig(config: unknown): CompiledSchedule {
  if (!isObject(config)) {
    throw new BusinessHoursConfigError([
      "Configuration must be an object with the seven weekdays."
    ]);
  }
  const problems = new Problems();
  const keys = Object.keys(config);
  const used = new Set<string>();

  const located = WEEKDAYS.map((name, index) =>
    locateWeekday(config, keys, name, index + 1)
  );
  for (const found of located) {
    for (const key of found) {
      used.add(key);
    }
  }

  // A key within two edits of an optional key is a misspelling of it as long
  // as that key is not given as well; then it is extra data. Found before the
  // weekdays are checked, so that no key is hinted at twice.
  const misspelt = new Map<string, string>();
  for (const key of keys) {
    if (used.has(key)) {
      continue;
    }
    const lowerKey = key.toLowerCase();
    const known = OPTIONAL_KEYS.find(
      (name) => name !== key && editDistance(lowerKey, name.toLowerCase()) <= 2
    );
    if (known !== undefined && !isSet(config, known)) {
      misspelt.set(key, known);
    }
  }

  const week = WEEKDAYS.map((name, index): CompiledDay => {
    const found = located[index]!;
    const [only] = found;
    if (only === undefined) {
      // A key close to the weekday's name is worth pointing at; anything
      // else is unrelated data the caller is allowed to carry.
      const nearMiss = keys.find((key) => {
        if (
          used.has(key) ||
          misspelt.has(key) ||
          OPTIONAL_KEYS.some(
            (known) => known.toLowerCase() === key.toLowerCase()
          )
        ) {
          return false;
        }
        // The weekday's own name, present without a value, is no hint.
        const lowerKey = key.toLowerCase();
        return (
          lowerKey !== name.toLowerCase() &&
          editDistance(lowerKey, name.toLowerCase()) <= 2
        );
      });
      const hint =
        nearMiss === undefined
          ? ""
          : ` Found "${nearMiss}": did you mean "${name}"?`;
      problems.add(`${name} is missing from configuration.${hint}`);
      return [];
    }
    if (found.length > 1) {
      const spellings = found.map((key) => `"${key}"`).join(", ");
      problems.add(`${name} is defined more than once (${spellings}).`);
      return [];
    }
    return compileDay(config[only], name, problems);
  });

  let timeZone: string | null = null;
  if (isSet(config, "timeZone")) {
    used.add("timeZone");
    const value = config.timeZone;
    if (typeof value !== "string") {
      problems.add(`timeZone must be a string, got ${describe(value)}.`);
    } else {
      try {
        getZone(value);
        timeZone = value;
      } catch {
        // getZone throws for exactly one reason.
        problems.add(
          `timeZone ${describe(value)} is not a valid IANA time zone.`
        );
      }
    }
  }

  const holidays: DayRange[] = [];
  if (isSet(config, "holidays")) {
    used.add("holidays");
    const value = config.holidays;
    if (!Array.isArray(value)) {
      problems.add(
        `holidays must be an array of dates or date ranges, got ${describe(value)}.`
      );
    } else {
      // By index, so that a hole in the array is reported and not skipped.
      for (let index = 0; index < value.length; index++) {
        const range = parseDateOrRange(
          value[index],
          `holidays[${index}]`,
          problems
        );
        if (range) {
          holidays.push(range);
        }
      }
    }
  }

  const exceptions = new Map<number, CompiledDay>();
  if (isSet(config, "exceptions")) {
    used.add("exceptions");
    const value = config.exceptions;
    if (!isMapping(value)) {
      problems.add(
        `exceptions must be an object mapping dates to hours, got ${describe(value)}.`
      );
    } else {
      const listed = new Map<number, string>();
      for (const key of Object.keys(value).sort()) {
        const dayNumber = parseExceptionKey(key, problems);
        if (dayNumber === null) {
          continue;
        }
        const first = listed.get(dayNumber);
        if (first !== undefined) {
          problems.add(
            `exceptions["${key}"]: the date is already listed as exceptions["${first}"].`
          );
          continue;
        }
        listed.set(dayNumber, key);
        exceptions.set(
          dayNumber,
          compileDay(value[key], `exceptions["${key}"]`, problems)
        );
      }
    }
  }

  for (const [key, known] of misspelt) {
    problems.add(`Unknown key "${key}". Did you mean "${known}"?`);
  }

  const errors = problems.all;
  if (errors.length > 0) {
    throw new BusinessHoursConfigError(errors);
  }

  // A day closed by an exception is a holiday in every answer.
  for (const [dayNumber, day] of exceptions) {
    if (day.length === 0) {
      holidays.push({ startDay: dayNumber, endDay: dayNumber });
    }
  }
  const mergedHolidays = mergeRanges(holidays);
  let lastSpecialDay = Number.NEGATIVE_INFINITY;
  for (const range of mergedHolidays) {
    lastSpecialDay = Math.max(lastSpecialDay, range.endDay);
  }
  for (const dayNumber of exceptions.keys()) {
    lastSpecialDay = Math.max(lastSpecialDay, dayNumber);
  }

  return {
    timeZone: timeZone ?? localTimeZoneName(),
    week,
    hasOpenWeekday: week.some((day) => day.length > 0),
    hasOvernight:
      week.some((day) => day.some((period) => period.end > MINUTES_PER_DAY)) ||
      [...exceptions.values()].some((day) =>
        day.some((period) => period.end > MINUTES_PER_DAY)
      ),
    holidays: mergedHolidays,
    exceptions,
    exceptionDays: [...exceptions.keys()].sort((a, b) => a - b),
    lastSpecialDay
  };
}

/** The holiday range that contains the day, or null when the day is none. */
function holidayRangeAt(
  schedule: CompiledSchedule,
  dayNumber: number
): DayRange | null {
  const ranges = schedule.holidays;
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const range = ranges[middle]!;
    if (dayNumber < range.startDay) {
      high = middle;
    } else if (dayNumber > range.endDay) {
      low = middle + 1;
    } else {
      return range;
    }
  }
  return null;
}

/** Whether the day is listed as a holiday. */
function isHoliday(schedule: CompiledSchedule, dayNumber: number): boolean {
  return holidayRangeAt(schedule, dayNumber) !== null;
}

/** The first of the sorted days that is not before `day`, or undefined. */
function dayAtLeast(days: readonly number[], day: number): number | undefined {
  let low = 0;
  let high = days.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (days[middle]! < day) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return days[low];
}

/**
 * The first day from `day` on that can have hours: a day that is no holiday,
 * a holiday with an exception, or a day after a holiday range. Where no
 * weekday has hours, only an exception can, so it is the next one, or none.
 */
function firstDayWithHours(schedule: CompiledSchedule, day: number): number {
  const exception = dayAtLeast(schedule.exceptionDays, day);
  let candidate = day;
  for (
    let range = holidayRangeAt(schedule, candidate);
    range !== null;
    range = holidayRangeAt(schedule, candidate)
  ) {
    if (exception !== undefined && exception <= range.endDay) {
      return exception;
    }
    candidate = range.endDay + 1;
  }
  if (schedule.hasOpenWeekday) {
    return candidate;
  }
  return exception ?? Number.POSITIVE_INFINITY;
}

/** The periods that start on a day, after its holiday and exception are applied. */
function dayScheduleFor(
  schedule: CompiledSchedule,
  dayNumber: number
): CompiledDay {
  const exception = schedule.exceptions.get(dayNumber);
  if (exception) {
    return exception;
  }
  if (isHoliday(schedule, dayNumber)) {
    return [];
  }
  // A weekday index is always 1 to 7 and the week always has seven entries.
  return schedule.week[isoWeekday(dayNumber) - 1]!;
}

export {
  BusinessHoursConfigError,
  WEEKDAYS,
  compileConfig,
  dayScheduleFor,
  firstDayWithHours,
  isHoliday
};
export type {
  BusinessHoursConfig,
  CompiledDay,
  CompiledPeriod,
  CompiledSchedule,
  DayRange,
  DaySchedule,
  OpeningHoursInterval
};

/**
 * Civil-calendar arithmetic on plain integers.
 *
 * Everything here is pure and allocates nothing on the hot paths, so the
 * library never constructs a `Date` to do schedule math.
 */

const MS_PER_DAY = 86400000;
const MINUTES_PER_DAY = 1440;

/** Earliest year allowed in a configuration date. */
const MIN_YEAR = 100;

/** Latest year allowed in a configuration date. */
const MAX_YEAR = 9999;

interface CivilDate {
  year: number;
  month: number;
  day: number;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(
      `Month must be an integer from 1 to 12, got ${month}.`
    );
  }
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/**
 * Days since 1970-01-01 (negative before it), proleptic Gregorian.
 *
 * Howard Hinnant's `days_from_civil`, which shifts the year to start in
 * March so leap days land at the end instead of in the middle.
 */
function dayNumberFrom(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear =
    Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** The inverse of {@link dayNumberFrom}. */
function civilFromDayNumber(dayNumber: number): CivilDate {
  const z = dayNumber + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365
  );
  const y = yearOfEra + era * 400;
  const dayOfYear =
    dayOfEra -
    (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1;
  const month = shiftedMonth + (shiftedMonth < 10 ? 3 : -9);
  return { year: y + (month <= 2 ? 1 : 0), month, day };
}

/** ISO 8601 weekday of a day number: 1 for Monday through 7 for Sunday. */
function isoWeekday(dayNumber: number): number {
  return ((((dayNumber + 3) % 7) + 7) % 7) + 1;
}

function isValidCivilDate(year: number, month: number, day: number): boolean {
  return (
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    year >= MIN_YEAR &&
    year <= MAX_YEAR &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month)
  );
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

/** Minutes since midnight as "HH:MM"; 1440 is "24:00". */
function formatTimeOfDay(minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MINUTES_PER_DAY) {
    throw new RangeError(
      `Minutes must be an integer from 0 to ${MINUTES_PER_DAY}, got ${minutes}.`
    );
  }
  return `${pad(Math.floor(minutes / 60), 2)}:${pad(minutes % 60, 2)}`;
}

/** A day number as "YYYY-MM-DD". */
function isoDate(dayNumber: number): string {
  const { year, month, day } = civilFromDayNumber(dayNumber);
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

const MIN_DAY_NUMBER = dayNumberFrom(MIN_YEAR, 1, 1);
const MAX_DAY_NUMBER = dayNumberFrom(MAX_YEAR, 12, 31);

export {
  MAX_DAY_NUMBER,
  MAX_YEAR,
  MINUTES_PER_DAY,
  MIN_DAY_NUMBER,
  MIN_YEAR,
  MS_PER_DAY,
  civilFromDayNumber,
  dayNumberFrom,
  daysInMonth,
  formatTimeOfDay,
  isLeapYear,
  isValidCivilDate,
  isoDate,
  isoWeekday
};
export type { CivilDate };

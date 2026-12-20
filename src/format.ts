/**
 * Display: the week as text for a person to read.
 *
 * Weekday names and times come from the platform's own locale data through
 * `Intl`, so the library ships no translation tables. Times are formatted as
 * instants of a UTC day, which never depends on the zone the hours are
 * written in or on the zone of the machine.
 */

import { type CompiledSchedule, WEEKDAYS } from "./config";
import { MINUTES_PER_DAY, MS_PER_DAY, isoDate } from "./time";

/**
 * Days off in a row, as ISO dates.
 *
 * @example
 * ```ts
 * // `shop` is the shop of the example of the class.
 * shop.getHolidays(new Date("2026-12-24T00:00:00Z"));
 * // [ { startDate: '2026-12-25', endDate: '2026-12-25' } ]
 * ```
 */
interface HolidayPeriod {
  /** First day, "YYYY-MM-DD". */
  startDate: string;
  /** Last day, inclusive, "YYYY-MM-DD". */
  endDate: string;
}

/**
 * How {@link BusinessHours.formatWeeklyHours} writes.
 *
 * @example
 * ```ts
 * // `shop` is the shop of the example of the class.
 * const options = { locale: "de-DE", closedLabel: "geschlossen" };
 * shop.formatWeeklyHours(options)[5];
 * // { weekday: 'Samstag', closed: true, periods: [], text: 'geschlossen' }
 * ```
 */
interface FormatWeeklyHoursOptions {
  /**
   * A BCP 47 language tag, or a list of them with the preferred first, as
   * `Intl` takes. Defaults to the locale of the runtime.
   */
  locale?: string | string[];
  /** What `WeekdayHours.text` says for a day without hours. "Closed" by default. */
  closedLabel?: string;
}

/**
 * One weekday of the regular week, ready to print.
 *
 * @example
 * ```ts
 * // `shop` is the shop of the example of the class.
 * shop.formatWeeklyHours({ locale: "de-DE" })[0];
 * // {
 * //   weekday: 'Montag',
 * //   closed: false,
 * //   periods: [ { from: '09:00', to: '17:00' } ],
 * //   text: '09:00 – 17:00'
 * // }
 * ```
 */
interface WeekdayHours {
  /** The weekday's name in the locale. */
  weekday: string;
  /** Whether the day has no hours. */
  closed: boolean;
  /** The day's periods in order. A period that ends at the end of the day has `to` "24:00". */
  periods: Array<{ from: string; to: string }>;
  /** The periods on one line, earliest first; for a closed day, the closed label. */
  text: string;
}

// 4 January 2021 was a Monday; the 13th is the day whose times are formatted.
const FIRST_WEEKDAY = Date.UTC(2021, 0, 4);
const FORMATTED_DAY = Date.UTC(2021, 0, 13);
const DEFAULT_CLOSED_LABEL = "Closed";

interface Formatters {
  weekday: Intl.DateTimeFormat;
  time: Intl.DateTimeFormat;
}

function buildFormatters(locale: string | string[] | undefined): Formatters {
  // A formatter that shows an hour tells which hour cycle the locale uses.
  const asked = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    timeZone: "UTC"
  }).resolvedOptions().hourCycle;
  // A cycle that runs 1 to 24 would print the first hour of a day as 24,
  // which is how this library spells the end of a day.
  const hourCycle = asked === "h24" ? "h23" : asked;
  return {
    weekday: new Intl.DateTimeFormat(locale, {
      weekday: "long",
      timeZone: "UTC"
    }),
    time: new Intl.DateTimeFormat(locale, {
      // Timetables write two-digit hours where the day has twenty-four.
      hour: hourCycle === "h23" ? "2-digit" : "numeric",
      hourCycle,
      minute: "2-digit",
      timeZone: "UTC"
    })
  };
}

/**
 * Building formatters costs microseconds; keep them for the module's life. A
 * caller may pass locale names without end, as from a request header, so past
 * this many the cache starts over.
 */
const built = new Map<string, Formatters>();
const LOCALE_CACHE_LIMIT = 100;

function formattersFor(locale: string | string[] | undefined): Formatters {
  const key = JSON.stringify(locale);
  let formatters = built.get(key);
  if (formatters === undefined) {
    formatters = buildFormatters(locale);
    if (built.size >= LOCALE_CACHE_LIMIT) {
      built.clear();
    }
    built.set(key, formatters);
  }
  return formatters;
}

function formatMinutes(minutes: number, time: Intl.DateTimeFormat): string {
  return minutes === MINUTES_PER_DAY
    ? "24:00"
    : time.format(FORMATTED_DAY + (minutes % MINUTES_PER_DAY) * 60000);
}

function formatWeeklyHours(
  schedule: CompiledSchedule,
  options: FormatWeeklyHoursOptions = {}
): WeekdayHours[] {
  const { weekday, time } = formattersFor(options.locale);
  const closedLabel =
    typeof options.closedLabel === "string"
      ? options.closedLabel
      : DEFAULT_CLOSED_LABEL;
  return WEEKDAYS.map((_name, index) => {
    const periods = schedule.week[index]!.map((period) => ({
      from: formatMinutes(period.start, time),
      to: formatMinutes(period.end, time)
    }));
    return {
      weekday: weekday.format(FIRST_WEEKDAY + index * MS_PER_DAY),
      closed: periods.length === 0,
      periods,
      text:
        periods.length === 0
          ? closedLabel
          : periods.map((period) => `${period.from} – ${period.to}`).join(", ")
    };
  });
}

/** The holiday periods that end on or after a day, as ISO dates. */
function holidaysFrom(
  schedule: CompiledSchedule,
  fromDay: number
): HolidayPeriod[] {
  return schedule.holidays
    .filter((range) => range.endDay >= fromDay)
    .map((range) => ({
      startDate: isoDate(range.startDay),
      endDate: isoDate(range.endDay)
    }));
}

export { formatWeeklyHours, holidaysFrom };
export type { FormatWeeklyHoursOptions, HolidayPeriod, WeekdayHours };

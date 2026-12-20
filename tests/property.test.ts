import fc from "fast-check";
import moment from "moment-timezone";
import { describe, expect, it, vi } from "vitest";
import {
  BusinessHours,
  type BusinessHoursConfig,
  type DaySchedule
} from "../src/BusinessHours";

/**
 * Whole schedules are generated at random and asked questions whose answers
 * must hold for any schedule. Nothing here repeats a case the example-based
 * tests already cover; a failure names a schedule nobody thought to write.
 *
 * The range 2024 to 2027 is read through seven zones, which between them have
 * every kind of clock change: whole hours, half hours, the half-hour change
 * of Lord Howe, quarter-hour offsets, and zones without any change.
 */

// FAST_CHECK_RUNS=20 looks twenty times harder than the default run.
const RUNS = Number(process.env.FAST_CHECK_RUNS ?? 1);
const runs = (count: number) => Math.round(count * RUNS);

const DAY = 86400000;
const MINUTE = 60000;
const FIRST_DAY = Date.UTC(2024, 0, 1);
const LAST_DAY = Date.UTC(2027, 11, 31);
const ZONES = [
  "UTC",
  "Europe/Amsterdam",
  "America/New_York",
  "America/St_Johns",
  "Asia/Kolkata",
  "Australia/Lord_Howe",
  "Pacific/Chatham"
] as const;
const NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
] as const;

type Week = Record<(typeof NAMES)[number], DaySchedule>;

interface Generated {
  week: Week;
  zone: (typeof ZONES)[number];
  holidays: string[];
  exceptions: Record<string, DaySchedule>;
}

const pad = (value: number) => String(value).padStart(2, "0");
const hhmm = (minutes: number) =>
  `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
const isoDate = (instant: number) =>
  new Date(instant).toISOString().slice(0, 10);
const daysInRange = Math.floor((LAST_DAY - FIRST_DAY) / DAY);

/** A period with two different ends, so that it has a length; "24:00" only as `to`. */
const period = fc
  .record({ from: fc.nat({ max: 1439 }), to: fc.nat({ max: 1440 }) })
  .filter(({ from, to }) => from !== to)
  .map(({ from, to }) => ({
    from: hhmm(from),
    to: to === 1440 ? "24:00" : hhmm(to)
  }));

const daySchedule: fc.Arbitrary<DaySchedule> = fc.oneof(
  fc.constant("closed"),
  fc.constant("open"),
  fc.array(period, { minLength: 1, maxLength: 3 })
);

const week: fc.Arbitrary<Week> = fc.record({
  Monday: daySchedule,
  Tuesday: daySchedule,
  Wednesday: daySchedule,
  Thursday: daySchedule,
  Friday: daySchedule,
  Saturday: daySchedule,
  Sunday: daySchedule
});

const dayIndex = fc.integer({ min: 0, max: daysInRange });
const separator = fc.constantFrom("-", "/");

/** One day of the range, in either date spelling. */
const date = fc
  .tuple(dayIndex, separator)
  .map(([index, sep]) => isoDate(FIRST_DAY + index * DAY).replaceAll("-", sep));

/** Up to three weeks of days, in either spelling; one-day ranges included. */
const dateRange = fc
  .tuple(dayIndex, fc.nat({ max: 20 }), separator)
  .map(([start, length, sep]) => {
    const end = Math.min(start + length, daysInRange);
    return [FIRST_DAY + start * DAY, FIRST_DAY + end * DAY]
      .map((instant) => isoDate(instant).replaceAll("-", sep))
      .join(sep);
  });

const exceptions = fc
  .array(fc.tuple(dayIndex, daySchedule), { maxLength: 2 })
  .map((entries) =>
    Object.fromEntries(
      entries.map(([index, schedule]) => [
        isoDate(FIRST_DAY + index * DAY),
        schedule
      ])
    )
  );

const generated: fc.Arbitrary<Generated> = fc.record({
  week,
  zone: fc.constantFrom(...ZONES),
  holidays: fc.array(fc.oneof(date, dateRange), { maxLength: 3 }),
  exceptions
});

/** The week alone, in a zone: nothing that belongs to a date. */
const plain = fc.record({ week, zone: fc.constantFrom(...ZONES) });

const instant = fc.integer({ min: FIRST_DAY, max: LAST_DAY });

function toConfig(generated: Generated): BusinessHoursConfig {
  return {
    ...generated.week,
    timeZone: generated.zone,
    holidays: generated.holidays,
    exceptions: generated.exceptions
  };
}

function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

/** Whether a `holidays` entry covers an ISO date; a range includes both ends. */
function covers(entry: string, date: string): boolean {
  const normalised = entry.replaceAll("/", "-");
  return normalised.length === 10
    ? normalised === date
    : normalised.slice(0, 10) <= date && date <= normalised.slice(11);
}

/**
 * The hours read straight off the page, by wall clock, for a day on which the
 * clocks do not change: the date's exception, else its holiday, else its
 * weekday; and the day before, for hours that run past midnight.
 */
function wallClockIsOpen(
  config: BusinessHoursConfig,
  zone: string,
  instant: number
): boolean {
  const wall = moment.tz(instant, zone);
  for (const daysAgo of [0, 1]) {
    const day = wall.clone().startOf("day").subtract(daysAgo, "day");
    const date = day.format("YYYY-MM-DD");
    const listed = config.holidays?.some((entry) => covers(entry, date));
    const given =
      config.exceptions?.[date] ??
      (listed ? "closed" : config[NAMES[day.isoWeekday() - 1]!]);
    // The generator only writes the two words; any other day is a list.
    const list =
      typeof given === "string"
        ? given === "open"
          ? [{ from: "00:00", to: "24:00" }]
          : []
        : given;
    const minutes = (instant - day.valueOf()) / MINUTE;
    for (const { from, to } of list) {
      const start = minutesOf(from);
      const end = to === "24:00" ? 1440 : minutesOf(to);
      if (start <= minutes && minutes < (end < start ? end + 1440 : end)) {
        return true;
      }
    }
  }
  return false;
}

/** Whether the clocks stay put from yesterday's midnight to tomorrow's. */
function steadyClock(zone: string, instant: number): boolean {
  const midnight = moment.tz(instant, zone).startOf("day");
  const offset = moment.tz(instant, zone).utcOffset();
  return [
    midnight.clone().subtract(1, "day"),
    midnight,
    midnight.clone().add(1, "day")
  ].every((probe) => probe.utcOffset() === offset);
}

/** Noon of a date in a zone. */
function noonOf(date: string, zone: string): number {
  return moment.tz(`${date} 12:00`, zone).valueOf();
}

/** Clock changes of a zone after one instant and up to another. */
function changesBetween(zone: string, from: number, until: number): number {
  return (
    moment.tz.zone(zone)?.untils.filter((t) => t > from && t <= until).length ??
    0
  );
}

/**
 * Reads the business minute by minute after `now` and reports the first
 * instant at which it is open after being closed, and the first at which it
 * is closed after being open. Every edge of every period falls on a whole
 * minute, so no change can hide between two readings.
 */
function firstChanges(
  business: BusinessHours,
  now: number,
  days: number
): { opens: number | null; closes: number | null } {
  let opens: number | null = null;
  let closes: number | null = null;
  let wasOpen = business.isOpenAt(now);
  const first = Math.floor(now / MINUTE) * MINUTE + MINUTE;
  for (let t = first; t <= now + days * DAY; t += MINUTE) {
    const open = business.isOpenAt(t);
    if (open !== wasOpen) {
      if (open) {
        opens ??= t;
      } else {
        closes ??= t;
      }
      wasOpen = open;
      if (opens !== null && closes !== null) {
        break;
      }
    }
  }
  return { opens, closes };
}

vi.setConfig({ testTimeout: 120000 });

describe("on a schedule chosen at random", () => {
  it("open and closed are each other's opposite", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const business = new BusinessHours(toConfig(generated));
        expect(business.isClosedAt(now)).toBe(!business.isOpenAt(now));
        expect(business.isClosedNow(now)).toBe(!business.isOpenNow(now));
      }),
      { numRuns: runs(400) }
    );
  });

  it("agrees with the hours read by wall clock on a day the clocks do not change", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        fc.pre(steadyClock(generated.zone, now));
        const config = toConfig(generated);
        expect(new BusinessHours(config).isOpenAt(now)).toBe(
          wallClockIsOpen(config, generated.zone, now)
        );
      }),
      { numRuns: runs(600) }
    );
  });

  it("names as next opening and closing the first changes after now", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const business = new BusinessHours(toConfig(generated));
        const { opens, closes } = firstChanges(business, now, 8);
        const opening = business.nextOpeningHour(now)?.getTime() ?? null;
        const closing = business.nextClosingHour(now)?.getTime() ?? null;
        if (opens !== null) {
          expect(opening).toBe(opens);
        }
        if (closes !== null) {
          expect(closing).toBe(closes);
        }
        // With none in the eight days read, the answer is none, or later.
        if (opens === null) {
          expect(opening === null || opening > now + 8 * DAY).toBe(true);
        }
        if (closes === null) {
          expect(closing === null || closing > now + 8 * DAY).toBe(true);
        }
      }),
      { numRuns: runs(120) }
    );
  });

  it("a next opening is open, and closed the instant before", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const business = new BusinessHours(toConfig(generated));
        const opening = business.nextOpeningHour(now);
        if (opening !== null) {
          expect(opening.getTime()).toBeGreaterThan(now);
          expect(business.isOpenAt(opening)).toBe(true);
          expect(business.isOpenAt(opening.getTime() - 1)).toBe(false);
        }
      }),
      { numRuns: runs(300) }
    );
  });

  it("a next closing is closed, and open the instant before", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const business = new BusinessHours(toConfig(generated));
        const closing = business.nextClosingHour(now);
        if (closing !== null) {
          expect(closing.getTime()).toBeGreaterThan(now);
          expect(business.isOpenAt(closing)).toBe(false);
          expect(business.isOpenAt(closing.getTime() - 1)).toBe(true);
        }
      }),
      { numRuns: runs(300) }
    );
  });

  it("opening and closing answers fit the state now", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const business = new BusinessHours(toConfig(generated));
        const opening = business.nextOpeningHour(now);
        const closing = business.nextClosingHour(now);
        if (business.isOpenAt(now)) {
          // What is open now closes before anything can open again, unless
          // it never closes: then the eight days after show no closing.
          if (closing === null) {
            expect(firstChanges(business, now, 8).closes).toBeNull();
          } else if (opening !== null) {
            expect(opening.getTime()).toBeGreaterThan(closing.getTime());
          }
        } else if (opening !== null && closing !== null) {
          // Nothing closes before the next opening, and the same closing
          // follows it.
          expect(closing.getTime()).toBeGreaterThan(opening.getTime());
          expect(business.nextClosingHour(opening)).toEqual(closing);
        }
      }),
      { numRuns: runs(300) }
    );
  });

  it("says a plain week never closes exactly when it has no closing in it", () => {
    fc.assert(
      fc.property(plain, instant, (plain, now) => {
        const business = new BusinessHours({
          ...plain.week,
          timeZone: plain.zone
        });
        const { closes } = firstChanges(business, now, 8);
        // In a repeating week a closing comes at least every seven days and
        // an hour, so eight days show one if the week has any.
        expect(business.nextClosingHour(now) === null).toBe(closes === null);
      }),
      { numRuns: runs(120) }
    );
  });

  it("gives each day periods that are in order and apart, and answer isOpenAt at their edges", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const business = new BusinessHours(toConfig(generated));
        const zone = generated.zone;
        const today = moment.tz(now, zone).format("YYYY-MM-DD");
        const noon = noonOf(today, zone);
        // The edges probed below are those of yesterday, today and tomorrow,
        // so they lie from yesterday to the day after tomorrow; only a period
        // that starts at most one day earlier can reach there: five days in all.
        const days = [-2, -1, 0, 1, 2].map((offset) =>
          business.getOpeningPeriods(noon + offset * DAY)
        );
        const probed = days.slice(1, 4);
        const edges: number[] = [now];
        // Away from a clock change the labels are the wall clock of the instants,
        // except for the end of a day, which is written 24:00. The probed
        // periods run from the midnight before yesterday to the day after
        // tomorrow, and a missing time moves to the instant of the jump.
        const steady =
          changesBetween(zone, noon - 2 * DAY, noon + 3 * DAY) === 0;
        for (const periods of probed) {
          periods.forEach((period, index) => {
            const start = period.start.getTime();
            const end = period.end.getTime();
            expect(end).toBeGreaterThan(start);
            // Merged, a day's hours can run from its first minute to the
            // last of the next day; the night the clocks fall back adds an hour.
            expect(end - start).toBeLessThan(49 * 3600000);
            // Past the following midnight, which is not always 24 hours later.
            expect(period.endsNextDay).toBe(
              end >
                moment.tz(start, zone).startOf("day").add(1, "day").valueOf()
            );
            if (steady) {
              expect(period.from).toBe(moment.tz(start, zone).format("HH:mm"));
              expect(period.to).toBe(
                period.to === "24:00"
                  ? "24:00"
                  : moment.tz(end, zone).format("HH:mm")
              );
            }
            if (index > 0) {
              expect(start).toBeGreaterThanOrEqual(
                periods[index - 1]!.end.getTime()
              );
            }
            edges.push(start - 1, start, end - 1, end);
          });
        }
        const covered = (t: number) =>
          days.some((periods) =>
            periods.some(
              (period) =>
                period.start.getTime() <= t && t < period.end.getTime()
            )
          );
        for (const t of edges) {
          expect(business.isOpenAt(t)).toBe(covered(t));
        }
      }),
      { numRuns: runs(150) }
    );
  });

  it("reads the periods of a date the same at any time of that date", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const business = new BusinessHours(toConfig(generated));
        const zone = generated.zone;
        const date = moment.tz(now, zone).format("YYYY-MM-DD");
        expect(
          business.getOpeningPeriods(moment.tz(`${date} 03:00`, zone))
        ).toEqual(business.getOpeningPeriods(moment.tz(`${date} 21:00`, zone)));
      }),
      { numRuns: runs(100) }
    );
  });

  it("repeats the week every seven days where no clock change lies between", () => {
    fc.assert(
      fc.property(plain, instant, (plain, now) => {
        // Not in the day before either: on the night the clocks fall back a
        // period ends the first time its closing time comes round.
        fc.pre(changesBetween(plain.zone, now - DAY, now + 7 * DAY) === 0);
        const business = new BusinessHours({
          ...plain.week,
          timeZone: plain.zone
        });
        expect(business.isOpenAt(now + 7 * DAY)).toBe(business.isOpenAt(now));
      }),
      { numRuns: runs(300) }
    );
  });

  it("names as next opening date the first day that will be open, at its midnight", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const business = new BusinessHours(toConfig(generated));
        const next = business.nextOpeningDate(false, now);
        if (next !== null) {
          expect(next.getTime()).toBeGreaterThan(now);
          expect(business.willBeOpenOn(next, now)).toBe(true);
          // Tomorrow, or the first later day: no open day is skipped.
          const dayOf = (value: number) =>
            moment.tz(value, generated.zone).format("YYYY-MM-DD");
          const tomorrow = moment.tz(now, generated.zone).add(1, "day");
          if (dayOf(next.getTime()) !== tomorrow.format("YYYY-MM-DD")) {
            expect(
              business.willBeOpenOn(next.getTime() - 12 * 3600000, now)
            ).toBe(false);
          }
          expect(moment.tz(next, generated.zone).format("HH:mm")).toBe("00:00");
        }
      }),
      { numRuns: runs(300) }
    );
  });

  it("answers the same from two instances, whatever the order of questions", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const config = toConfig(generated);
        const first = new BusinessHours(config);
        const second = new BusinessHours(config);
        const answers = (business: BusinessHours) => [
          business.isOpenAt(now),
          business.willBeOpenOn(now + 3 * DAY, now),
          business.nextOpeningDate(true, now),
          business.nextOpeningHour(now),
          business.nextClosingHour(now),
          business.getOpeningPeriods(now + DAY),
          business.isOnHoliday(now + 5 * DAY),
          business.getHolidays(now)
        ];
        // Warm one instance through a different door first.
        first.nextClosingHour(now - 2 * DAY);
        second.isOpenAt(now + 30 * DAY);
        expect(answers(first)).toEqual(answers(second));
      }),
      { numRuns: runs(200) }
    );
  });

  it("leaves the configuration as it was given", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const config = toConfig(generated);
        const before = JSON.stringify(config);
        const business = new BusinessHours(config);
        business.isOpenAt(now);
        business.nextOpeningHour(now);
        business.nextClosingHour(now);
        business.getOpeningPeriods(now);
        business.getHolidays(now);
        business.formatWeeklyHours({ locale: "en-GB" });
        expect(JSON.stringify(config)).toBe(before);
      }),
      { numRuns: runs(100) }
    );
  });

  it("calls a holiday exactly the days that are holidays", () => {
    fc.assert(
      fc.property(generated, instant, (generated, now) => {
        const business = new BusinessHours(toConfig(generated));
        const zone = generated.zone;
        // Long before the range, so that every holiday period is still ahead.
        const periods = business.getHolidays(Date.UTC(2000, 0, 1));
        const listed = (date: string) =>
          periods.some(
            (period) => period.startDate <= date && date <= period.endDate
          );
        for (let offset = -3; offset <= 3; offset++) {
          const date = moment
            .tz(now, zone)
            .add(offset, "days")
            .format("YYYY-MM-DD");
          expect(business.isOnHoliday(noonOf(date, zone))).toBe(listed(date));
        }
        // The periods are in order, with a day between one and the next.
        periods.forEach((period, index) => {
          if (index > 0) {
            expect(period.startDate > periods[index - 1]!.endDate).toBe(true);
          }
          expect(period.startDate <= period.endDate).toBe(true);
        });
      }),
      { numRuns: runs(200) }
    );
  });

  it("counts every listed holiday, and every day closed by an exception, as a holiday", () => {
    fc.assert(
      fc.property(generated, (generated) => {
        const business = new BusinessHours(toConfig(generated));
        const zone = generated.zone;
        const firstOf = (entry: string) =>
          entry.replaceAll("/", "-").slice(0, 10);
        for (const entry of generated.holidays) {
          expect(business.isOnHoliday(noonOf(firstOf(entry), zone))).toBe(true);
        }
        for (const [date, schedule] of Object.entries(generated.exceptions)) {
          // Closed by the exception, or a listed holiday whatever the hours.
          const closed =
            schedule === "closed" ||
            (Array.isArray(schedule) && schedule.length === 0);
          expect(business.isOnHoliday(noonOf(date, zone))).toBe(
            closed || generated.holidays.some((entry) => covers(entry, date))
          );
        }
      }),
      { numRuns: runs(200) }
    );
  });
});

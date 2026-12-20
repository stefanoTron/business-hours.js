import moment from "moment-timezone";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BusinessHours,
  type BusinessHoursConfig,
  type DaySchedule
} from "../src/BusinessHours";
import { BusinessHoursConfigError, WEEKDAYS } from "../src/config";
import fixture from "./fixtures/hours.json";

/**
 * One test per defect reproduced in business-hours.js 2.0.2. Each name says
 * what v2 did, so a failure reads as "this old bug is back".
 */

const TZ = "Europe/Amsterdam";

function at(wall: string, zone = TZ): number {
  return moment.tz(wall, zone).valueOf();
}

/** Open 09:00 to 17:00 every day, in UTC, to depart from. */
function everyday(
  overrides: Partial<BusinessHoursConfig> = {}
): BusinessHoursConfig {
  const open = [{ from: "09:00", to: "17:00" }];
  return {
    ...Object.fromEntries(WEEKDAYS.map((name) => [name, open])),
    timeZone: "UTC",
    ...overrides
  } as BusinessHoursConfig;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at("2026-12-14 12:00"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("v2 answered closed at the exact opening instant", () => {
  it("is open at 10:00:00.000", () => {
    const hours = new BusinessHours(fixture);
    expect(hours.isOpenAt(at("2017-10-02 10:00:00.000"))).toBe(true);
    expect(hours.isOpenAt(at("2017-10-02 09:59:59.999"))).toBe(false);
  });
});

describe("v2 answered false for today when the time asked about was earlier than now", () => {
  it("counts the rest of today", () => {
    vi.setSystemTime(at("2017-10-02 12:30"));
    const hours = new BusinessHours(fixture);
    expect(hours.willBeOpenOn(at("2017-10-02 08:00"))).toBe(true);
    expect(hours.willBeOpenOn(at("2017-10-02 12:00"))).toBe(true);
  });
});

describe("v2 skipped today in about 0.07% of calls as the clock ticked", () => {
  it("keeps today as the next opening across 5000 milliseconds", () => {
    vi.setSystemTime(at("2017-10-02 05:59:58"));
    const hours = new BusinessHours(fixture);
    const monday = new Date(at("2017-10-02 00:00"));
    const opening = new Date(at("2017-10-02 10:00"));
    for (let step = 0; step < 5000; step++) {
      vi.advanceTimersByTime(1);
      expect(hours.nextOpeningDate(true)).toEqual(monday);
      expect(hours.nextOpeningHour()).toEqual(opening);
    }
  });
});

describe("v2 left the last day out of a holiday range", () => {
  it("closes on 2018-01-02, the last day of 2017-12-23 to 2018-01-02", () => {
    const hours = new BusinessHours(
      everyday({ holidays: ["2017/12/23-2018/01/02"] })
    );
    expect(hours.isOnHoliday(Date.parse("2018-01-02T12:00:00Z"))).toBe(true);
    expect(hours.isOpenAt(Date.parse("2018-01-02T12:00:00Z"))).toBe(false);
    expect(hours.isOpenAt(Date.parse("2018-01-03T12:00:00Z"))).toBe(true);
  });
});

describe("v2 never matched a one-day holiday range", () => {
  it("closes on the single day of 2017/12/11-2017/12/11", () => {
    const hours = new BusinessHours(
      everyday({ holidays: ["2017/12/11-2017/12/11"] })
    );
    expect(hours.isOpenAt(Date.parse("2017-12-11T12:00:00Z"))).toBe(false);
    expect(hours.isOpenAt(Date.parse("2017-12-12T12:00:00Z"))).toBe(true);
  });
});

describe("v2 silently ignored ISO dates", () => {
  it("closes on 2017-12-11 written as ISO", () => {
    const hours = new BusinessHours(everyday({ holidays: ["2017-12-11"] }));
    expect(hours.isOpenAt(Date.parse("2017-12-11T12:00:00Z"))).toBe(false);
    expect(hours.isOpenAt(Date.parse("2017-12-12T12:00:00Z"))).toBe(true);
  });
});

describe("v2 placed holiday ranges in the machine's time zone, not the business's", () => {
  it.each([
    "America/Los_Angeles",
    "UTC",
    "Europe/Luxembourg",
    "Asia/Tokyo",
    "Pacific/Kiritimati"
  ])(
    "closes the whole range for a Tokyo business on a machine set to %s",
    (machineZone) => {
      vi.stubEnv("TZ", machineZone);
      expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(
        machineZone
      );
      const hours = new BusinessHours(
        everyday({
          timeZone: "Asia/Tokyo",
          holidays: ["2017/12/10-2017/12/12"]
        })
      );
      const december = [9, 10, 11, 12, 13].map((day) =>
        at(`2017-12-${String(day).padStart(2, "0")} 12:00`, "Asia/Tokyo")
      );
      expect(december.map((instant) => hours.isOnHoliday(instant))).toEqual([
        false,
        true,
        true,
        true,
        false
      ]);
      expect(december.map((instant) => hours.isOpenAt(instant))).toEqual([
        true,
        false,
        false,
        false,
        true
      ]);
      // The first hour of the first day, where a machine west of Tokyo went wrong.
      expect(hours.isOpenAt(at("2017-12-10 01:00", "Asia/Tokyo"))).toBe(false);
    }
  );
});

describe("v2 accepted impossible times, and only ever looked at the first interval", () => {
  it("rejects 25:00 to 99:99 with both problems", () => {
    let caught: unknown;
    try {
      new BusinessHours({
        ...fixture,
        Monday: [{ from: "25:00", to: "99:99" }]
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BusinessHoursConfigError);
    expect((caught as BusinessHoursConfigError).errors).toEqual([
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "25:00".`,
      `Monday[0]: "to" must be "HH:MM" with hours 00-24, got "99:99".`
    ]);
  });

  it("rejects a bad second interval", () => {
    expect(
      () =>
        new BusinessHours({
          ...fixture,
          Monday: [
            { from: "10:00", to: "13:30" },
            { from: "bad", to: "nope" }
          ]
        })
    ).toThrow(/Monday\[1\]: "from" must be "HH:MM"/);
  });
});

describe("v2 crashed with a raw TypeError on a malformed weekday", () => {
  it.each([{ from: "10:00", to: "13:30" }, "oops", 5])(
    "explains %j",
    (monday) => {
      let caught: unknown;
      try {
        new BusinessHours({ ...fixture, Monday: monday as DaySchedule });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(BusinessHoursConfigError);
      expect((caught as BusinessHoursConfigError).errors).toEqual([
        `Monday must be "closed", "open" or an array of { from, to }.`
      ]);
    }
  );
});

describe("v2 accepted an unknown time zone without a word", () => {
  it("rejects it", () => {
    expect(
      () => new BusinessHours({ ...fixture, timeZone: "Mars/Olympus_Mons" })
    ).toThrow(/timeZone "Mars\/Olympus_Mons" is not a valid IANA time zone/);
  });
});

describe("v2 never returned from a schedule with nothing open", () => {
  it("answers null at once", () => {
    const closed = new BusinessHours(everyday({ holidays: ["2030-01-01"] }));
    const daysClosed = Object.fromEntries(
      WEEKDAYS.map((name) => [name, "closed"])
    );
    closed.init({
      ...daysClosed,
      holidays: ["2030-01-01"]
    } as unknown as BusinessHoursConfig);
    const started = performance.now();
    expect(closed.nextOpeningDate()).toBeNull();
    expect(closed.nextOpeningDate(true)).toBeNull();
    expect(closed.nextOpeningHour()).toBeNull();
    expect(closed.nextClosingHour()).toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("v2 logged a deprecation warning while reading slash-dated holidays", () => {
  it("logs nothing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const hours = new BusinessHours(fixture);
    hours.isOpenNow();
    hours.isOnHoliday();
    hours.nextOpeningHour();
    hours.getOpeningPeriods(Date.now());
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});

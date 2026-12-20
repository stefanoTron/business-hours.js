import moment from "moment-timezone";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BusinessHours,
  type BusinessHoursConfig,
  type DateInput,
  type DaySchedule
} from "../src/BusinessHours";
import fixture from "./fixtures/hours.json";

const DAY = 86400000;
const TZ = "Europe/Amsterdam";
const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
] as const;

/** The instant of a wall-clock time in a zone. */
function at(wall: string, zone = TZ): number {
  return moment.tz(wall, zone).valueOf();
}

/** An instant written in UTC. */
function utc(iso: string): number {
  return Date.parse(iso);
}

/** Every weekday closed, to depart from. */
function nothing(): Record<(typeof WEEKDAY_NAMES)[number], DaySchedule> {
  return Object.fromEntries(
    WEEKDAY_NAMES.map((name) => [name, "closed"])
  ) as Record<(typeof WEEKDAY_NAMES)[number], DaySchedule>;
}

function schedule(
  overrides: Partial<BusinessHoursConfig>
): BusinessHoursConfig {
  return { ...nothing(), timeZone: "UTC", ...overrides } as BusinessHoursConfig;
}

/** Only Sunday has hours, in the given zone. */
function sunday(zone: string, hours: DaySchedule): BusinessHoursConfig {
  return schedule({ timeZone: zone, Sunday: hours });
}

let hours: BusinessHours;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  hours = new BusinessHours(fixture);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the fixture's ordinary days", () => {
  it.each([
    ["2017-10-01 14:00", false],
    ["2017-10-01 18:00", true],
    ["2017-10-03 18:00", false],
    ["2017-10-02 12:00", true],
    ["2017-10-02 15:00", false],
    ["2017-10-02 20:00", true],
    ["2017-10-01 12:00", true],
    ["2017-10-01 15:00", false],
    ["2017-10-01 19:00", true],
    ["2017-10-01 22:00", true],
    ["2017-10-01 23:30", true]
  ])("isOpenNow at %s is %s", (wall, expected) => {
    expect(hours.isOpenNow(at(wall))).toBe(expected);
    expect(hours.isClosedNow(at(wall))).toBe(!expected);
    expect(hours.isOpenAt(at(wall))).toBe(expected);
    expect(hours.isClosedAt(at(wall))).toBe(!expected);
  });

  it.each([
    ["2017-12-11 12:00", false],
    ["2017-12-24 12:00", false],
    ["2017-12-25 12:00", false],
    ["2018-01-01 12:00", false],
    ["2018-01-02 12:00", false],
    ["2017-12-12 12:00", false],
    ["2018-01-03 12:00", true],
    ["2018-01-04 12:00", true]
  ])("isOpenNow on %s is %s", (wall, expected) => {
    expect(hours.isOpenNow(at(wall))).toBe(expected);
  });

  it("uses the clock when no instant is given", () => {
    vi.setSystemTime(at("2017-10-02 12:00"));
    expect(hours.isOpenNow()).toBe(true);
    expect(hours.isClosedNow()).toBe(false);
    vi.setSystemTime(at("2017-10-02 15:00"));
    expect(hours.isOpenNow()).toBe(false);
    expect(hours.isClosedNow()).toBe(true);
  });
});

describe("boundaries", () => {
  it("is open at the exact opening instant", () => {
    expect(hours.isOpenAt(at("2017-10-02 10:00:00.000"))).toBe(true);
    expect(hours.isOpenAt(at("2017-10-02 18:00:00.000"))).toBe(true);
  });

  it("is closed a millisecond before opening", () => {
    expect(hours.isOpenAt(at("2017-10-02 09:59:59.999"))).toBe(false);
    expect(hours.isOpenAt(at("2017-10-02 17:59:59.999"))).toBe(false);
  });

  it("is closed at the exact closing instant", () => {
    expect(hours.isOpenAt(at("2017-10-02 13:30:00.000"))).toBe(false);
    expect(hours.isOpenAt(at("2017-10-02 22:00:00.000"))).toBe(false);
  });

  it("is open a millisecond before closing", () => {
    expect(hours.isOpenAt(at("2017-10-02 13:29:59.999"))).toBe(true);
    expect(hours.isOpenAt(at("2017-10-02 21:59:59.999"))).toBe(true);
  });

  it("treats 24:00 as the end of the day", () => {
    expect(hours.isOpenAt(at("2017-10-01 23:59:59.999"))).toBe(true);
    expect(hours.isOpenAt(at("2017-10-02 00:00:00.000"))).toBe(false);
  });
});

describe("willBeOpenOn", () => {
  it("is true for a future open day and false for a future closed day", () => {
    vi.setSystemTime(at("2017-10-02 12:00"));
    expect(hours.willBeOpenOn(at("2017-10-04 00:00"))).toBe(true);
    expect(hours.willBeOpenOn(at("2017-10-03 00:00"))).toBe(false);
  });

  it("is false for a past day", () => {
    vi.setSystemTime(at("2017-10-02 12:00"));
    expect(hours.willBeOpenOn(at("2015-01-01 00:00"))).toBe(false);
    expect(hours.willBeOpenOn(at("2017-10-01 20:00"))).toBe(false);
  });

  it("is false for a future holiday", () => {
    vi.setSystemTime(at("2017-12-01 12:00"));
    expect(hours.willBeOpenOn(at("2017-12-11 12:00"))).toBe(false);
    expect(hours.willBeOpenOn(at("2018-01-02 12:00"))).toBe(false);
    expect(hours.willBeOpenOn(at("2018-01-03 12:00"))).toBe(true);
  });

  it("ignores the time of day of the date asked about", () => {
    vi.setSystemTime(at("2017-10-02 12:30"));
    expect(hours.willBeOpenOn(at("2017-10-02 08:00"))).toBe(true);
    expect(hours.willBeOpenOn(at("2017-10-02 19:00"))).toBe(true);
  });

  it("counts today only while something is still to come", () => {
    vi.setSystemTime(at("2017-10-02 12:30"));
    expect(hours.willBeOpenOn(at("2017-10-02 12:30"))).toBe(true);
    vi.setSystemTime(at("2017-10-02 22:30"));
    expect(hours.willBeOpenOn(at("2017-10-02 22:30"))).toBe(false);
    vi.setSystemTime(at("2017-10-03 12:30"));
    expect(hours.willBeOpenOn(at("2017-10-03 12:30"))).toBe(false);
  });

  it("takes the instant to compare with as a second argument", () => {
    expect(
      hours.willBeOpenOn(at("2017-10-04 00:00"), at("2017-10-02 12:00"))
    ).toBe(true);
    expect(
      hours.willBeOpenOn(at("2017-10-04 00:00"), at("2017-10-05 12:00"))
    ).toBe(false);
  });
});

describe("isOpenTomorrow and isOpenAfterTomorrow", () => {
  it("look one and two days ahead", () => {
    const sunday = at("2017-10-01 12:00");
    expect(hours.isOpenTomorrow(sunday)).toBe(true);
    expect(hours.isOpenAfterTomorrow(sunday)).toBe(false);
    const monday = at("2017-10-02 12:00");
    expect(hours.isOpenTomorrow(monday)).toBe(false);
    expect(hours.isOpenAfterTomorrow(monday)).toBe(true);
  });

  it("skip holidays", () => {
    const sunday = at("2017-12-24 12:00");
    expect(hours.isOpenTomorrow(sunday)).toBe(false);
  });

  it("use the clock when no instant is given", () => {
    vi.setSystemTime(at("2017-10-01 12:00"));
    expect(hours.isOpenTomorrow()).toBe(true);
    expect(hours.isOpenAfterTomorrow()).toBe(false);
  });
});

describe("nextOpeningDate", () => {
  it.each([
    ["2017-10-02 12:00", "2017-10-04 00:00"],
    ["2017-10-03 12:00", "2017-10-04 00:00"],
    ["2017-10-04 12:00", "2017-10-05 00:00"],
    ["2017-10-08 12:00", "2017-10-09 00:00"],
    ["2017-12-10 12:00", "2017-12-13 00:00"],
    ["2017-12-31 12:00", "2018-01-03 00:00"]
  ])("from %s is local midnight of %s", (now, expected) => {
    vi.setSystemTime(at(now));
    expect(hours.nextOpeningDate()).toEqual(new Date(at(expected)));
  });

  it("includes today when asked, as long as something is still to come", () => {
    vi.setSystemTime(at("2017-10-02 06:00"));
    expect(hours.nextOpeningDate(true)).toEqual(
      new Date(at("2017-10-02 00:00"))
    );
    vi.setSystemTime(at("2017-10-02 23:00"));
    expect(hours.nextOpeningDate(true)).toEqual(
      new Date(at("2017-10-04 00:00"))
    );
    expect(hours.nextOpeningDate(false)).toEqual(
      new Date(at("2017-10-04 00:00"))
    );
  });

  it("never includes a holiday or a closed day", () => {
    vi.setSystemTime(at("2017-12-10 12:00"));
    expect(hours.nextOpeningDate(true)).toEqual(
      new Date(at("2017-12-10 00:00"))
    );
  });

  it("is null when nothing is ever open", () => {
    const never = new BusinessHours(schedule({}));
    vi.setSystemTime(at("2017-10-02 12:00"));
    expect(never.nextOpeningDate()).toBeNull();
    expect(never.nextOpeningDate(true)).toBeNull();
  });
});

describe("nextOpeningHour", () => {
  it.each([
    ["2017-10-02 06:00", "2017-10-02 10:00"],
    ["2017-10-02 16:00", "2017-10-02 18:00"],
    ["2017-10-01 20:30", "2017-10-01 21:00"],
    ["2017-10-01 21:30", "2017-10-02 10:00"],
    ["2017-10-03 18:30", "2017-10-04 10:00"],
    ["2017-10-02 10:00", "2017-10-02 18:00"],
    ["2017-10-02 12:00", "2017-10-02 18:00"]
  ])("from %s is %s", (now, expected) => {
    expect(hours.nextOpeningHour(at(now))).toEqual(new Date(at(expected)));
  });

  it("uses the clock when no instant is given", () => {
    vi.setSystemTime(at("2017-10-02 06:00"));
    expect(hours.nextOpeningHour()).toEqual(new Date(at("2017-10-02 10:00")));
  });

  it("is never earlier than the instant asked about, even as time ticks across a millisecond", () => {
    vi.setSystemTime(at("2017-10-02 05:59:58"));
    const monday = new Date(at("2017-10-02 00:00"));
    const opening = new Date(at("2017-10-02 10:00"));
    for (let step = 0; step < 5000; step++) {
      vi.advanceTimersByTime(1);
      expect(hours.nextOpeningDate(true)).toEqual(monday);
      expect(hours.nextOpeningHour()).toEqual(opening);
    }
  });
});

describe("nextClosingHour", () => {
  it("returns the end of the period that is open now", () => {
    expect(hours.nextClosingHour(at("2017-10-02 12:00"))).toEqual(
      new Date(at("2017-10-02 13:30"))
    );
    expect(hours.nextClosingHour(at("2017-10-02 20:00"))).toEqual(
      new Date(at("2017-10-02 22:00"))
    );
    expect(hours.nextClosingHour(at("2017-10-01 23:00"))).toEqual(
      new Date(at("2017-10-02 00:00"))
    );
  });

  it("returns the close after the next opening when closed", () => {
    expect(hours.nextClosingHour(at("2017-10-02 15:00"))).toEqual(
      new Date(at("2017-10-02 22:00"))
    );
    expect(hours.nextClosingHour(at("2017-10-03 12:00"))).toEqual(
      new Date(at("2017-10-04 13:30"))
    );
  });

  it("is strictly later than the instant asked about", () => {
    expect(hours.nextClosingHour(at("2017-10-02 13:30"))).toEqual(
      new Date(at("2017-10-02 22:00"))
    );
  });

  it("is null when nothing is ever open", () => {
    expect(
      new BusinessHours(schedule({})).nextClosingHour(at("2017-10-02 12:00"))
    ).toBeNull();
  });
});

describe("getOpeningPeriods", () => {
  it("lists the periods that start on the day, as real time", () => {
    expect(hours.getOpeningPeriods(at("2017-10-02 12:00"))).toEqual([
      {
        start: new Date(at("2017-10-02 10:00")),
        end: new Date(at("2017-10-02 13:30")),
        from: "10:00",
        to: "13:30",
        endsNextDay: false
      },
      {
        start: new Date(at("2017-10-02 18:00")),
        end: new Date(at("2017-10-02 22:00")),
        from: "18:00",
        to: "22:00",
        endsNextDay: false
      }
    ]);
  });

  it("spells the end of the day as 24:00", () => {
    const sunday = hours.getOpeningPeriods(at("2017-10-01 12:00"));
    expect(sunday).toHaveLength(3);
    expect(sunday[2]).toEqual({
      start: new Date(at("2017-10-01 21:00")),
      end: new Date(at("2017-10-02 00:00")),
      from: "21:00",
      to: "24:00",
      endsNextDay: false
    });
  });

  it("is empty for a closed day and for a holiday", () => {
    expect(hours.getOpeningPeriods(at("2017-10-03 12:00"))).toEqual([]);
    expect(hours.getOpeningPeriods(at("2017-12-11 12:00"))).toEqual([]);
  });
});

describe("isOnHoliday", () => {
  it.each([
    ["2017-12-11", true],
    ["2017-12-12", false],
    ["2017-12-09", false],
    ["2017-12-24", true],
    ["2018-01-01", true],
    ["2018-01-02", true],
    ["2018-01-04", false]
  ])("is %s on %s", (wall, expected) => {
    expect(hours.isOnHoliday(at(`${wall} 12:00`))).toBe(expected);
  });

  it("uses the clock when no instant is given", () => {
    vi.setSystemTime(at("2017-12-24 12:00"));
    expect(hours.isOnHoliday()).toBe(true);
    vi.setSystemTime(at("2017-12-12 12:00"));
    expect(hours.isOnHoliday()).toBe(false);
  });

  it("is false when the configuration lists no holidays", () => {
    const { holidays: _holidays, ...rest } = fixture;
    expect(new BusinessHours(rest).isOnHoliday(at("2017-12-11 12:00"))).toBe(
      false
    );
  });
});

describe("isOnHolidayInDays", () => {
  it("looks the given number of days ahead", () => {
    const friday = at("2017-12-08 12:00");
    expect(hours.isOnHolidayInDays(3, friday)).toBe(true);
    expect(hours.isOnHolidayInDays(2, friday)).toBe(false);
    expect(hours.isOnHolidayInDays(16, friday)).toBe(true);
    expect(hours.isOnHolidayInDays(-1, friday)).toBe(false);
    expect(hours.isOnHolidayInDays(-2, friday)).toBe(false);
  });

  it("defaults to one day", () => {
    expect(hours.isOnHolidayInDays(undefined, at("2017-12-08 12:00"))).toBe(
      false
    );
    expect(hours.isOnHolidayInDays(undefined, at("2017-12-10 12:00"))).toBe(
      true
    );
    vi.setSystemTime(at("2017-12-10 12:00"));
    expect(hours.isOnHolidayInDays()).toBe(true);
  });

  it.each(["3 days", "3", "", 1.5, Number.NaN, null])("rejects %j", (value) => {
    expect(() => hours.isOnHolidayInDays(value as number)).toThrow(
      "isOnHolidayInDays(:int) only accepts integers."
    );
  });
});

describe("holiday forms", () => {
  const office = (holidays: string[]) =>
    new BusinessHours(
      schedule({
        Monday: [{ from: "09:00", to: "17:00" }],
        Tuesday: [{ from: "09:00", to: "17:00" }],
        Wednesday: [{ from: "09:00", to: "17:00" }],
        holidays
      })
    );

  it("counts the last day of a range", () => {
    const business = office(["2018-01-01-2018-01-02"]);
    expect(business.isOpenAt(utc("2018-01-02T10:00:00Z"))).toBe(false);
    expect(business.isOnHoliday(utc("2018-01-02T10:00:00Z"))).toBe(true);
    expect(business.isOpenAt(utc("2018-01-03T10:00:00Z"))).toBe(true);
  });

  it("counts the first day of a range from midnight", () => {
    const business = office(["2018-01-01-2018-01-03"]);
    expect(business.isOnHoliday(utc("2018-01-01T00:00:00.000Z"))).toBe(true);
    expect(business.isOnHoliday(utc("2017-12-31T23:59:59.999Z"))).toBe(false);
  });

  it("counts a one-day range", () => {
    const business = office(["2018-01-02-2018-01-02"]);
    expect(business.isOpenAt(utc("2018-01-02T10:00:00Z"))).toBe(false);
    expect(business.isOpenAt(utc("2018-01-03T10:00:00Z"))).toBe(true);
  });

  it("counts ISO dates", () => {
    const business = office(["2018-01-02"]);
    expect(business.isOpenAt(utc("2018-01-02T10:00:00Z"))).toBe(false);
  });
});

describe("overnight hours", () => {
  const bar = new BusinessHours(
    schedule({
      Saturday: [{ from: "18:00", to: "03:00" }]
    })
  );

  it("runs past midnight", () => {
    expect(bar.isOpenAt(utc("2017-10-07T17:59:59.999Z"))).toBe(false);
    expect(bar.isOpenAt(utc("2017-10-07T18:00:00Z"))).toBe(true);
    expect(bar.isOpenAt(utc("2017-10-08T02:00:00Z"))).toBe(true);
    expect(bar.isOpenAt(utc("2017-10-08T02:59:59.999Z"))).toBe(true);
    expect(bar.isOpenAt(utc("2017-10-08T03:00:00.000Z"))).toBe(false);
  });

  it("stays open into a day that is closed", () => {
    // Sunday is "closed" in this schedule, and it is still open at 02:00.
    expect(
      bar.willBeOpenOn(utc("2017-10-08T12:00Z"), utc("2017-10-08T02:00Z"))
    ).toBe(true);
    expect(
      bar.willBeOpenOn(utc("2017-10-08T12:00Z"), utc("2017-10-08T03:30Z"))
    ).toBe(false);
  });

  it("makes isOpenTomorrow true for a day that is only open until 03:00", () => {
    expect(bar.isOpenTomorrow(utc("2017-10-07T12:00Z"))).toBe(true);
    expect(bar.isOpenAfterTomorrow(utc("2017-10-07T12:00Z"))).toBe(false);
  });

  it("closes the next day", () => {
    expect(bar.nextClosingHour(utc("2017-10-07T23:00Z"))).toEqual(
      new Date(utc("2017-10-08T03:00:00Z"))
    );
  });

  it("stays closed on a holiday it spills into", () => {
    const holiday = new BusinessHours(
      schedule({
        Saturday: [{ from: "18:00", to: "03:00" }],
        holidays: ["2017-10-08"]
      })
    );
    expect(holiday.isOpenAt(utc("2017-10-08T02:00:00Z"))).toBe(true);
    expect(holiday.isOpenAt(utc("2017-10-08T04:00:00Z"))).toBe(false);
    expect(
      holiday.willBeOpenOn(utc("2017-10-08T12:00Z"), utc("2017-10-08T02:00Z"))
    ).toBe(true);
  });

  it("reports the period as ending the next day", () => {
    expect(bar.getOpeningPeriods(utc("2017-10-07T12:00Z"))).toEqual([
      {
        start: new Date(utc("2017-10-07T18:00:00Z")),
        end: new Date(utc("2017-10-08T03:00:00Z")),
        from: "18:00",
        to: "03:00",
        endsNextDay: true
      }
    ]);
    expect(bar.getOpeningPeriods(utc("2017-10-08T12:00Z"))).toEqual([]);
  });
});

describe("continuous openings across midnight", () => {
  const of = (overrides: Partial<BusinessHoursConfig>) =>
    new BusinessHours(schedule(overrides));

  it("never closes or opens when open around the clock", () => {
    const always = of(
      Object.fromEntries(
        WEEKDAY_NAMES.map((name) => [name, "open"])
      ) as Partial<BusinessHoursConfig>
    );
    expect(always.nextOpeningHour(utc("2026-06-11T12:00Z"))).toBeNull();
    expect(always.nextClosingHour(utc("2026-06-11T12:00Z"))).toBeNull();
    let state = 12345;
    for (let i = 0; i < 1000; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      expect(always.isOpenAt(Date.UTC(2020, 0, 1) + (state % (20 * DAY)))).toBe(
        true
      );
    }
  });

  it("joins an overnight period to the next morning's first period", () => {
    const late = of({
      Thursday: [{ from: "18:00", to: "02:00" }],
      Friday: [{ from: "02:00", to: "06:00" }]
    });
    expect(late.nextClosingHour(utc("2026-12-10T20:00Z"))).toEqual(
      new Date(utc("2026-12-11T06:00:00Z"))
    );
    expect(late.isOpenAt(utc("2026-12-11T01:59:59.999Z"))).toBe(true);
    expect(late.isOpenAt(utc("2026-12-11T02:00:00Z"))).toBe(true);
  });

  it("has no opening inside one continuous stretch", () => {
    const club = of({
      Monday: [{ from: "22:00", to: "06:00" }],
      Tuesday: [{ from: "05:00", to: "08:00" }]
    });
    expect(club.nextOpeningHour(utc("2026-12-15T04:00Z"))).toEqual(
      new Date(utc("2026-12-21T22:00:00Z"))
    );
  });

  it("joins Sunday night to Monday morning across the week boundary", () => {
    const weekend = of({
      Sunday: [{ from: "21:00", to: "24:00" }],
      Monday: [{ from: "00:00", to: "10:00" }]
    });
    expect(weekend.nextClosingHour(utc("2026-12-20T23:00Z"))).toEqual(
      new Date(utc("2026-12-21T10:00:00Z"))
    );
  });

  it("still breaks where the next day is closed or a holiday", () => {
    const breaks = of({
      Saturday: [{ from: "18:00", to: "02:00" }],
      Sunday: [{ from: "02:00", to: "06:00" }],
      holidays: ["2026-12-20"]
    });
    expect(breaks.nextClosingHour(utc("2026-12-19T23:00Z"))).toEqual(
      new Date(utc("2026-12-20T02:00:00Z"))
    );
  });
});

describe("exceptions", () => {
  const withExceptions = (
    exceptions: BusinessHoursConfig["exceptions"],
    holidays?: string[]
  ) =>
    new BusinessHours(
      schedule({
        Monday: [{ from: "09:00", to: "17:00" }],
        Tuesday: [{ from: "09:00", to: "17:00" }],
        holidays,
        exceptions
      })
    );

  it("opens a listed holiday for the given hours", () => {
    const business = withExceptions(
      { "2017-12-25": [{ from: "10:00", to: "14:00" }] },
      ["2017-12-25"]
    );
    expect(business.isOpenAt(utc("2017-12-25T09:00Z"))).toBe(false);
    expect(business.isOpenAt(utc("2017-12-25T12:00Z"))).toBe(true);
    expect(business.isOpenAt(utc("2017-12-25T14:00Z"))).toBe(false);
  });

  it("still calls that day a holiday", () => {
    const business = withExceptions({ "2017-12-25": "open" }, ["2017-12-25"]);
    expect(business.isOnHoliday(utc("2017-12-25T12:00Z"))).toBe(true);
    expect(business.isOpenAt(utc("2017-12-25T12:00Z"))).toBe(true);
  });

  it("treats a closed exception as a holiday", () => {
    const business = withExceptions({ "2017-12-26": "closed" });
    expect(business.isOnHoliday(utc("2017-12-26T12:00Z"))).toBe(true);
    expect(business.isOpenAt(utc("2017-12-26T12:00Z"))).toBe(false);
    expect(
      business.willBeOpenOn(utc("2017-12-26T12:00Z"), utc("2017-12-25T12:00Z"))
    ).toBe(false);
  });

  it("applies only to its date", () => {
    const business = withExceptions({ "2017-12-25": "closed" });
    expect(business.isOpenAt(utc("2018-12-25T12:00Z"))).toBe(true);
  });

  it("joins an exception to the following day's first period", () => {
    const business = new BusinessHours(
      schedule({
        Saturday: [{ from: "02:00", to: "06:00" }],
        exceptions: { "2026-12-18": [{ from: "22:00", to: "02:00" }] }
      })
    );
    expect(business.nextClosingHour(utc("2026-12-18T23:00Z"))).toEqual(
      new Date(utc("2026-12-19T06:00:00Z"))
    );
  });
});

describe("never open", () => {
  const never = new BusinessHours(schedule({ holidays: ["2030-01-01"] }));

  it("returns null from every next-question, promptly", () => {
    const started = performance.now();
    expect(never.nextOpeningDate()).toBeNull();
    expect(never.nextOpeningDate(true)).toBeNull();
    expect(never.nextOpeningHour()).toBeNull();
    expect(never.nextClosingHour()).toBeNull();
    expect(performance.now() - started).toBeLessThan(200);
    vi.setSystemTime(at("2017-10-02 12:00"));
    expect(never.isOpenNow()).toBe(false);
    expect(never.willBeOpenOn(at("2099-06-15 12:00"))).toBe(false);
  });

  it("still finds an exception far in the future", () => {
    const oneDay = new BusinessHours(
      schedule({ exceptions: { "2030-06-15": "open", "2030-06-20": "closed" } })
    );
    const now = utc("2026-01-01T00:00:00Z");
    expect(oneDay.nextOpeningHour(now)).toEqual(
      new Date(utc("2030-06-15T00:00:00Z"))
    );
    expect(oneDay.nextClosingHour(now)).toEqual(
      new Date(utc("2030-06-16T00:00:00Z"))
    );
    expect(oneDay.nextOpeningDate(false, now)).toEqual(
      new Date(utc("2030-06-15T00:00:00Z"))
    );
    expect(oneDay.nextOpeningHour(utc("2030-06-15T12:00:00Z"))).toBeNull();
  });
});

/**
 * How many times the platform's clock was read while `questions` ran. Each
 * day asked about costs a few reads; `format` is an accessor, so it is the
 * function it hands out that is counted.
 */
function clockReadsDuring(questions: () => void): number {
  const prototype = Intl.DateTimeFormat.prototype;
  const described = Object.getOwnPropertyDescriptor(prototype, "format")!;
  let reads = 0;
  Object.defineProperty(prototype, "format", {
    ...described,
    get(this: Intl.DateTimeFormat) {
      const format = described.get!.call(this);
      return (date: number | Date) => {
        reads++;
        return format(date);
      };
    }
  });
  try {
    questions();
    return reads;
  } finally {
    Object.defineProperty(prototype, "format", described);
  }
}

describe("a long closure", () => {
  it("does not jump over a holiday that the evening before reaches into", () => {
    // Monday runs past midnight, so the first two hours of Tuesday are open,
    // although Tuesday is a day off.
    const intoTheNight = new BusinessHours(
      schedule({
        Monday: [{ from: "18:00", to: "02:00" }],
        holidays: ["2027-01-05-2027-01-20"]
      })
    );
    const mondayNight = utc("2027-01-04T23:00:00Z");
    expect(
      intoTheNight.willBeOpenOn(utc("2027-01-05T12:00:00Z"), mondayNight)
    ).toBe(true);
    expect(intoTheNight.nextOpeningDate(false, mondayNight)).toEqual(
      new Date(utc("2027-01-05T00:00:00Z"))
    );
    // Once those two hours are over, the next open day is the Monday after
    // the range.
    expect(
      intoTheNight.nextOpeningDate(false, utc("2027-01-05T02:00:00Z"))
    ).toEqual(new Date(utc("2027-01-25T00:00:00Z")));
  });

  // Closed for good from New Year's Day 2027, with one morning open in 2050.
  const closedForGood = new BusinessHours(
    schedule({
      Sunday: [{ from: "09:00", to: "17:00" }],
      holidays: ["2027-01-01-9999-12-31"],
      exceptions: { "2050-06-15": [{ from: "10:00", to: "12:00" }] }
    })
  );
  const inside = utc("2027-06-01T12:00:00Z");

  it("answers the next questions without walking the range day by day", () => {
    const reads = clockReadsDuring(() => {
      expect(closedForGood.nextOpeningHour(inside)).toEqual(
        new Date(utc("2050-06-15T10:00:00Z"))
      );
      expect(closedForGood.nextClosingHour(inside)).toEqual(
        new Date(utc("2050-06-15T12:00:00Z"))
      );
      expect(closedForGood.nextOpeningDate(false, inside)).toEqual(
        new Date(utc("2050-06-15T00:00:00Z"))
      );
    });
    // A day each would be more than twenty thousand.
    expect(reads).toBeLessThan(500);
  });

  it("is not stopped by a day an exception closes inside the range", () => {
    const oneMorning = new BusinessHours(
      schedule({
        holidays: ["2027-01-01-2040-12-31"],
        exceptions: { "2030-01-01": "closed", "2033-05-05": "open" }
      })
    );
    const reads = clockReadsDuring(() => {
      expect(oneMorning.nextOpeningHour(inside)).toEqual(
        new Date(utc("2033-05-05T00:00:00Z"))
      );
      expect(oneMorning.nextOpeningDate(true, inside)).toEqual(
        new Date(utc("2033-05-05T00:00:00Z"))
      );
    });
    expect(reads).toBeLessThan(500);
  });

  it("jumps over a week with no hours to its one exception", () => {
    const oneMorning = new BusinessHours(
      schedule({
        exceptions: { "2060-05-05": [{ from: "10:00", to: "12:00" }] }
      })
    );
    const reads = clockReadsDuring(() => {
      expect(oneMorning.nextOpeningHour(inside)).toEqual(
        new Date(utc("2060-05-05T10:00:00Z"))
      );
      expect(oneMorning.nextOpeningDate(true, inside)).toEqual(
        new Date(utc("2060-05-05T00:00:00Z"))
      );
    });
    expect(reads).toBeLessThan(500);
  });

  it("still sees yesterday's exception when its hours run past midnight", () => {
    const lastNight = new BusinessHours(
      schedule({
        exceptions: { "2027-05-31": [{ from: "22:00", to: "02:00" }] }
      })
    );
    const night = utc("2027-06-01T01:00:00Z");
    expect(lastNight.isOpenAt(night)).toBe(true);
    expect(lastNight.nextClosingHour(night)).toEqual(
      new Date(utc("2027-06-01T02:00:00Z"))
    );
    expect(lastNight.nextOpeningHour(night)).toBeNull();
  });
});

describe("the days an instance remembers", () => {
  it("are at most four hundred; the first ones are read again, with the same answer", () => {
    const business = new BusinessHours(
      schedule({ Monday: [{ from: "09:00", to: "17:00" }] })
    );
    const aMonday = utc("2026-01-05T10:00:00Z");
    expect(business.isOpenAt(aMonday)).toBe(true);
    // A day that is remembered costs the one read of the clock in hand.
    expect(
      clockReadsDuring(() => {
        business.isOpenAt(aMonday);
      })
    ).toBe(1);
    // More days than are remembered, each with the day after it.
    for (let day = 1; day <= 450; day++) {
      business.isOpenAt(aMonday + day * DAY);
    }
    const reads = clockReadsDuring(() => {
      expect(business.isOpenAt(aMonday)).toBe(true);
    });
    expect(reads).toBeGreaterThan(1);
  });
});

describe("clock changes", () => {
  it("loses the missing hour on the night clocks spring forward", () => {
    const business = new BusinessHours(
      sunday("Europe/Amsterdam", [{ from: "02:00", to: "03:30" }])
    );
    expect(business.isOpenAt(utc("2021-03-28T00:59:59.999Z"))).toBe(false);
    expect(business.isOpenAt(utc("2021-03-28T01:00:00.000Z"))).toBe(true);
    expect(business.isOpenAt(utc("2021-03-28T01:29:59.999Z"))).toBe(true);
    expect(business.isOpenAt(utc("2021-03-28T01:30:00.000Z"))).toBe(false);
    expect(business.getOpeningPeriods(utc("2021-03-28T12:00:00Z"))).toEqual([
      {
        start: new Date(utc("2021-03-28T01:00:00.000Z")),
        end: new Date(utc("2021-03-28T01:30:00.000Z")),
        from: "02:00",
        to: "03:30",
        endsNextDay: false
      }
    ]);
  });

  it("never opens a period that lies entirely inside the missing hour", () => {
    const business = new BusinessHours(
      sunday("Europe/Amsterdam", [{ from: "02:15", to: "02:45" }])
    );
    expect(
      business.willBeOpenOn(
        utc("2021-03-28T12:00:00Z"),
        utc("2021-03-27T12:00:00Z")
      )
    ).toBe(false);
    expect(business.getOpeningPeriods(utc("2021-03-28T12:00:00Z"))).toEqual([]);
    expect(business.nextOpeningHour(utc("2021-03-27T12:00:00Z"))).toEqual(
      new Date(utc("2021-04-04T00:15:00.000Z"))
    );
  });

  it("gains the repeated hour on the night clocks fall back, as one stretch", () => {
    const business = new BusinessHours(
      sunday("Europe/Amsterdam", [{ from: "01:30", to: "03:30" }])
    );
    expect(business.isOpenAt(utc("2021-10-30T23:29:59.999Z"))).toBe(false);
    expect(business.isOpenAt(utc("2021-10-30T23:30:00.000Z"))).toBe(true);
    expect(business.isOpenAt(utc("2021-10-31T00:30:00.000Z"))).toBe(true);
    expect(business.isOpenAt(utc("2021-10-31T01:30:00.000Z"))).toBe(true);
    expect(business.isOpenAt(utc("2021-10-31T02:29:59.999Z"))).toBe(true);
    expect(business.isOpenAt(utc("2021-10-31T02:30:00.000Z"))).toBe(false);
    expect(business.nextClosingHour(utc("2021-10-30T12:00:00Z"))).toEqual(
      new Date(utc("2021-10-31T02:30:00.000Z"))
    );
  });

  it("closes at the first occurrence of the closing time", () => {
    const business = new BusinessHours(
      schedule({
        timeZone: "America/New_York",
        Saturday: [{ from: "20:00", to: "01:30" }]
      })
    );
    expect(business.isOpenAt(utc("2026-11-01T05:29:59.999Z"))).toBe(true);
    expect(business.isOpenAt(utc("2026-11-01T05:30:00.000Z"))).toBe(false);
    expect(business.isOpenAt(utc("2026-11-01T06:15:00Z"))).toBe(false);
    expect(business.nextClosingHour(utc("2026-11-01T03:00:00Z"))).toEqual(
      new Date(utc("2026-11-01T05:30:00.000Z"))
    );
    expect(business.nextOpeningHour(utc("2026-11-01T03:30:00Z"))).toEqual(
      new Date(utc("2026-11-08T01:00:00Z"))
    );
  });

  it("opens at the first occurrence of the opening time and stays open", () => {
    const business = new BusinessHours(
      schedule({
        timeZone: "America/New_York",
        Sunday: [{ from: "01:30", to: "03:00" }]
      })
    );
    expect(business.isOpenAt(utc("2026-11-01T05:29:59.999Z"))).toBe(false);
    expect(business.isOpenAt(utc("2026-11-01T05:30:00.000Z"))).toBe(true);
    expect(business.isOpenAt(utc("2026-11-01T06:10:00Z"))).toBe(true);
    expect(business.isOpenAt(utc("2026-11-01T07:59:59.999Z"))).toBe(true);
    expect(business.isOpenAt(utc("2026-11-01T08:00:00.000Z"))).toBe(false);
  });

  it("handles a shift of half an hour", () => {
    const forward = new BusinessHours(
      sunday("Australia/Lord_Howe", [{ from: "02:00", to: "03:00" }])
    );
    expect(forward.isOpenAt(utc("2021-10-02T15:29:59.999Z"))).toBe(false);
    expect(forward.isOpenAt(utc("2021-10-02T15:30:00.000Z"))).toBe(true);
    expect(forward.isOpenAt(utc("2021-10-02T15:59:59.999Z"))).toBe(true);
    expect(forward.isOpenAt(utc("2021-10-02T16:00:00.000Z"))).toBe(false);
    const back = new BusinessHours(
      sunday("Australia/Lord_Howe", [{ from: "01:45", to: "02:15" }])
    );
    expect(back.isOpenAt(utc("2021-04-03T14:44:59.999Z"))).toBe(false);
    expect(back.isOpenAt(utc("2021-04-03T14:45:00.000Z"))).toBe(true);
    expect(back.isOpenAt(utc("2021-04-03T15:44:59.999Z"))).toBe(true);
    expect(back.isOpenAt(utc("2021-04-03T15:45:00.000Z"))).toBe(false);
  });

  it("does not move a day that is far from any change", () => {
    const business = new BusinessHours(
      sunday("Europe/Amsterdam", [{ from: "02:15", to: "03:30" }])
    );
    expect(business.isOpenAt(utc("2021-04-04T00:14:59.999Z"))).toBe(false);
    expect(business.isOpenAt(utc("2021-04-04T00:15:00.000Z"))).toBe(true);
  });
});

describe("the business zone decides what day it is", () => {
  const mondaySmallHours = (zone: string) =>
    new BusinessHours(
      schedule({ timeZone: zone, Monday: [{ from: "00:00", to: "01:00" }] })
    );

  it("is Monday in Tokyo while still Sunday in Los Angeles", () => {
    const instant = utc("2026-12-13T15:30:00Z");
    expect(mondaySmallHours("Asia/Tokyo").isOpenAt(instant)).toBe(true);
    expect(mondaySmallHours("America/Los_Angeles").isOpenAt(instant)).toBe(
      false
    );
  });

  it("keeps a quarter-hour offset across midnight", () => {
    const chatham = new BusinessHours(
      schedule({
        timeZone: "Pacific/Chatham",
        Monday: [{ from: "00:15", to: "00:45" }]
      })
    );
    expect(chatham.isOpenAt(utc("2026-12-13T10:29:59.999Z"))).toBe(false);
    expect(chatham.isOpenAt(utc("2026-12-13T10:30:00.000Z"))).toBe(true);
    expect(chatham.isOpenAt(utc("2026-12-13T10:59:59.999Z"))).toBe(true);
    expect(chatham.isOpenAt(utc("2026-12-13T11:00:00.000Z"))).toBe(false);
  });

  it("starts the next day at local midnight in the business zone", () => {
    const auckland = new BusinessHours(
      schedule({
        timeZone: "Pacific/Auckland",
        Tuesday: [{ from: "09:00", to: "17:00" }]
      })
    );
    const next = auckland.nextOpeningDate(false, utc("2026-12-14T03:00:00Z"));
    expect(next?.toISOString()).toBe("2026-12-14T11:00:00.000Z");
  });
});

describe("date arguments", () => {
  it("accepts a Date, a number of milliseconds, and anything with a numeric valueOf", () => {
    const instant = at("2017-10-02 12:00");
    expect(hours.isOpenAt(new Date(instant))).toBe(true);
    expect(hours.isOpenAt(instant)).toBe(true);
    expect(hours.isOpenAt({ valueOf: () => instant })).toBe(true);
  });

  it("drops the fraction of a millisecond", () => {
    expect(hours.isOpenAt(at("2017-10-02 09:59:59.999") + 0.5)).toBe(false);
  });

  it.each([
    ["an invalid Date", new Date(Number.NaN)],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["a string", "2017-10-02"],
    ["null", null],
    ["an object whose valueOf returns the object", {}],
    ["an object with no valueOf at all", Object.create(null)],
    ["an object whose valueOf is NaN", { valueOf: () => Number.NaN }]
  ])("rejects %s", (_name, value) => {
    expect(() => hours.isOpenAt(value as DateInput)).toThrow(TypeError);
    expect(() => hours.isOpenAt(value as DateInput)).toThrow(
      "Invalid date: expected a Date, a number of milliseconds, or an object whose valueOf() returns milliseconds."
    );
  });

  it.each([
    ["the last instant of year 275760", 8.64e15 - 1],
    ["an instant before year 100", Date.UTC(100, 0, 1) - DAY],
    ["an instant past the end of Date", 8.64e15 + 1]
  ])("rejects %s as out of range", (_name, value) => {
    expect(() => hours.isOpenAt(value)).toThrow(TypeError);
    expect(() => hours.isOpenAt(value)).toThrow(
      "Date out of range: instants must lie within the years 100 to 9999."
    );
  });

  it.each([
    ["the first day of year 100", Date.UTC(100, 0, 1)],
    ["the last week of year 9999", Date.UTC(9999, 11, 30)]
  ])("answers for %s", (_name, value) => {
    expect(typeof hours.isOpenAt(value)).toBe("boolean");
    const next = hours.nextOpeningHour(value);
    expect(next === null || next instanceof Date).toBe(true);
  });
});

describe("an instance's life cycle", () => {
  it("is not configured until it is", () => {
    const fresh = new BusinessHours();
    expect(() => fresh.isOpenNow()).toThrow(/not configured/);
    expect(() => fresh.nextOpeningHour()).toThrow(/not configured/);
    expect(() => fresh.getOpeningPeriods(Date.now())).toThrow(/not configured/);
    expect(() => fresh.isOnHoliday()).toThrow(/not configured/);
    expect(() => fresh.willBeOpenOn(Date.now())).toThrow(/not configured/);
    expect(() => fresh.isOnHolidayInDays(1)).toThrow(/not configured/);
    expect(() => fresh.isOpenTomorrow()).toThrow(/not configured/);
    expect(() => fresh.timeZone).toThrow(/not configured/);
  });

  it("is configured by init, which returns the same instance", () => {
    const later = new BusinessHours();
    expect(later.init(fixture)).toBe(later);
    expect(later.isOpenAt(at("2017-10-02 12:00"))).toBe(true);
  });

  it("can be configured again, and the new schedule replaces the old one", () => {
    hours.isOpenAt(at("2017-10-02 12:00"));
    hours.init(schedule({ Monday: [{ from: "10:00", to: "11:00" }] }));
    expect(hours.isOpenAt(utc("2017-10-02T12:00:00Z"))).toBe(false);
    expect(hours.nextOpeningHour(at("2017-10-02 11:30:00Z"))).toEqual(
      new Date(utc("2017-10-09T10:00:00Z"))
    );
    hours.init(fixture);
    expect(hours.isOpenAt(at("2017-10-02 12:00"))).toBe(true);
  });

  it("rejects an invalid configuration when configured", () => {
    expect(
      () => new BusinessHours({ Monday: "sometimes" } as BusinessHoursConfig)
    ).toThrow(/Invalid business hours configuration/);
    expect(() => hours.init({} as BusinessHoursConfig)).toThrow(
      /Invalid business hours configuration/
    );
    expect(hours.isOpenAt(at("2017-10-02 12:00"))).toBe(true);
  });

  it("exposes its zone", () => {
    expect(hours.timeZone).toBe("Europe/Amsterdam");
    expect(new BusinessHours(schedule({})).timeZone).toBe("UTC");
  });

  it("keeps two instances independent", () => {
    const evening = new BusinessHours(
      schedule({ Monday: [{ from: "18:00", to: "23:00" }] })
    );
    expect(evening.isOpenAt(utc("2017-10-02T12:00Z"))).toBe(false);
    expect(hours.isOpenAt(at("2017-10-02 12:00"))).toBe(true);
  });
});

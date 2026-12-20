import moment from "moment-timezone";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BusinessHours,
  type BusinessHoursConfig,
  type DaySchedule
} from "../src/BusinessHours";
import { WEEKDAYS } from "../src/config";
import fixture from "./fixtures/hours.json";

/** An instant written in UTC. */
function utc(iso: string): number {
  return Date.parse(iso);
}

/** Every day has the same hours, in UTC unless another zone is given. */
function everyDay(hours: DaySchedule, timeZone = "UTC"): BusinessHoursConfig {
  return {
    ...Object.fromEntries(WEEKDAYS.map((name) => [name, hours])),
    timeZone
  } as BusinessHoursConfig;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("formatWeeklyHours", () => {
  it("builds a locale's formatters once, however often it is asked", () => {
    const Real = Intl.DateTimeFormat;
    const business = new BusinessHours(everyDay("open"));
    let built = 0;
    const counting = function (...args: unknown[]) {
      built += 1;
      return new Real(...(args as Parameters<typeof Real>));
    };
    vi.stubGlobal(
      "Intl",
      Object.create(Intl, { DateTimeFormat: { value: counting } })
    );
    business.formatWeeklyHours({ locale: "nl-BE" });
    expect(built).toBe(3);
    business.formatWeeklyHours({ locale: "nl-BE" });
    business.formatWeeklyHours({ locale: "nl-BE", closedLabel: "dicht" });
    expect(built).toBe(3);
    business.formatWeeklyHours({ locale: "nl-NL" });
    expect(built).toBe(6);
  });

  it("keeps a hundred locales, then starts over, so that names given at random cannot grow it", () => {
    const Real = Intl.DateTimeFormat;
    let built = 0;
    const counting = function (...args: unknown[]) {
      built += 1;
      return new Real(...(args as Parameters<typeof Real>));
    };
    vi.stubGlobal(
      "Intl",
      Object.create(Intl, { DateTimeFormat: { value: counting } })
    );
    const business = new BusinessHours(everyDay("open"));
    const first = business.formatWeeklyHours({ locale: "en-x-first" });
    expect(built).toBe(3);
    business.formatWeeklyHours({ locale: "en-x-first" });
    expect(built).toBe(3);
    for (let i = 0; i < 100; i++) {
      business.formatWeeklyHours({ locale: `en-x-${i}` });
    }
    expect(built).toBe(303);
    // The first locale was let go of with the others.
    expect(business.formatWeeklyHours({ locale: "en-x-first" })).toEqual(first);
    expect(built).toBe(306);
  });

  it("lists the seven weekdays from Monday with their periods", () => {
    expect(
      new BusinessHours(fixture).formatWeeklyHours({ locale: "en-GB" })
    ).toEqual([
      {
        weekday: "Monday",
        closed: false,
        periods: [
          { from: "10:00", to: "13:30" },
          { from: "18:00", to: "22:00" }
        ],
        text: "10:00 – 13:30, 18:00 – 22:00"
      },
      { weekday: "Tuesday", closed: true, periods: [], text: "Closed" },
      {
        weekday: "Wednesday",
        closed: false,
        periods: [
          { from: "10:00", to: "13:30" },
          { from: "18:00", to: "22:00" }
        ],
        text: "10:00 – 13:30, 18:00 – 22:00"
      },
      {
        weekday: "Thursday",
        closed: false,
        periods: [
          { from: "10:00", to: "13:30" },
          { from: "18:00", to: "22:00" }
        ],
        text: "10:00 – 13:30, 18:00 – 22:00"
      },
      {
        weekday: "Friday",
        closed: false,
        periods: [
          { from: "10:00", to: "13:30" },
          { from: "18:00", to: "22:00" }
        ],
        text: "10:00 – 13:30, 18:00 – 22:00"
      },
      {
        weekday: "Saturday",
        closed: false,
        periods: [
          { from: "10:00", to: "13:30" },
          { from: "18:00", to: "22:00" }
        ],
        text: "10:00 – 13:30, 18:00 – 22:00"
      },
      {
        weekday: "Sunday",
        closed: false,
        periods: [
          { from: "10:00", to: "13:30" },
          { from: "17:00", to: "20:00" },
          { from: "21:00", to: "24:00" }
        ],
        text: "10:00 – 13:30, 17:00 – 20:00, 21:00 – 24:00"
      }
    ]);
  });

  it("shows the regular week, not the holidays or exceptions", () => {
    // The fixture closes Monday 11 December 2017 as a holiday; the Monday row
    // still shows the weekday's hours.
    const week = new BusinessHours(fixture).formatWeeklyHours({
      locale: "en-GB"
    });
    expect(week[0]).toMatchObject({ closed: false });
    expect(week[0]?.periods).toHaveLength(2);
  });

  it("follows a twelve-hour locale", () => {
    const [monday, , , , , , sunday] = new BusinessHours(
      fixture
    ).formatWeeklyHours({ locale: "en-US" });
    expect(monday).toEqual({
      weekday: "Monday",
      closed: false,
      periods: [
        { from: "10:00 AM", to: "1:30 PM" },
        { from: "6:00 PM", to: "10:00 PM" }
      ],
      text: "10:00 AM – 1:30 PM, 6:00 PM – 10:00 PM"
    });
    // The end of a day is written 24:00 in every locale.
    expect(sunday?.periods[2]).toEqual({ from: "9:00 PM", to: "24:00" });
  });

  it("translates the weekday names with the times", () => {
    const german = new BusinessHours(fixture).formatWeeklyHours({
      locale: "de-DE"
    });
    expect(german.map((day) => day.weekday)).toEqual([
      "Montag",
      "Dienstag",
      "Mittwoch",
      "Donnerstag",
      "Freitag",
      "Samstag",
      "Sonntag"
    ]);
    expect(german[0]?.periods).toEqual([
      { from: "10:00", to: "13:30" },
      { from: "18:00", to: "22:00" }
    ]);
  });

  it("takes the first locale of a list that the platform knows", () => {
    const week = new BusinessHours(fixture).formatWeeklyHours({
      locale: ["xx-Nowhere", "ja-JP"]
    });
    expect(week[0]?.weekday).toBe("月曜日");
    expect(week[0]?.periods[0]).toEqual({ from: "10:00", to: "13:30" });
  });

  it("uses the locale's own numerals and day-parts", () => {
    const arabic = new BusinessHours(fixture).formatWeeklyHours({
      locale: "ar-EG"
    });
    expect(arabic[0]?.weekday).toBe("الاثنين");
    expect(arabic[0]?.periods[0]?.from).toContain("١٠:٠٠");
    const korean = new BusinessHours(fixture).formatWeeklyHours({
      locale: "ko-KR"
    });
    // Korean counts to twelve. Which words mark the halves of the day is the
    // platform's business: older locale data says AM and PM.
    expect(korean[0]?.periods[0]?.from).toMatch(/(?:오전|AM) 10:00$/);
    expect(korean[0]?.periods[0]?.to).toMatch(/(?:오후|PM) 1:30$/);
  });

  it("writes the hour with two digits where the day has twenty-four", () => {
    const week = new BusinessHours(
      everyDay([{ from: "09:00", to: "00:15" }])
    ).formatWeeklyHours({ locale: "en-GB" });
    expect(week[0]?.periods).toEqual([{ from: "09:00", to: "00:15" }]);
  });

  it("never prints a midnight hour as 24", () => {
    const week = new BusinessHours(
      everyDay([{ from: "00:15", to: "01:00" }])
    ).formatWeeklyHours({ locale: "en-US-u-hc-h24" });
    expect(week[0]?.periods).toEqual([{ from: "00:15", to: "01:00" }]);
  });

  it("prints an overnight period with its two wall-clock times", () => {
    const week = new BusinessHours(
      everyDay([{ from: "18:00", to: "03:00" }])
    ).formatWeeklyHours({ locale: "en-GB" });
    expect(week[0]).toMatchObject({
      closed: false,
      periods: [{ from: "18:00", to: "03:00" }],
      text: "18:00 – 03:00"
    });
  });

  it("prints a day that never closes from 00:00 to 24:00", () => {
    expect(
      new BusinessHours(everyDay("open")).formatWeeklyHours({
        locale: "en-GB"
      })[0]?.periods
    ).toEqual([{ from: "00:00", to: "24:00" }]);
    expect(
      new BusinessHours(everyDay("open")).formatWeeklyHours({
        locale: "en-US"
      })[0]?.periods
    ).toEqual([{ from: "12:00 AM", to: "24:00" }]);
  });

  it("shows periods sorted and merged as they are kept", () => {
    const week = new BusinessHours({
      ...everyDay("closed"),
      Monday: [
        { from: "11:00", to: "14:00" },
        { from: "09:00", to: "12:00" }
      ]
    }).formatWeeklyHours({ locale: "en-GB" });
    expect(week[0]?.periods).toEqual([{ from: "09:00", to: "14:00" }]);
  });

  it("takes the word for a closed day from closedLabel", () => {
    const week = new BusinessHours(fixture).formatWeeklyHours({
      locale: "de-DE",
      closedLabel: "Geschlossen"
    });
    expect(week[1]).toEqual({
      weekday: "Dienstag",
      closed: true,
      periods: [],
      text: "Geschlossen"
    });
    expect(week[0]?.text).toBe("10:00 – 13:30, 18:00 – 22:00");
  });

  it("keeps the label the platform cannot supply in the runtime's own locale", () => {
    const week = new BusinessHours(fixture).formatWeeklyHours();
    expect(week).toHaveLength(7);
    expect(week[1]).toMatchObject({
      closed: true,
      periods: [],
      text: "Closed"
    });
    expect(week[0]?.closed).toBe(false);
    expect(week[0]?.text).toContain(", ");
    expect(week).toEqual(
      new BusinessHours(fixture).formatWeeklyHours({ locale: undefined })
    );
  });

  it("falls back to the default label for a label that is not a string", () => {
    const week = new BusinessHours(fixture).formatWeeklyHours({
      closedLabel: 5 as unknown as string
    });
    expect(week[1]?.text).toBe("Closed");
  });

  it("formats the same whatever zone the hours are written in", () => {
    const week = new BusinessHours(
      everyDay([{ from: "00:15", to: "09:00" }], "Pacific/Kiritimati")
    ).formatWeeklyHours({ locale: "en-GB" });
    expect(week[0]?.periods).toEqual([{ from: "00:15", to: "09:00" }]);
  });

  it("lets the platform reject a malformed locale", () => {
    expect(() =>
      new BusinessHours(fixture).formatWeeklyHours({
        locale: "not a locale!"
      })
    ).toThrow(RangeError);
  });

  it("requires a configuration", () => {
    expect(() => new BusinessHours().formatWeeklyHours()).toThrow(
      /not configured/
    );
  });
});

describe("getHolidays", () => {
  const business = new BusinessHours(fixture);

  it("lists the holiday periods that have not ended, oldest first", () => {
    expect(business.getHolidays(utc("2017-12-20T12:00:00Z"))).toEqual([
      { startDate: "2017-12-23", endDate: "2018-01-02" }
    ]);
    expect(business.getHolidays(utc("2017-12-01T12:00:00Z"))).toEqual([
      { startDate: "2017-12-11", endDate: "2017-12-11" },
      { startDate: "2017-12-23", endDate: "2018-01-02" }
    ]);
  });

  it("still lists a period on its last day", () => {
    expect(business.getHolidays(utc("2018-01-02T12:00:00Z"))).toEqual([
      { startDate: "2017-12-23", endDate: "2018-01-02" }
    ]);
    expect(business.getHolidays(utc("2018-01-03T00:00:00Z"))).toEqual([]);
  });

  it("reads `from` in the zone of the hours", () => {
    const amsterdam = (instant: number) =>
      moment.tz(instant, "Europe/Amsterdam").format("YYYY-MM-DD HH:mm");
    // 23:30 UTC on the 10th is already the 11th in Amsterdam, and an hour
    // later it is the 12th.
    expect(amsterdam(utc("2017-12-10T23:30:00Z"))).toBe("2017-12-11 00:30");
    expect(amsterdam(utc("2017-12-11T23:30:00Z"))).toBe("2017-12-12 00:30");
    expect(business.getHolidays(utc("2017-12-10T23:30:00Z"))).toEqual([
      { startDate: "2017-12-11", endDate: "2017-12-11" },
      { startDate: "2017-12-23", endDate: "2018-01-02" }
    ]);
    expect(business.getHolidays(utc("2017-12-11T23:30:00Z"))).toEqual([
      { startDate: "2017-12-23", endDate: "2018-01-02" }
    ]);
  });

  it("defaults to now", () => {
    vi.setSystemTime(utc("2017-12-20T12:00:00Z"));
    expect(business.getHolidays()).toEqual([
      { startDate: "2017-12-23", endDate: "2018-01-02" }
    ]);
    vi.setSystemTime(utc("2019-01-01T12:00:00Z"));
    expect(business.getHolidays()).toEqual([]);
  });

  it("writes the dates in ISO form whatever form they were given in", () => {
    const legacy = new BusinessHours({
      ...everyDay("closed"),
      holidays: ["2017/12/11", "2017-12-14-2017-12-14"]
    });
    expect(legacy.getHolidays(utc("2017-01-01T00:00:00Z"))).toEqual([
      { startDate: "2017-12-11", endDate: "2017-12-11" },
      { startDate: "2017-12-14", endDate: "2017-12-14" }
    ]);
  });

  it("includes days closed by an exception, merged with the holidays", () => {
    const mixed = new BusinessHours({
      ...everyDay("closed"),
      holidays: ["2017-12-23", "2017-12-24-2017-12-25"],
      exceptions: {
        "2017-12-26": "closed",
        "2017-12-28": "closed",
        // A day with its own hours is open, so it is not a holiday.
        "2017-12-27": [{ from: "10:00", to: "12:00" }]
      }
    });
    expect(mixed.getHolidays(utc("2017-12-01T00:00:00Z"))).toEqual([
      { startDate: "2017-12-23", endDate: "2017-12-26" },
      { startDate: "2017-12-28", endDate: "2017-12-28" }
    ]);
  });

  it("is empty without holidays", () => {
    expect(new BusinessHours(everyDay("open")).getHolidays()).toEqual([]);
  });

  it("requires a configuration", () => {
    expect(() => new BusinessHours().getHolidays()).toThrow(/not configured/);
  });
});

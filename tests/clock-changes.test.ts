import moment from "moment-timezone";
import { describe, expect, it } from "vitest";
import {
  BusinessHours,
  type BusinessHoursConfig,
  type DaySchedule
} from "../src/BusinessHours";
import { getZone } from "../src/timezone";

/**
 * Days on which the clock moved by much more than an hour: whole days skipped,
 * three hours won or lost, and midnights that come round again. The hours are
 * the same as anywhere; only the real time is odd.
 *
 * Every instant here was located with a plain `Intl.DateTimeFormat` and
 * checked against moment-timezone, never with the library.
 */

const DAY = 86400000;
const HOUR = 3600000;
const MINUTE = 60000;
const CLOSED = {
  Monday: "closed",
  Tuesday: "closed",
  Wednesday: "closed",
  Thursday: "closed",
  Friday: "closed",
  Saturday: "closed",
  Sunday: "closed"
} as const;

type Weekday = keyof typeof CLOSED;

/** The weekdays from Sunday, to read one off a plain calendar date. */
const FROM_SUNDAY = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
] as const;

/** Every day closed but one. */
function oneDay(
  weekday: Weekday,
  hours: DaySchedule,
  timeZone: string
): BusinessHoursConfig {
  return { ...CLOSED, [weekday]: hours, timeZone };
}

/** The same hours every day. */
function everyDay(hours: DaySchedule, timeZone: string): BusinessHoursConfig {
  const week = Object.fromEntries(
    Object.keys(CLOSED).map((name) => [name, hours])
  ) as Record<Weekday, DaySchedule>;
  return { ...week, timeZone };
}

const instant = (iso: string) => new Date(iso).getTime();

const clocks = new Map<string, Intl.DateTimeFormat>();

/** The wall clock an instant reads in a zone, as "YYYY-MM-DD HH:mm:ss", by the platform alone. */
function wallClock(timeZone: string, at: number | string): string {
  let clock = clocks.get(timeZone);
  if (clock === undefined) {
    clock = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    });
    clocks.set(timeZone, clock);
  }
  const parts = clock.formatToParts(new Date(at));
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

describe("a clock that turns the calendar back over midnight", () => {
  // At 00:01 on Sunday 1 November 2009 the clock in St John's went back to
  // 23:01 on Saturday 31 October.
  const zone = "America/St_Johns";
  const earlySunday = new BusinessHours(
    oneDay("Sunday", [{ from: "00:00", to: "02:00" }], zone)
  );

  it("reads the premise off the platform", () => {
    expect(wallClock(zone, "2009-11-01T02:30:59Z")).toBe("2009-11-01 00:00:59");
    expect(wallClock(zone, "2009-11-01T02:31:00Z")).toBe("2009-10-31 23:01:00");
    expect(wallClock(zone, "2009-11-01T03:00:00Z")).toBe("2009-10-31 23:30:00");
  });

  it("gives the Sunday an opening of three real hours for two on the sign", () => {
    expect(
      earlySunday.getOpeningPeriods(new Date("2009-11-01T06:00:00Z"))
    ).toEqual([
      {
        start: new Date("2009-11-01T02:30:00Z"),
        end: new Date("2009-11-01T05:30:00Z"),
        from: "00:00",
        to: "02:00",
        endsNextDay: false
      }
    ]);
  });

  it("is open while the wall clock still says Saturday", () => {
    expect(earlySunday.isOpenAt(instant("2009-11-01T03:00:00Z"))).toBe(true);
    expect(earlySunday.isClosedNow(instant("2009-11-01T03:00:00Z"))).toBe(
      false
    );
    expect(earlySunday.isOpenAt(instant("2009-11-01T02:30:00Z"))).toBe(true);
    expect(earlySunday.isOpenAt(instant("2009-11-01T02:29:59Z"))).toBe(false);
    expect(earlySunday.isOpenAt(instant("2009-11-01T05:30:00Z"))).toBe(false);
  });

  it("closes and opens again at the instants it lists", () => {
    const during = instant("2009-11-01T03:00:00Z");
    expect(earlySunday.nextClosingHour(during)?.toISOString()).toBe(
      "2009-11-01T05:30:00.000Z"
    );
    // The next Sunday begins at midnight, at the winter offset.
    expect(earlySunday.nextOpeningHour(during)?.toISOString()).toBe(
      "2009-11-08T03:30:00.000Z"
    );
  });

  it("counts the rest of Saturday that comes round again", () => {
    // Half past eleven on Saturday, the second time round: an opening is on,
    // and half an hour of Saturday is still to come.
    const again = instant("2009-11-01T03:00:00Z");
    expect(earlySunday.willBeOpenOn(again, again)).toBe(true);
    expect(earlySunday.isOpenTomorrow(again)).toBe(true);
    // Sunday has begun once already: its midnight is named where it comes again.
    expect(earlySunday.nextOpeningDate(false, again)?.toISOString()).toBe(
      "2009-11-01T03:30:00.000Z"
    );
    // Today counts from its first midnight, as on any day.
    expect(earlySunday.nextOpeningDate(true, again)?.toISOString()).toBe(
      "2009-10-31T02:30:00.000Z"
    );
  });

  it("does not reopen Saturday once its end has struck the first time", () => {
    const allSaturday = new BusinessHours(oneDay("Saturday", "open", zone));
    // Midnight after Saturday struck at 00:00 on Sunday, by the summer offset.
    expect(allSaturday.isOpenAt(instant("2009-11-01T02:29:59Z"))).toBe(true);
    expect(allSaturday.isOpenAt(instant("2009-11-01T03:00:00Z"))).toBe(false);
    const again = instant("2009-11-01T03:00:00Z");
    expect(allSaturday.willBeOpenOn(again, again)).toBe(false);
  });

  it("keeps Saturday's late hours apart from Sunday's", () => {
    const both = new BusinessHours({
      ...CLOSED,
      timeZone: zone,
      Saturday: [{ from: "23:30", to: "23:59" }],
      Sunday: [{ from: "00:00", to: "02:00" }]
    });
    // Saturday's hours begin at 23:30 of the summer offset, at 02:10 UTC.
    expect(both.getOpeningPeriods(new Date("2009-10-31T06:00:00Z"))).toEqual([
      {
        start: new Date("2009-11-01T02:00:00Z"),
        end: new Date("2009-11-01T02:29:00Z"),
        from: "23:30",
        to: "23:59",
        endsNextDay: false
      }
    ]);
    expect(both.isOpenAt(instant("2009-11-01T02:10:00Z"))).toBe(true);
    // Half past eleven on Saturday the second time round is Sunday's opening.
    expect(both.isOpenAt(instant("2009-11-01T03:00:00Z"))).toBe(true);
  });

  it("does not open Saturday again while it is Sunday, before the clock turns back", () => {
    // Half past midnight on Sunday, the first time round: the clock still has
    // to turn back before any of Saturday comes round again.
    const firstTimeRound = instant("2009-11-01T02:30:30Z");
    expect(wallClock(zone, firstTimeRound)).toBe("2009-11-01 00:00:30");
    expect(
      earlySunday.willBeOpenOn(new Date("2009-10-31T12:00:00Z"), firstTimeRound)
    ).toBe(false);
    expect(earlySunday.willBeOpenOn(firstTimeRound, firstTimeRound)).toBe(true);
  });

  it("names a holiday that is open in the part of it that comes round again", () => {
    // Thursday 29 to Saturday 31 October 2009 are holidays. The last of them
    // is open all the same, in the hour that comes round again on Sunday's hours.
    const holidayWeek = new BusinessHours({
      ...oneDay("Sunday", [{ from: "00:00", to: "02:00" }], zone),
      holidays: ["2009-10-29-2009-10-31"]
    });
    // Half past nine on Wednesday morning.
    const wednesday = instant("2009-10-28T12:00:00Z");
    const saturday = new Date("2009-10-31T12:00:00Z");
    expect(wallClock(zone, wednesday)).toBe("2009-10-28 09:30:00");
    expect(wallClock(zone, saturday.getTime())).toBe("2009-10-31 09:30:00");
    expect(holidayWeek.isOnHoliday(saturday)).toBe(true);
    // Thursday has nothing of its own and no part that comes round again.
    expect(holidayWeek.isOpenTomorrow(wednesday)).toBe(false);
    expect(holidayWeek.willBeOpenOn(saturday, wednesday)).toBe(true);
    // The first day that will be open is Saturday, at its first midnight.
    expect(holidayWeek.nextOpeningDate(false, wednesday)?.toISOString()).toBe(
      "2009-10-31T02:30:00.000Z"
    );
  });
});

describe("a day that never happened", () => {
  it("skips 30 December 2011 in Apia, which went from 29 December to 31", () => {
    const zone = "Pacific/Apia";
    const shop = new BusinessHours(
      everyDay([{ from: "09:00", to: "17:00" }], zone)
    );

    expect(wallClock(zone, "2011-12-30T09:59:59Z")).toBe("2011-12-29 23:59:59");
    expect(wallClock(zone, "2011-12-30T10:00:00Z")).toBe("2011-12-31 00:00:00");

    // Thursday 29 December opened at nine and closed at five as usual.
    expect(shop.isOpenAt(instant("2011-12-29T19:30:00Z"))).toBe(true);
    expect(shop.isOpenAt(instant("2011-12-30T03:00:00Z"))).toBe(false);
    // The day between is not there, so the next opening is Saturday's.
    expect(
      shop.nextOpeningHour(instant("2011-12-30T03:00:00Z"))?.toISOString()
    ).toBe("2011-12-30T19:00:00.000Z");
    expect(shop.isOpenAt(instant("2011-12-30T10:00:00Z"))).toBe(false);
    expect(
      shop
        .nextOpeningDate(false, instant("2011-12-30T03:00:00Z"))
        ?.toISOString()
    ).toBe("2011-12-30T10:00:00.000Z");
    expect(shop.getOpeningPeriods(new Date("2011-12-30T12:00:00Z"))).toEqual([
      {
        start: new Date("2011-12-30T19:00:00Z"),
        end: new Date("2011-12-31T03:00:00Z"),
        from: "09:00",
        to: "17:00",
        endsNextDay: false
      }
    ]);
  });

  it("skips 31 December 1994 in Kiritimati, which went from 30 December to 1 January", () => {
    const zone = "Pacific/Kiritimati";
    const shop = new BusinessHours(
      everyDay([{ from: "09:00", to: "17:00" }], zone)
    );
    expect(wallClock(zone, "1994-12-31T09:59:59Z")).toBe("1994-12-30 23:59:59");
    // Half past four on Friday 30 December, the closing time: the next
    // opening is New Year's Day at nine.
    expect(
      shop.nextOpeningHour(instant("1994-12-31T03:00:00Z"))?.toISOString()
    ).toBe("1994-12-31T19:00:00.000Z");
  });
});

describe("three hours won or lost", () => {
  const zone = "Antarctica/Casey";

  it("leaves a minute of two hours from midnight, when 00:01 jumps to 03:01", () => {
    expect(wallClock(zone, "2020-10-03T16:00:59Z")).toBe("2020-10-04 00:00:59");
    expect(wallClock(zone, "2020-10-03T16:01:00Z")).toBe("2020-10-04 03:01:00");
    const twoHours = new BusinessHours(
      oneDay("Sunday", [{ from: "00:00", to: "02:00" }], zone)
    );
    expect(
      twoHours.getOpeningPeriods(new Date("2020-10-04T00:00:00Z"))
    ).toEqual([
      {
        start: new Date("2020-10-03T16:00:00Z"),
        end: new Date("2020-10-03T16:01:00Z"),
        from: "00:00",
        to: "02:00",
        endsNextDay: false
      }
    ]);
  });

  it("leaves half an hour of three hours written across such a jump", () => {
    // 00:30 to 03:00 do not exist: the opening begins at the jump, a minute
    // past midnight, and ends when the clock first reads half past three.
    const afterTheJump = new BusinessHours(
      oneDay("Sunday", [{ from: "00:30", to: "03:30" }], zone)
    );
    expect(
      afterTheJump.getOpeningPeriods(new Date("2020-10-04T00:00:00Z"))
    ).toEqual([
      {
        start: new Date("2020-10-03T16:01:00Z"),
        end: new Date("2020-10-03T16:30:00Z"),
        from: "00:30",
        to: "03:30",
        endsNextDay: false
      }
    ]);
  });

  it("stretches three hours on the sign into six, across a clock that goes back three", () => {
    expect(wallClock(zone, "2020-03-07T15:59:59Z")).toBe("2020-03-08 02:59:59");
    expect(wallClock(zone, "2020-03-07T16:00:00Z")).toBe("2020-03-08 00:00:00");
    expect(wallClock(zone, "2020-03-07T19:00:00Z")).toBe("2020-03-08 03:00:00");
    const threeHours = new BusinessHours(
      oneDay("Sunday", [{ from: "00:00", to: "03:00" }], zone)
    );
    expect(
      threeHours.getOpeningPeriods(new Date("2020-03-08T00:00:00Z"))
    ).toEqual([
      {
        start: new Date("2020-03-07T13:00:00Z"),
        end: new Date("2020-03-07T19:00:00Z"),
        from: "00:00",
        to: "03:00",
        endsNextDay: false
      }
    ]);
    expect(threeHours.isOpenAt(instant("2020-03-07T17:00:00Z"))).toBe(true);
  });
});

describe("a clock that falls back to midnight", () => {
  const zone = "America/Havana";

  it("reads the premise off the platform", () => {
    // Sunday 7 November 2027: at one the clock goes back to midnight of the
    // same day, which has struck once already.
    expect(wallClock(zone, "2027-11-07T03:59:59Z")).toBe("2027-11-06 23:59:59");
    expect(wallClock(zone, "2027-11-07T04:00:00Z")).toBe("2027-11-07 00:00:00");
    expect(wallClock(zone, "2027-11-07T04:59:59Z")).toBe("2027-11-07 00:59:59");
    expect(wallClock(zone, "2027-11-07T05:00:00Z")).toBe("2027-11-07 00:00:00");
    expect(wallClock(zone, "2027-11-07T07:00:00Z")).toBe("2027-11-07 02:00:00");
  });

  it("does not let the hour that comes round again open the day before", () => {
    const earlySunday = new BusinessHours(
      oneDay("Sunday", [{ from: "00:00", to: "02:00" }], zone)
    );
    const fridayNoon = instant("2027-11-05T16:00:00Z");
    const saturdayNoon = instant("2027-11-06T16:00:00Z");
    expect(wallClock(zone, fridayNoon)).toBe("2027-11-05 12:00:00");
    expect(wallClock(zone, saturdayNoon)).toBe("2027-11-06 12:00:00");
    expect(earlySunday.willBeOpenOn(saturdayNoon, fridayNoon)).toBe(false);
    expect(earlySunday.willBeOpenOn(saturdayNoon, saturdayNoon)).toBe(false);
    expect(earlySunday.isOpenTomorrow(fridayNoon)).toBe(false);
    expect(earlySunday.isOpenTomorrow(saturdayNoon)).toBe(true);
    // Sunday is named at its first midnight.
    expect(earlySunday.nextOpeningDate(false, fridayNoon)?.toISOString()).toBe(
      "2027-11-07T04:00:00.000Z"
    );
  });

  it("keeps Sunday open through the hour that comes round again", () => {
    const earlySunday = new BusinessHours(
      oneDay("Sunday", [{ from: "00:00", to: "02:00" }], zone)
    );
    // Two hours on the sign, three in real time: 02:00 strikes only after
    // the clock has come round to midnight again.
    expect(
      earlySunday.getOpeningPeriods(new Date("2027-11-07T12:00:00Z"))
    ).toEqual([
      {
        start: new Date("2027-11-07T04:00:00Z"),
        end: new Date("2027-11-07T07:00:00Z"),
        from: "00:00",
        to: "02:00",
        endsNextDay: false
      }
    ]);
    expect(earlySunday.isOpenAt(instant("2027-11-07T04:30:00Z"))).toBe(true);
    expect(earlySunday.isOpenAt(instant("2027-11-07T05:30:00Z"))).toBe(true);
    expect(earlySunday.isOpenAt(instant("2027-11-07T06:59:59Z"))).toBe(true);
    expect(earlySunday.isOpenAt(instant("2027-11-07T07:00:00Z"))).toBe(false);
    // Half past midnight, the second time round: today is open, tomorrow is not.
    const again = instant("2027-11-07T05:30:00Z");
    expect(wallClock(zone, again)).toBe("2027-11-07 00:30:00");
    expect(earlySunday.willBeOpenOn(again, again)).toBe(true);
    expect(earlySunday.isOpenTomorrow(again)).toBe(false);
    expect(earlySunday.nextOpeningDate(false, again)?.toISOString()).toBe(
      "2027-11-14T05:00:00.000Z"
    );
  });

  it("closes at the first strike of a closing time inside the repeated hour", () => {
    const shortSunday = new BusinessHours(
      oneDay("Sunday", [{ from: "00:00", to: "00:30" }], zone)
    );
    expect(
      shortSunday.getOpeningPeriods(new Date("2027-11-07T12:00:00Z"))
    ).toEqual([
      {
        start: new Date("2027-11-07T04:00:00Z"),
        end: new Date("2027-11-07T04:30:00Z"),
        from: "00:00",
        to: "00:30",
        endsNextDay: false
      }
    ]);
    // Half past midnight the second time round: closed, and the day has nothing left.
    const again = instant("2027-11-07T05:30:00Z");
    expect(shortSunday.isOpenAt(again)).toBe(false);
    expect(shortSunday.willBeOpenOn(again, again)).toBe(false);
  });
});

describe("a day that comes round again after two hours of the next one", () => {
  // At two in the morning of Friday 5 March 2010 the clock at Casey went back
  // three hours, to eleven at night on Thursday 4 March.
  const zone = "Antarctica/Casey";
  // Ten at night on Thursday.
  const thursdayNight = instant("2010-03-04T11:00:00Z");

  it("reads the premise off the platform", () => {
    expect(wallClock(zone, "2010-03-04T12:59:59Z")).toBe("2010-03-04 23:59:59");
    expect(wallClock(zone, "2010-03-04T13:00:00Z")).toBe("2010-03-05 00:00:00");
    expect(wallClock(zone, "2010-03-04T14:59:59Z")).toBe("2010-03-05 01:59:59");
    expect(wallClock(zone, "2010-03-04T15:00:00Z")).toBe("2010-03-04 23:00:00");
    expect(wallClock(zone, "2010-03-04T15:59:59Z")).toBe("2010-03-04 23:59:59");
    expect(wallClock(zone, "2010-03-04T16:00:00Z")).toBe("2010-03-05 00:00:00");
    expect(wallClock(zone, thursdayNight)).toBe("2010-03-04 22:00:00");
  });

  it("counts the hour of Thursday that comes round again only while the business is open in it", () => {
    // Friday's hour from midnight is over at a quarter to one UTC, before
    // Thursday comes round again at three.
    const earlyFriday = new BusinessHours(
      oneDay("Friday", [{ from: "00:00", to: "01:00" }], zone)
    );
    expect(earlyFriday.willBeOpenOn(thursdayNight, thursdayNight)).toBe(false);
    expect(earlyFriday.isOpenTomorrow(thursdayNight)).toBe(true);
    expect(
      earlyFriday.nextOpeningDate(false, thursdayNight)?.toISOString()
    ).toBe("2010-03-04T13:00:00.000Z");
    expect(earlyFriday.isOpenAt(instant("2010-03-04T13:30:00Z"))).toBe(true);
    expect(earlyFriday.isOpenAt(instant("2010-03-04T14:00:00Z"))).toBe(false);
    expect(earlyFriday.isOpenAt(instant("2010-03-04T15:30:00Z"))).toBe(false);

    // Two hours on the sign are three in real time: 02:00 strikes first an
    // hour after Friday's midnight comes round again.
    const longerFriday = new BusinessHours(
      oneDay("Friday", [{ from: "00:00", to: "02:00" }], zone)
    );
    expect(
      longerFriday.getOpeningPeriods(new Date("2010-03-05T06:00:00Z"))
    ).toEqual([
      {
        start: new Date("2010-03-04T13:00:00Z"),
        end: new Date("2010-03-04T18:00:00Z"),
        from: "00:00",
        to: "02:00",
        endsNextDay: false
      }
    ]);
    expect(longerFriday.isOpenAt(instant("2010-03-04T15:30:00Z"))).toBe(true);
    expect(longerFriday.willBeOpenOn(thursdayNight, thursdayNight)).toBe(true);
  });

  it("does not open yesterday while the clock reads Friday, before it turns back", () => {
    // One in the morning of Friday, the first time round.
    const fridayEarly = instant("2010-03-04T14:00:00Z");
    expect(wallClock(zone, fridayEarly)).toBe("2010-03-05 01:00:00");
    const longerFriday = new BusinessHours(
      oneDay("Friday", [{ from: "00:00", to: "02:00" }], zone)
    );
    expect(longerFriday.willBeOpenOn(thursdayNight, fridayEarly)).toBe(false);
    expect(longerFriday.willBeOpenOn(fridayEarly, fridayEarly)).toBe(true);
    // Today counts from its first midnight, as on any day.
    expect(longerFriday.nextOpeningDate(true, fridayEarly)?.toISOString()).toBe(
      "2010-03-04T13:00:00.000Z"
    );
  });

  it("names tomorrow where it comes round again, and not a day sooner", () => {
    // Half past eleven on Thursday, the second time round: Friday has begun
    // once already, and it is Friday's hours that are open.
    const again = instant("2010-03-04T15:30:00Z");
    const longerFriday = new BusinessHours(
      oneDay("Friday", [{ from: "00:00", to: "02:00" }], zone)
    );
    expect(longerFriday.isOpenTomorrow(again)).toBe(true);
    expect(longerFriday.nextOpeningDate(false, again)?.toISOString()).toBe(
      "2010-03-04T16:00:00.000Z"
    );
    // The opening that began at Friday's first midnight closes when 02:00
    // first strikes: an hour after Friday comes round again.
    expect(longerFriday.isOpenAt(again)).toBe(true);
    expect(longerFriday.nextClosingHour(again)?.toISOString()).toBe(
      "2010-03-04T18:00:00.000Z"
    );
  });

  it("sees a holiday, and an exception on it, in the part that comes round again", () => {
    const office = {
      ...oneDay("Thursday", [{ from: "09:00", to: "17:00" }], zone)
    };
    // Ten at night on Thursday: the day's own hours are over.
    expect(
      new BusinessHours(office).willBeOpenOn(thursdayNight, thursdayNight)
    ).toBe(false);
    // Friday a holiday: nothing opens in the hour of Thursday that comes round again.
    const closed = { ...office, holidays: ["2010-03-05"] };
    expect(
      new BusinessHours(closed).willBeOpenOn(thursdayNight, thursdayNight)
    ).toBe(false);
    expect(
      new BusinessHours(closed)
        .nextOpeningDate(false, thursdayNight)
        ?.toISOString()
    ).toBe("2010-03-10T16:00:00.000Z");
    // An exception opens the holiday, and with it that hour of Thursday.
    const opened = {
      ...closed,
      exceptions: { "2010-03-05": [{ from: "00:00", to: "02:00" }] }
    };
    const business = new BusinessHours(opened);
    expect(business.isOnHoliday(new Date("2010-03-05T06:00:00Z"))).toBe(true);
    expect(business.willBeOpenOn(thursdayNight, thursdayNight)).toBe(true);
    // Monday at noon, with Wednesday to Friday holidays as well: Thursday is
    // the first day that will be open, in the hour that comes round again.
    const monday = instant("2010-03-01T01:00:00Z");
    expect(wallClock(zone, monday)).toBe("2010-03-01 12:00:00");
    const week = new BusinessHours({
      ...office,
      holidays: ["2010-03-03-2010-03-05"],
      exceptions: { "2010-03-05": [{ from: "00:00", to: "02:00" }] }
    });
    expect(week.willBeOpenOn(new Date("2010-03-04T06:00:00Z"), monday)).toBe(
      true
    );
    expect(week.nextOpeningDate(false, monday)?.toISOString()).toBe(
      "2010-03-03T13:00:00.000Z"
    );
  });
});

describe("every midnight since 1900 that comes round again", () => {
  /**
   * The clock changes after which a midnight has struck already: the clock
   * turns the calendar back over it, as St John's did until 2010, or falls
   * back to midnight of the same date, as Havana does. They are found on
   * moment's list of changes and read with the platform's clock, which is the
   * one the library goes by. That list stops in 2499 and has a change or two
   * fewer than the platform; the years before it show the same ways the clock
   * can move many times over.
   */
  const midnightsAgain = moment.tz.names().flatMap((name) => {
    const untils = moment.tz.zone(name)?.untils ?? [];
    return untils
      .filter((t) => Number.isFinite(t) && t >= Date.UTC(1900, 0, 1))
      .map((t) => ({
        name,
        t,
        before: wallClock(name, t - 1),
        after: wallClock(name, t)
      }))
      .filter(({ before, after }) => after < before)
      .map((change) => ({
        ...change,
        dateBack: change.after.slice(0, 10) < change.before.slice(0, 10)
      }))
      .filter(({ after, dateBack }) => dateBack || after.endsWith("00:00:00"));
  });
  // What the library answers depends on the clock alone, so one change for
  // each way the clock can fall back to midnight stands for all.
  const toMidnight = new Map<string, (typeof midnightsAgain)[number]>();
  for (const change of midnightsAgain) {
    if (!change.dateBack) {
      const shape = `${change.before.slice(11)} -> ${change.after.slice(11)}`;
      if (!toMidnight.has(shape)) {
        toMidnight.set(shape, change);
      }
    }
  }
  const swept = [
    ...midnightsAgain.filter((change) => change.dateBack),
    ...toMidnight.values()
  ];

  // One weekday open, with hours that differ in how they meet a midnight:
  // all day, from midnight, briefly from midnight, late in the evening, and
  // across midnight.
  const schedules: DaySchedule[] = [
    "open",
    [{ from: "00:00", to: "02:00" }],
    [{ from: "00:00", to: "01:00" }],
    [{ from: "23:30", to: "23:59" }],
    [{ from: "18:00", to: "04:00" }]
  ];
  const offsets = [
    -12 * HOUR,
    -HOUR,
    -MINUTE,
    -1,
    0,
    1,
    MINUTE,
    HOUR,
    12 * HOUR
  ];
  // Asked three and four days before the change as well, with holidays: the
  // walk to the next opening then starts inside them.
  const daysBefore = [-4 * DAY, -3 * DAY];

  const dates = new Map<string, string>();

  /** A date so many days away, as a plain calendar date. */
  const addDays = (date: string, days: number) => {
    const key = `${date}|${days}`;
    let found = dates.get(key);
    if (found === undefined) {
      found = new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY)
        .toISOString()
        .slice(0, 10);
      dates.set(key, found);
    }
    return found;
  };

  /** The weekday of a plain calendar date; 1 January 1970 was a Thursday. */
  const weekdayOf = (date: string) =>
    FROM_SUNDAY[
      (((Math.round(Date.parse(`${date}T00:00:00Z`) / DAY) + 4) % 7) + 7) % 7
    ] as Weekday;

  const clockChanges = new Map<string, number[]>();

  /** The clock changes of a zone that moment knows, as instants. */
  const changesOf = (zone: string) => {
    let found = clockChanges.get(zone);
    if (found === undefined) {
      found = (moment.tz.zone(zone)?.untils ?? []).filter(Number.isFinite);
      clockChanges.set(zone, found);
    }
    return found;
  };

  const strikes = new Map<string, number[]>();

  /** The instants at which a date's midnight strikes in a zone, by the zone engine, which the oracle tests check against moment-timezone. */
  const midnightsOf = (zone: string, date: string) => {
    const key = `${zone}|${date}`;
    let found = strikes.get(key);
    if (found === undefined) {
      found = getZone(zone).instantsForWall(Date.parse(`${date}T00:00:00Z`));
      strikes.set(key, found);
    }
    return found;
  };

  const lastOpen = new Map<string, number>();

  /**
   * The last instant at which the clock reads the date while the business is
   * open, or minus infinity: the README's definition of a day that will be
   * open, read off the periods the library lists and the clock the platform
   * keeps. Only a day that `hasHours` names can list periods. Inside a period
   * the date changes only at a clock change or at a midnight, so the instant
   * before each of them, and the last of the period, are the ones to look at.
   */
  function lastOpenInstant(
    business: BusinessHours,
    zone: string,
    key: string,
    hasHours: (date: string) => boolean,
    date: string
  ): number {
    const id = `${key}|${date}`;
    const known = lastOpen.get(id);
    if (known !== undefined) {
      return known;
    }
    const edges = [
      ...changesOf(zone),
      ...[-2, -1, 0, 1, 2].flatMap((offset) =>
        midnightsOf(zone, addDays(date, offset))
      )
    ];
    let last = Number.NEGATIVE_INFINITY;
    // A period of one of these three days can read the date.
    for (const offset of [-1, 0, 1]) {
      const day = addDays(date, offset);
      const midnight = hasHours(day) ? midnightsOf(zone, day)[0] : undefined;
      // A day the calendar skipped has no midnight.
      if (midnight === undefined) {
        continue;
      }
      for (const period of business.getOpeningPeriods(midnight + 12 * HOUR)) {
        const start = period.start.getTime();
        const end = period.end.getTime();
        const inside = edges.filter((edge) => start < edge && edge < end);
        for (const at of [
          start,
          ...inside.flatMap((edge) => [edge - 1, edge]),
          end - 1
        ]) {
          if (wallClock(zone, at).startsWith(date)) {
            last = Math.max(last, at);
          }
        }
      }
    }
    lastOpen.set(id, last);
    return last;
  }

  /**
   * The periods the business lists that can hold the instant: those of the
   * wall day of the instant and of the days next to it, on its open weekday.
   */
  function periodsAround(
    business: BusinessHours,
    zone: string,
    hasHours: (date: string) => boolean,
    now: number
  ) {
    const today = wallClock(zone, now).slice(0, 10);
    return [-1, 0, 1].flatMap((offset) => {
      const day = addDays(today, offset);
      const midnight = hasHours(day) ? midnightsOf(zone, day)[0] : undefined;
      return midnight === undefined
        ? []
        : business.getOpeningPeriods(midnight + 12 * HOUR);
    });
  }

  // The sweeps collect what differs from the expected answer, and fail with
  // the list at the end: one expectation per answer would take longer than
  // the answers themselves. They take seconds here, and more on a slow machine.
  const SWEEP = 60000;
  const differences: string[] = [];
  const check = (where: string, actual: unknown, expected: unknown) => {
    if (actual !== expected) {
      differences.push(
        `${where}: ${String(actual)}, where ${String(expected)} was expected`
      );
    }
  };

  it("finds both kinds, and the calendar was last turned back in 2010", () => {
    const dateBack = midnightsAgain.filter((change) => change.dateBack);
    expect(dateBack.length).toBeGreaterThan(50);
    expect(Math.max(...dateBack.map(({ t }) => t))).toBe(
      Date.parse("2010-11-07T03:01:00Z")
    );
    expect(midnightsAgain.length - dateBack.length).toBeGreaterThan(400);
    expect(toMidnight.size).toBeGreaterThan(3);
  });

  it(
    "leaves the business open exactly inside the periods it lists",
    () => {
      for (const { name, t } of swept) {
        for (const hours of schedules) {
          for (const weekday of Object.keys(CLOSED) as Weekday[]) {
            const business = new BusinessHours(oneDay(weekday, hours, name));
            const hasHours = (date: string) => weekdayOf(date) === weekday;
            for (const offset of offsets) {
              const now = t + offset;
              check(
                `${name} at ${new Date(t).toISOString()}, ${weekday} ${JSON.stringify(hours)}, ${offset} ms after`,
                business.isOpenAt(now),
                periodsAround(business, name, hasHours, now).some(
                  (period) =>
                    period.start.getTime() <= now && now < period.end.getTime()
                )
              );
            }
          }
        }
      }
      expect(differences).toEqual([]);
      differences.length = 0;
    },
    SWEEP
  );

  it(
    "names as open exactly the days, today and later, with an open instant still to come",
    () => {
      for (const { name, t } of swept) {
        const changed = wallClock(name, t).slice(0, 10);
        const firstHoliday = addDays(changed, -3);
        // A business open the day before the change, on it, or the day after.
        for (const hours of schedules) {
          for (const around of [-1, 0, 1]) {
            const weekday = weekdayOf(addDays(changed, around));
            const plain = oneDay(weekday, hours, name);
            // The same with the four days up to the change as holidays, which
            // the walk to the next opening jumps over: asked from further off.
            const holidays = {
              ...plain,
              holidays: [`${firstHoliday}-${changed}`]
            };
            const variants: [
              BusinessHoursConfig,
              string,
              number[],
              (date: string) => boolean
            ][] = [
              [plain, "", offsets, (date) => weekdayOf(date) === weekday],
              [
                holidays,
                ", with holidays",
                daysBefore,
                (date) =>
                  weekdayOf(date) === weekday &&
                  (date < firstHoliday || date > changed)
              ]
            ];
            for (const [config, note, asked, hasHours] of variants) {
              const business = new BusinessHours(config);
              const key = `${name}|${weekday}|${JSON.stringify(hours)}${note}`;
              for (const offset of asked) {
                const now = t + offset;
                const today = wallClock(name, now).slice(0, 10);
                const where = `${name} at ${new Date(t).toISOString()}, ${weekday} ${JSON.stringify(hours)}${note}, ${offset} ms after`;
                // A past day is never open.
                const openOn = (date: string) =>
                  date >= today &&
                  lastOpenInstant(business, name, key, hasHours, date) >= now;
                for (const days of [-1, 0, 1, 2, 3]) {
                  const date = addDays(today, days);
                  // A day the calendar skipped has no midnight to ask by.
                  const midnight = midnightsOf(name, date)[0];
                  if (midnight !== undefined) {
                    check(
                      `${where}: ${date}`,
                      business.willBeOpenOn(midnight + 12 * HOUR, now),
                      openOn(date)
                    );
                  }
                }
                check(
                  `${where}: tomorrow`,
                  business.isOpenTomorrow(now),
                  openOn(addDays(today, 1))
                );
                check(
                  `${where}: the day after tomorrow`,
                  business.isOpenAfterTomorrow(now),
                  openOn(addDays(today, 2))
                );
                if (business.isOpenAt(now)) {
                  check(
                    `${where}: open now`,
                    business.willBeOpenOn(now, now),
                    true
                  );
                }
                for (const includeToday of [false, true]) {
                  // The first day from today, or from tomorrow, with an open
                  // instant still to come; two weeks off is as far as the
                  // library looks.
                  let first: string | null = null;
                  for (let days = includeToday ? 0 : 1; days <= 14; days++) {
                    if (openOn(addDays(today, days))) {
                      first = addDays(today, days);
                      break;
                    }
                  }
                  // Today, and a day not begun yet, at their first midnight; a
                  // day begun already, because the clock was turned back, where
                  // it comes round again.
                  const found = first === null ? [] : midnightsOf(name, first);
                  const expected =
                    first === null
                      ? null
                      : first === today
                        ? found[0]
                        : (found.find((strike) => strike >= now) ?? null);
                  check(
                    `${where}: next opening date from ${includeToday ? "today" : "tomorrow"}`,
                    business.nextOpeningDate(includeToday, now)?.getTime() ??
                      null,
                    expected
                  );
                }
              }
            }
          }
        }
      }
      expect(differences).toEqual([]);
    },
    SWEEP
  );
});

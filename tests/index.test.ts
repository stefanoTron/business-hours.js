import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi
} from "vitest";
import businessHours, {
  BusinessHours,
  BusinessHoursConfigError,
  businessHours as shared
} from "../src/index";
import type {
  BusinessHoursConfig,
  DateInput,
  DaySchedule,
  FormatWeeklyHoursOptions,
  HolidayPeriod,
  OpeningHoursInterval,
  OpeningPeriod,
  WeekdayHours
} from "../src/index";
import fixture from "./fixtures/hours.json";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2017-10-02T10:30:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the package entry", () => {
  it("starts as one shared instance that is not configured", () => {
    expect(businessHours).toBe(shared);
    expect(businessHours).toBeInstanceOf(BusinessHours);
    expect(() => businessHours.isOpenNow()).toThrow(/not configured/);
  });

  it("configures the shared instance like any other", () => {
    // Monday 2 October 2017, 12:30 in Amsterdam: open until 13:30.
    businessHours.init(fixture);
    expect(businessHours.timeZone).toBe("Europe/Amsterdam");
    expect(businessHours.isOpenNow()).toBe(true);
    expect(businessHours.nextClosingHour()).toEqual(
      new Date(Date.parse("2017-10-02T11:30:00Z"))
    );
  });

  it("does not tie a private instance to the shared one", () => {
    businessHours.init(fixture);
    const own = new BusinessHours({
      ...fixture,
      Monday: "closed"
    });
    expect(own.isOpenNow()).toBe(false);
    expect(businessHours.isOpenNow()).toBe(true);
    expect(new BusinessHours(fixture)).not.toBe(businessHours);
  });

  it("exposes the configuration error and keeps the hours a failed init had", () => {
    businessHours.init(fixture);
    expect(new BusinessHoursConfigError(["a"]).name).toBe(
      "BusinessHoursConfigError"
    );
    expect(() => businessHours.init({ Monday: "clsoed" } as never)).toThrow(
      BusinessHoursConfigError
    );
    expect(businessHours.isOpenNow()).toBe(true);
  });
});

describe("the exported types", () => {
  it("name the shared instance a BusinessHours", () => {
    expectTypeOf(businessHours).toEqualTypeOf<BusinessHours>();
  });

  it("keep the configuration shapes", () => {
    expectTypeOf<BusinessHoursConfig["Monday"]>().toEqualTypeOf<DaySchedule>();
    expectTypeOf<OpeningHoursInterval>().toEqualTypeOf<{
      from: string;
      to: string;
    }>();
    expectTypeOf<BusinessHoursConfig["holidays"]>().toEqualTypeOf<
      readonly string[] | undefined
    >();
    expectTypeOf<BusinessHoursConfig["timeZone"]>().toEqualTypeOf<
      string | undefined
    >();
  });

  it("keep the answer shapes", () => {
    expectTypeOf<DateInput>().toEqualTypeOf<
      Date | number | { valueOf(): number }
    >();
    expectTypeOf<OpeningPeriod["start"]>().toEqualTypeOf<Date>();
    expectTypeOf<OpeningPeriod["endsNextDay"]>().toEqualTypeOf<boolean>();
    expectTypeOf<HolidayPeriod>().toEqualTypeOf<{
      startDate: string;
      endDate: string;
    }>();
    expectTypeOf<WeekdayHours["periods"][number]>().toEqualTypeOf<{
      from: string;
      to: string;
    }>();
    expectTypeOf<WeekdayHours["text"]>().toEqualTypeOf<string>();
    expectTypeOf<FormatWeeklyHoursOptions["closedLabel"]>().toEqualTypeOf<
      string | undefined
    >();
  });

  it("flow through the methods", () => {
    expectTypeOf(businessHours.getHolidays).returns.toEqualTypeOf<
      HolidayPeriod[]
    >();
    expectTypeOf(businessHours.formatWeeklyHours).returns.toEqualTypeOf<
      WeekdayHours[]
    >();
    expectTypeOf(
      businessHours.nextOpeningHour
    ).returns.toEqualTypeOf<Date | null>();
    expectTypeOf(businessHours.willBeOpenOn)
      .parameter(0)
      .toEqualTypeOf<DateInput>();
    expectTypeOf(businessHours.isOpenNow)
      .parameter(0)
      .toEqualTypeOf<DateInput | undefined>();
  });

  it("accept a JSON file as the configuration", () => {
    // Importing JSON widens "closed" to string; the type leaves room for it.
    const config: BusinessHoursConfig = fixture;
    expectTypeOf(config).not.toBeNever();
    expect(new BusinessHours(config).timeZone).toBe("Europe/Amsterdam");
  });
});

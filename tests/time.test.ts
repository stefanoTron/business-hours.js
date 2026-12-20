import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MAX_DAY_NUMBER,
  MAX_YEAR,
  MIN_DAY_NUMBER,
  MIN_YEAR,
  MS_PER_DAY,
  MINUTES_PER_DAY,
  civilFromDayNumber,
  dayNumberFrom,
  daysInMonth,
  formatTimeOfDay,
  isLeapYear,
  isValidCivilDate,
  isoDate,
  isoWeekday
} from "../src/time";

describe("dayNumberFrom", () => {
  it("counts days since 1970-01-01", () => {
    expect(dayNumberFrom(1970, 1, 1)).toBe(0);
    expect(dayNumberFrom(1970, 1, 2)).toBe(1);
    expect(dayNumberFrom(1969, 12, 31)).toBe(-1);
    expect(dayNumberFrom(2026, 12, 14)).toBe(20801);
  });

  it("accounts for leap years", () => {
    expect(dayNumberFrom(2024, 3, 1) - dayNumberFrom(2024, 2, 28)).toBe(2);
    expect(dayNumberFrom(1900, 3, 1) - dayNumberFrom(1900, 2, 28)).toBe(1);
    expect(dayNumberFrom(2000, 3, 1) - dayNumberFrom(2000, 2, 28)).toBe(2);
  });

  it("agrees with Date.UTC for every month of a wide range of years", () => {
    for (let year = 100; year <= 9999; year += 331) {
      for (let month = 0; month < 12; month++) {
        const expected = Date.UTC(year, month, 15) / MS_PER_DAY;
        expect(dayNumberFrom(year, month + 1, 15)).toBe(expected);
      }
    }
  });

  it("does not depend on Date's two-digit-year quirk", () => {
    expect(dayNumberFrom(100, 1, 1)).toBe(MIN_DAY_NUMBER);
    expect(dayNumberFrom(9999, 12, 31)).toBe(MAX_DAY_NUMBER);
  });
});

describe("civilFromDayNumber", () => {
  it("is the inverse of dayNumberFrom", () => {
    expect(civilFromDayNumber(0)).toEqual({ year: 1970, month: 1, day: 1 });
    expect(civilFromDayNumber(-1)).toEqual({ year: 1969, month: 12, day: 31 });
    expect(civilFromDayNumber(20801)).toEqual({
      year: 2026,
      month: 12,
      day: 14
    });
    expect(civilFromDayNumber(MIN_DAY_NUMBER)).toEqual({
      year: 100,
      month: 1,
      day: 1
    });
    expect(civilFromDayNumber(MAX_DAY_NUMBER)).toEqual({
      year: 9999,
      month: 12,
      day: 31
    });
  });

  it("round-trips any day number in the supported range", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: MIN_DAY_NUMBER, max: MAX_DAY_NUMBER }),
        (dayNumber) => {
          const { year, month, day } = civilFromDayNumber(dayNumber);
          expect(dayNumberFrom(year, month, day)).toBe(dayNumber);
        }
      ),
      { numRuns: 5000 }
    );
  });

  it("keeps every component in range", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: MIN_DAY_NUMBER, max: MAX_DAY_NUMBER }),
        (dayNumber) => {
          const { year, month, day } = civilFromDayNumber(dayNumber);
          expect(month).toBeGreaterThanOrEqual(1);
          expect(month).toBeLessThanOrEqual(12);
          expect(day).toBeGreaterThanOrEqual(1);
          expect(day).toBeLessThanOrEqual(daysInMonth(year, month));
        }
      ),
      { numRuns: 5000 }
    );
  });
});

describe("isoWeekday", () => {
  it("numbers Monday 1 to Sunday 7", () => {
    expect(isoWeekday(0)).toBe(4);
    expect(isoWeekday(20801)).toBe(1);
    expect(isoWeekday(20807)).toBe(7);
    expect(isoWeekday(-1)).toBe(3);
  });

  it("agrees with Date.getUTCDay", () => {
    for (let dayNumber = 20801; dayNumber < 20801 + 400; dayNumber += 7) {
      const date = new Date(dayNumber * MS_PER_DAY);
      const expected = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
      expect(isoWeekday(dayNumber)).toBe(expected);
    }
  });
});

describe("daysInMonth and isLeapYear", () => {
  it("returns the length of the month", () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2026, 11)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
    expect(daysInMonth(2026, 4)).toBe(30);
  });

  it("rejects months outside 1 to 12", () => {
    expect(() => daysInMonth(2026, 0)).toThrow(RangeError);
    expect(() => daysInMonth(2026, 13)).toThrow(RangeError);
  });

  it("applies the Gregorian leap rule", () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2023)).toBe(false);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });
});

describe("isValidCivilDate", () => {
  it("accepts real calendar dates", () => {
    expect(isValidCivilDate(2017, 12, 11)).toBe(true);
    expect(isValidCivilDate(2024, 2, 29)).toBe(true);
    expect(isValidCivilDate(MIN_YEAR, 1, 1)).toBe(true);
    expect(isValidCivilDate(MAX_YEAR, 12, 31)).toBe(true);
  });

  it("rejects dates that do not exist", () => {
    expect(isValidCivilDate(2017, 2, 30)).toBe(false);
    expect(isValidCivilDate(2023, 2, 29)).toBe(false);
    expect(isValidCivilDate(2017, 0, 10)).toBe(false);
    expect(isValidCivilDate(2017, 13, 10)).toBe(false);
    expect(isValidCivilDate(2017, 1, 0)).toBe(false);
    expect(isValidCivilDate(2017, 12, 32)).toBe(false);
  });

  it("rejects years outside 100 to 9999 and non-integers", () => {
    expect(isValidCivilDate(99, 1, 1)).toBe(false);
    expect(isValidCivilDate(10000, 1, 1)).toBe(false);
    expect(isValidCivilDate(2017.5, 1, 1)).toBe(false);
    expect(isValidCivilDate(2017, 1, 1.5)).toBe(false);
    expect(isValidCivilDate(Number.NaN, 1, 1)).toBe(false);
  });
});

describe("formatTimeOfDay", () => {
  it("formats minutes since midnight as HH:MM", () => {
    expect(formatTimeOfDay(0)).toBe("00:00");
    expect(formatTimeOfDay(615)).toBe("10:15");
    expect(formatTimeOfDay(1439)).toBe("23:59");
    expect(formatTimeOfDay(1440)).toBe("24:00");
  });

  it("rejects values outside 0 to 1440", () => {
    expect(() => formatTimeOfDay(-1)).toThrow(RangeError);
    expect(() => formatTimeOfDay(1441)).toThrow(RangeError);
    expect(() => formatTimeOfDay(1.5)).toThrow(RangeError);
  });
});

describe("isoDate", () => {
  it("formats a day number as YYYY-MM-DD", () => {
    expect(isoDate(20801)).toBe("2026-12-14");
    expect(isoDate(0)).toBe("1970-01-01");
    expect(isoDate(-1)).toBe("1969-12-31");
    expect(isoDate(MIN_DAY_NUMBER)).toBe("0100-01-01");
    expect(isoDate(dayNumberFrom(2017, 2, 3))).toBe("2017-02-03");
  });
});

describe("constants", () => {
  it("are consistent with each other", () => {
    expect(MS_PER_DAY).toBe(86400000);
    expect(MINUTES_PER_DAY).toBe(1440);
    expect(MIN_YEAR).toBe(100);
    expect(MAX_YEAR).toBe(9999);
    expect(MAX_DAY_NUMBER - MIN_DAY_NUMBER).toBe(
      dayNumberFrom(9999, 12, 31) - dayNumberFrom(100, 1, 1)
    );
  });
});

import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InvalidTimeZoneError,
  getZone,
  localTimeZoneName,
  parseWallTime,
  readWallTime,
  wallTimeAsUtcMs,
  wallTimeFromParts,
  type WallTime
} from "../src/timezone";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const amsterdam = () => getZone("Europe/Amsterdam");

/** A wall-clock time expressed as if it were UTC, which is how the engine takes it. */
const wall = (
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0
) => Date.UTC(year, month - 1, day, hour, minute, second, millisecond);

describe("getZone", () => {
  it("returns the same zone for the same name", () => {
    expect(getZone("Europe/Amsterdam")).toBe(getZone("Europe/Amsterdam"));
  });

  it("exposes the name it was created with", () => {
    expect(amsterdam().name).toBe("Europe/Amsterdam");
  });

  it("keeps a hundred spellings of a zone name, then starts over", () => {
    // The cache is keyed by the spelling given, and a name may be spelled in
    // more ways than any caller needs.
    const letters = "Europe/Amsterdam".split("");
    const spelling = (mask: number) =>
      letters
        .map((letter, index) =>
          /[a-z]/i.test(letter) && (mask >> index) & 1
            ? letter.toUpperCase()
            : letter.toLowerCase()
        )
        .join("");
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
    getZone("Europe/Amsterdam");
    const before = built;
    for (let i = 0; i < 100; i++) {
      const name = spelling(i * 77);
      const zone = getZone(name);
      expect(zone.name).toBe(name);
      expect(typeof zone.offsetAt(0)).toBe("number");
    }
    expect(built - before).toBe(100);
    // Let go of with the others, and as good when built again.
    expect(getZone("Europe/Amsterdam").name).toBe("Europe/Amsterdam");
    expect(built - before).toBe(101);
  });

  it("rejects an unknown zone name with a descriptive error", () => {
    let caught: unknown;
    try {
      getZone("Mars/Olympus_Mons");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(InvalidTimeZoneError);
    expect(caught).toBeInstanceOf(RangeError);
    const zoneError = caught as InvalidTimeZoneError;
    expect(zoneError.name).toBe("InvalidTimeZoneError");
    expect(zoneError.timeZone).toBe("Mars/Olympus_Mons");
    expect(zoneError.message).toContain("Mars/Olympus_Mons");
  });
});

describe("localTimeZoneName", () => {
  it("is the zone the platform resolves to", () => {
    expect(localTimeZoneName()).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone
    );
  });

  it("falls back to UTC when the platform reports no zone", () => {
    vi.spyOn(
      Intl.DateTimeFormat.prototype,
      "resolvedOptions"
    ).mockReturnValueOnce({} as Intl.ResolvedDateTimeFormatOptions);
    expect(localTimeZoneName()).toBe("UTC");
  });
});

describe("wallTimeAt", () => {
  it("reads the wall clock of an instant in the zone", () => {
    expect(
      amsterdam().wallTimeAt(Date.parse("2026-06-11T12:32:01.250Z"))
    ).toEqual({
      year: 2026,
      month: 6,
      day: 11,
      hour: 14,
      minute: 32,
      second: 1,
      millisecond: 250
    });
  });

  it("reads midnight as hour 0, never 24", () => {
    expect(
      amsterdam().wallTimeAt(Date.parse("2026-06-11T22:00:00.000Z")).hour
    ).toBe(0);
    expect(
      amsterdam().wallTimeAt(Date.parse("2026-06-11T22:00:00.000Z")).day
    ).toBe(12);
  });

  it("works at both ends of the instant range, keeping the era", () => {
    expect(amsterdam().wallTimeAt(8.64e15 - 1).year).toBe(275760);
    const beforeYearOne = amsterdam().wallTimeAt(-8.64e15);
    expect(beforeYearOne.year).toBeLessThan(0);
    expect(beforeYearOne.month).toBe(4);
  });

  it("lets the platform's error through for an invalid instant", () => {
    expect(() => amsterdam().wallTimeAt(Number.NaN)).toThrow(RangeError);
    expect(() => amsterdam().wallTimeAt(8.64e15 + 1)).toThrow(RangeError);
  });
});

describe("offsetAt", () => {
  it("returns the offset in milliseconds, zone time minus UTC", () => {
    expect(
      getZone("Asia/Kolkata").offsetAt(Date.parse("2026-06-11T12:32:01.250Z"))
    ).toBe(19800000);
    expect(amsterdam().offsetAt(Date.parse("2026-06-11T12:32:01.250Z"))).toBe(
      7200000
    );
    expect(amsterdam().offsetAt(Date.parse("2026-01-15T12:32:01.250Z"))).toBe(
      3600000
    );
    expect(
      getZone("America/St_Johns").offsetAt(Date.parse("2026-01-15T12:00:00Z"))
    ).toBe(-12600000);
    expect(
      getZone("Pacific/Chatham").offsetAt(Date.parse("2026-06-11T12:00:00Z"))
    ).toBe(45900000);
  });
});

describe("instantsForWall", () => {
  it("resolves an unambiguous wall time to one instant", () => {
    expect(amsterdam().instantsForWall(wall(2021, 6, 11, 14, 32))).toEqual([
      Date.parse("2021-06-11T12:32:00Z")
    ]);
  });

  describe("on the night clocks spring forward (2021-03-28, 02:00 becomes 03:00)", () => {
    const jump = Date.parse("2021-03-28T01:00:00Z");

    it("maps a nonexistent wall time to the instant of the jump", () => {
      expect(amsterdam().instantsForWall(wall(2021, 3, 28, 2, 30))).toEqual([
        jump
      ]);
    });

    it("treats the whole missing hour, up to its last millisecond, the same way", () => {
      expect(amsterdam().instantsForWall(wall(2021, 3, 28, 2, 0))).toEqual([
        jump
      ]);
      expect(
        amsterdam().instantsForWall(wall(2021, 3, 28, 2, 59, 59, 999))
      ).toEqual([jump]);
    });

    it("leaves the last instant before the gap and the first after it where they are", () => {
      expect(
        amsterdam().instantsForWall(wall(2021, 3, 28, 1, 59, 59, 999))
      ).toEqual([Date.parse("2021-03-28T00:59:59.999Z")]);
      expect(amsterdam().instantsForWall(wall(2021, 3, 28, 3, 0))).toEqual([
        jump
      ]);
    });

    it("shortens a period that crosses the gap and empties one inside it", () => {
      const zone = amsterdam();
      const first = (h: number, m: number) =>
        zone.instantsForWall(wall(2021, 3, 28, h, m))[0]!;
      expect(first(3, 30) - first(1, 30)).toBe(3600000);
      expect(first(2, 30) - first(2, 0)).toBe(0);
    });
  });

  describe("on the night clocks fall back (2021-10-31, 03:00 becomes 02:00)", () => {
    const hour = 3600000;

    it("returns both occurrences of an ambiguous wall time, earlier first", () => {
      expect(amsterdam().instantsForWall(wall(2021, 10, 31, 2, 30))).toEqual([
        Date.parse("2021-10-31T00:30:00Z"),
        Date.parse("2021-10-31T01:30:00Z")
      ]);
    });

    it("covers the whole repeated hour, including its last millisecond", () => {
      expect(amsterdam().instantsForWall(wall(2021, 10, 31, 2, 0))).toEqual([
        Date.parse("2021-10-31T00:00:00Z"),
        Date.parse("2021-10-31T01:00:00Z")
      ]);
      expect(
        amsterdam().instantsForWall(wall(2021, 10, 31, 2, 59, 59, 999))
      ).toEqual([
        Date.parse("2021-10-31T00:59:59.999Z"),
        Date.parse("2021-10-31T01:59:59.999Z")
      ]);
    });

    it("returns one instant just before and just after the repeated hour", () => {
      expect(
        amsterdam().instantsForWall(wall(2021, 10, 31, 1, 59, 59, 999))
      ).toEqual([Date.parse("2021-10-30T23:59:59.999Z")]);
      expect(amsterdam().instantsForWall(wall(2021, 10, 31, 3, 0))).toEqual([
        Date.parse("2021-10-31T02:00:00Z")
      ]);
    });

    it("gives a period across the repeated hour the extra hour", () => {
      const zone = amsterdam();
      const first = (h: number, m: number) =>
        zone.instantsForWall(wall(2021, 10, 31, h, m))[0]!;
      expect(first(3, 30) - first(1, 30)).toBe(3 * hour);
    });
  });

  it("resolves zones whose transitions are not a whole hour", () => {
    const lordHowe = getZone("Australia/Lord_Howe");
    expect(lordHowe.instantsForWall(wall(2021, 10, 3, 2, 15))).toEqual([
      Date.parse("2021-10-02T15:30:00Z")
    ]);
    expect(lordHowe.instantsForWall(wall(2021, 4, 4, 1, 45))).toHaveLength(2);
  });
});

describe("parseWallTime", () => {
  it("parses the string Intl prints for en-US", () => {
    expect(parseWallTime("01/15/2026 AD, 11:07:09", 250)).toEqual<WallTime>({
      year: 2026,
      month: 1,
      day: 15,
      hour: 11,
      minute: 7,
      second: 9,
      millisecond: 250
    });
  });

  it("reads a before-common-era year as a negative astronomical year", () => {
    expect(parseWallTime("04/20/271822 BC, 00:17:30", 0)?.year).toBe(-271821);
  });

  it("returns null for anything that is not that shape", () => {
    expect(parseWallTime("15.01.2026, 11:07:09", 0)).toBeNull();
    expect(parseWallTime("01/15/2026, 24:07:09", 0)).toBeNull();
    expect(parseWallTime("", 0)).toBeNull();
  });
});

describe("wallTimeFromParts", () => {
  it("reads the parts Intl reports, including the era", () => {
    const parts: Intl.DateTimeFormatPart[] = [
      { type: "month", value: "04" },
      { type: "literal", value: "/" },
      { type: "day", value: "20" },
      { type: "literal", value: "/" },
      { type: "year", value: "271822" },
      { type: "era", value: "BC" },
      { type: "literal", value: ", " },
      { type: "hour", value: "00" },
      { type: "literal", value: ":" },
      { type: "minute", value: "17" },
      { type: "literal", value: ":" },
      { type: "second", value: "30" }
    ];
    expect(wallTimeFromParts(parts, 7)).toEqual<WallTime>({
      year: -271821,
      month: 4,
      day: 20,
      hour: 0,
      minute: 17,
      second: 30,
      millisecond: 7
    });
  });

  it("reads midnight reported as 24:00 as the start of the next day", () => {
    const parts: Intl.DateTimeFormatPart[] = [
      { type: "month", value: "01" },
      { type: "day", value: "15" },
      { type: "year", value: "2026" },
      { type: "hour", value: "24" },
      { type: "minute", value: "00" },
      { type: "second", value: "00" }
    ];
    expect(wallTimeFromParts(parts, 0)).toEqual<WallTime>({
      year: 2026,
      month: 1,
      day: 16,
      hour: 0,
      minute: 0,
      second: 0,
      millisecond: 0
    });
  });

  it.each([
    ["12", "AM", 0],
    ["11", "AM", 11],
    ["12", "PM", 12],
    ["01", "PM", 13],
    ["11", "P", 23],
    ["12", "noon", 12],
    ["12", "midnight", 0],
    ["04", "in the afternoon", 16],
    ["07", "in the evening", 19],
    ["11", "at night", 23],
    ["09", "in the morning", 9]
  ])(
    "reads %s with the day period %s of a twelve-hour clock as hour %i",
    (hour, dayPeriod, expected) => {
      const parts: Intl.DateTimeFormatPart[] = [
        { type: "month", value: "07" },
        { type: "literal", value: "/" },
        { type: "day", value: "15" },
        { type: "literal", value: "/" },
        { type: "year", value: "2026" },
        { type: "era", value: "AD" },
        { type: "literal", value: ", " },
        { type: "hour", value: hour },
        { type: "literal", value: ":" },
        { type: "minute", value: "07" },
        { type: "literal", value: ":" },
        { type: "second", value: "09" },
        { type: "literal", value: " " },
        { type: "dayPeriod", value: dayPeriod }
      ];
      expect(wallTimeFromParts(parts, 0).hour).toBe(expected);
    }
  );
});

describe("readWallTime", () => {
  it("reads a twelve-hour clock from an engine that ignores the hour cycle asked for", () => {
    const twelveHour = {
      format: () => "07/15/2026 AD, 12:07:09 AM",
      formatToParts: () => [
        { type: "month", value: "07" },
        { type: "literal", value: "/" },
        { type: "day", value: "15" },
        { type: "literal", value: "/" },
        { type: "year", value: "2026" },
        { type: "era", value: "AD" },
        { type: "literal", value: ", " },
        { type: "hour", value: "12" },
        { type: "literal", value: ":" },
        { type: "minute", value: "07" },
        { type: "literal", value: ":" },
        { type: "second", value: "09" },
        { type: "literal", value: " " },
        { type: "dayPeriod", value: "AM" }
      ]
    } as unknown as Intl.DateTimeFormat;
    expect(
      readWallTime(twelveHour, Date.UTC(2026, 0, 14, 22, 7, 9))
    ).toEqual<WallTime>({
      year: 2026,
      month: 7,
      day: 15,
      hour: 0,
      minute: 7,
      second: 9,
      millisecond: 0
    });
  });

  it("falls back to formatToParts when the string has an unexpected shape", () => {
    const unexpected = {
      format: () => "15.1.2026, 11:07:09",
      formatToParts: () => [
        { type: "day", value: "15" },
        { type: "literal", value: "." },
        { type: "month", value: "1" },
        { type: "literal", value: "." },
        { type: "year", value: "2026" },
        { type: "era", value: "AD" },
        { type: "literal", value: ", " },
        { type: "hour", value: "11" },
        { type: "literal", value: ":" },
        { type: "minute", value: "07" },
        { type: "literal", value: ":" },
        { type: "second", value: "09" }
      ]
    } as unknown as Intl.DateTimeFormat;
    expect(
      readWallTime(unexpected, Date.UTC(2026, 0, 15, 10, 7, 9, 250))
    ).toEqual<WallTime>({
      year: 2026,
      month: 1,
      day: 15,
      hour: 11,
      minute: 7,
      second: 9,
      millisecond: 250
    });
  });
});

describe("wallTimeAsUtcMs", () => {
  it("expresses a wall time as if it were UTC", () => {
    expect(
      wallTimeAsUtcMs({
        year: 2021,
        month: 6,
        day: 11,
        hour: 14,
        minute: 32,
        second: 0,
        millisecond: 0
      })
    ).toBe(Date.UTC(2021, 5, 11, 14, 32));
  });

  it("is not fooled by Date's two-digit-year rule", () => {
    expect(
      wallTimeAsUtcMs({
        year: 50,
        month: 1,
        day: 1,
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 0
      })
    ).toBeLessThan(0);
  });
});

describe("wallTimeAt and instantsForWall are inverse", () => {
  const zones = [
    "UTC",
    "Europe/Amsterdam",
    "America/New_York",
    "America/St_Johns",
    "America/Santiago",
    "Asia/Kathmandu",
    "Asia/Tokyo",
    "Australia/Lord_Howe",
    "Pacific/Chatham",
    "Pacific/Auckland",
    "Pacific/Kiritimati",
    "Etc/GMT+12",
    "Africa/Casablanca",
    "Asia/Tehran"
  ];

  it("every instant is among the instants of its own wall time", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...zones),
        fc.integer({ min: Date.UTC(1995, 0, 1), max: Date.UTC(2035, 0, 1) }),
        (name, instant) => {
          const zone = getZone(name);
          const wallMs = wallTimeAsUtcMs(zone.wallTimeAt(instant));
          expect(zone.instantsForWall(wallMs)).toContain(instant);
        }
      ),
      { numRuns: 3000 }
    );
  });
});

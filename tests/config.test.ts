import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  BusinessHoursConfigError,
  WEEKDAYS,
  compileConfig,
  dayScheduleFor,
  type BusinessHoursConfig
} from "../src/config";
import { dayNumberFrom } from "../src/time";
import { localTimeZoneName } from "../src/timezone";
import fixture from "./fixtures/hours.json";

const day = (year: number, month: number, date: number) =>
  dayNumberFrom(year, month, date);

/** A valid configuration with plain office hours, to depart from. */
function office(): Record<string, unknown> {
  const open = [{ from: "09:00", to: "17:00" }];
  return {
    Monday: open,
    Tuesday: open,
    Wednesday: open,
    Thursday: open,
    Friday: open,
    Saturday: "closed",
    Sunday: "closed",
    timeZone: "UTC"
  };
}

function configWith(
  overrides: Record<string, unknown>
): Record<string, unknown> {
  return { ...office(), ...overrides };
}

/** The list with a hole between its first two entries, as a deleted entry leaves one. */
function withAHole<T>(items: T[]): T[] {
  const sparse: T[] = [items[0]!, items[0]!, ...items.slice(1)];
  delete sparse[1];
  return sparse;
}

/** Every problem reported for a configuration; throws if it unexpectedly loads. */
function errorsOf(config: unknown): string[] {
  try {
    compileConfig(config);
  } catch (error) {
    if (error instanceof BusinessHoursConfigError) {
      return error.errors;
    }
    throw error;
  }
  throw new Error("expected the configuration to be rejected");
}

function messageOf(config: unknown): string {
  try {
    compileConfig(config);
  } catch (error) {
    if (error instanceof BusinessHoursConfigError) {
      return error.message;
    }
    throw error;
  }
  throw new Error("expected the configuration to be rejected");
}

describe("WEEKDAYS", () => {
  it("lists the weekdays in ISO order", () => {
    expect(WEEKDAYS).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday"
    ]);
  });
});

describe("compileConfig on a valid configuration", () => {
  it("compiles the README example from v2", () => {
    const schedule = compileConfig(fixture);
    expect(schedule.timeZone).toBe("Europe/Amsterdam");
    expect(schedule.week).toEqual([
      [
        { start: 600, end: 810 },
        { start: 1080, end: 1320 }
      ],
      [],
      [
        { start: 600, end: 810 },
        { start: 1080, end: 1320 }
      ],
      [
        { start: 600, end: 810 },
        { start: 1080, end: 1320 }
      ],
      [
        { start: 600, end: 810 },
        { start: 1080, end: 1320 }
      ],
      [
        { start: 600, end: 810 },
        { start: 1080, end: 1320 }
      ],
      [
        { start: 600, end: 810 },
        { start: 1020, end: 1200 },
        { start: 1260, end: 1440 }
      ]
    ]);
    expect(schedule.holidays).toEqual([
      { startDay: day(2017, 12, 11), endDay: day(2017, 12, 11) },
      { startDay: day(2017, 12, 23), endDay: day(2018, 1, 2) }
    ]);
    expect([...schedule.exceptions]).toEqual([]);
    expect(schedule.lastSpecialDay).toBe(day(2018, 1, 2));
    expect(schedule.hasOpenWeekday).toBe(true);
    expect(schedule.hasOvernight).toBe(false);
  });

  it("reports a day with no hours as closed and notes overnight hours anywhere", () => {
    const schedule = compileConfig(
      configWith({
        Friday: [{ from: "22:00", to: "02:00" }],
        exceptions: { "2026-12-25": "closed" }
      })
    );
    expect(schedule.week[5]).toEqual([]);
    expect(schedule.week[4]).toEqual([{ start: 1320, end: 1560 }]);
    expect(schedule.hasOvernight).toBe(true);
    expect(schedule.hasOpenWeekday).toBe(true);
    expect(schedule.lastSpecialDay).toBe(day(2026, 12, 25));
  });

  it("records whether any weekday has hours, and the last special day", () => {
    const schedule = compileConfig(configWith({ Monday: "closed" }));
    expect(schedule.hasOpenWeekday).toBe(true);
    const allClosed = compileConfig({
      ...Object.fromEntries(WEEKDAYS.map((name) => [name, "closed"])),
      holidays: ["2026-12-25"]
    });
    expect(allClosed.hasOpenWeekday).toBe(false);
    expect(allClosed.lastSpecialDay).toBe(day(2026, 12, 25));
    expect(
      compileConfig({ ...office(), Saturday: [], Sunday: "closed" })
        .lastSpecialDay
    ).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe("day schedules", () => {
  it.each([
    ["open", [{ start: 0, end: 1440 }]],
    ["OPEN", [{ start: 0, end: 1440 }]],
    [[{ from: "00:00", to: "24:00" }], [{ start: 0, end: 1440 }]],
    ["closed", []],
    ["Closed", []],
    [[], []]
  ])("turns %j into %j", (value, expected) => {
    expect(compileConfig(configWith({ Monday: value })).week[0]).toEqual(
      expected
    );
  });

  it("reads an earlier end time as the next day", () => {
    const schedule = compileConfig(
      configWith({ Friday: [{ from: "18:00", to: "03:00" }] })
    );
    expect(schedule.week[4]).toEqual([{ start: 1080, end: 1620 }]);
    expect(schedule.hasOvernight).toBe(true);
  });

  it.each(["10:00", "00:00"])("rejects from and to both %s", (time) => {
    expect(
      errorsOf(configWith({ Monday: [{ from: time, to: time }] }))
    ).toEqual([
      `Monday[0]: "to" must not equal "from". Use "open" or 00:00 to 24:00 for 24-hour opening.`
    ]);
  });

  it("merges overlapping intervals", () => {
    const monday = [
      { from: "10:00", to: "14:00" },
      { from: "18:00", to: "22:00" },
      { from: "13:00", to: "19:00" }
    ];
    expect(compileConfig(configWith({ Monday: monday })).week[0]).toEqual([
      { start: 600, end: 1320 }
    ]);
  });

  it("merges touching intervals", () => {
    const monday = [
      { from: "10:00", to: "12:00" },
      { from: "12:00", to: "14:00" }
    ];
    expect(compileConfig(configWith({ Monday: monday })).week[0]).toEqual([
      { start: 600, end: 840 }
    ]);
  });

  it("sorts intervals that arrive out of order and drops exact duplicates", () => {
    const monday = [
      { from: "18:00", to: "20:00" },
      { from: "10:00", to: "12:00" },
      { from: "10:00", to: "12:00" }
    ];
    expect(compileConfig(configWith({ Monday: monday })).week[0]).toEqual([
      { start: 600, end: 720 },
      { start: 1080, end: 1200 }
    ]);
  });

  it("merges overnight hours that run into the next interval", () => {
    const monday = [
      { from: "20:00", to: "01:00" },
      { from: "23:00", to: "03:00" }
    ];
    expect(compileConfig(configWith({ Monday: monday })).week[0]).toEqual([
      { start: 1200, end: 1620 }
    ]);
  });

  it("keeps early and late hours of the same day apart", () => {
    const monday = [
      { from: "22:00", to: "02:00" },
      { from: "01:00", to: "04:00" }
    ];
    expect(compileConfig(configWith({ Monday: monday })).week[0]).toEqual([
      { start: 60, end: 240 },
      { start: 1320, end: 1560 }
    ]);
  });

  it("merges an interval with the one that wraps around it", () => {
    const monday = [
      { from: "08:00", to: "06:00" },
      { from: "10:00", to: "12:00" }
    ];
    expect(compileConfig(configWith({ Monday: monday })).week[0]).toEqual([
      { start: 480, end: 1800 }
    ]);
  });
});

describe("weekday keys", () => {
  it.each(["monday", "MONDAY", "mOnDaY"])("accepts %s as Monday", (key) => {
    const { Monday, ...rest } = office();
    expect(compileConfig({ ...rest, [key]: Monday }).week[0]).toEqual([
      { start: 540, end: 1020 }
    ]);
  });

  it.each([
    ["1", 0],
    ["2", 1],
    ["7", 6]
  ])("accepts the ISO number %s", (key, index) => {
    const byNumber = Object.fromEntries(
      WEEKDAYS.map((name, i) => [
        String(i + 1),
        name === "Monday" ? "closed" : office()[name]
      ])
    );
    const schedule = compileConfig({
      ...byNumber,
      [key]: "open",
      timeZone: "UTC"
    });
    expect(schedule.week[0]).toEqual(
      index === 0 ? [{ start: 0, end: 1440 }] : []
    );
    expect(schedule.week[index]).toEqual([{ start: 0, end: 1440 }]);
  });

  it("reports a weekday given twice in different spellings", () => {
    const { Monday, ...rest } = office();
    expect(errorsOf({ ...rest, Monday, monday: Monday })).toEqual([
      `Monday is defined more than once ("Monday", "monday").`
    ]);
    expect(errorsOf({ ...rest, Monday, "1": Monday })).toEqual([
      `Monday is defined more than once ("Monday", "1").`
    ]);
  });

  it("reports a missing weekday", () => {
    const { Tuesday: _tuesday, ...rest } = office();
    expect(errorsOf(rest)).toEqual(["Tuesday is missing from configuration."]);
  });

  it("suggests the weekday a misspelt key was meant to be", () => {
    const { Tuesday: _tuesday, ...withoutTuesday } = office();
    expect(
      errorsOf({
        ...withoutTuesday,
        Thuesday: [{ from: "09:00", to: "17:00" }]
      })
    ).toEqual([
      `Tuesday is missing from configuration. Found "Thuesday": did you mean "Tuesday"?`
    ]);
    const { Wednesday: _wednesday, ...withoutWednesday } = office();
    expect(errorsOf({ ...withoutWednesday, wendsday: "closed" })).toEqual([
      `Wednesday is missing from configuration. Found "wendsday": did you mean "Wednesday"?`
    ]);
  });

  it("lists every missing weekday in one error", () => {
    expect(errorsOf({ timeZone: "UTC" })).toEqual(
      WEEKDAYS.map((name) => `${name} is missing from configuration.`)
    );
  });

  it("ignores an unrelated misspelt weekday when all seven are present", () => {
    const schedule = compileConfig({ ...office(), Thuesday: "closed" });
    expect(schedule.week[1]).toEqual([{ start: 540, end: 1020 }]);
  });
});

describe("timeZone", () => {
  it("defaults to the zone the runtime is in", () => {
    const { timeZone: _timeZone, ...rest } = office();
    expect(compileConfig(rest).timeZone).toBe(localTimeZoneName());
  });

  it("rejects an unknown zone", () => {
    expect(errorsOf(configWith({ timeZone: "Mars/Olympus_Mons" }))).toEqual([
      `timeZone "Mars/Olympus_Mons" is not a valid IANA time zone.`
    ]);
  });

  it("rejects a value that is not a string", () => {
    expect(errorsOf(configWith({ timeZone: 5 }))).toEqual([
      "timeZone must be a string, got 5."
    ]);
    expect(errorsOf(configWith({ timeZone: null }))).toEqual([
      "timeZone must be a string, got null."
    ]);
  });

  it.each(["timezone", "Timezone", "TIMEZONE"])(
    "reports %s as a misspelling",
    (key) => {
      const { timeZone: _timeZone, ...rest } = office();
      expect(errorsOf({ ...rest, [key]: "Europe/Paris" })).toEqual([
        `Unknown key "${key}". Did you mean "timeZone"?`
      ]);
    }
  );
});

describe("holidays", () => {
  const holidayDays = (holidays: unknown) =>
    compileConfig(configWith({ holidays })).holidays;

  it.each(["2017-12-11", "2017/12/11"])(
    "accepts the single date %s",
    (text) => {
      expect(holidayDays([text])).toEqual([
        { startDay: day(2017, 12, 11), endDay: day(2017, 12, 11) }
      ]);
    }
  );

  it.each([
    "2017-12-23-2018-01-02",
    "2017/12/23-2018/01/02",
    "2017-12-23/2018-01-02",
    "2017-12-23/2018/01/02"
  ])("accepts the range %s with both ends inclusive", (text) => {
    expect(holidayDays([text])).toEqual([
      { startDay: day(2017, 12, 23), endDay: day(2018, 1, 2) }
    ]);
  });

  it("treats a one-day range as one day", () => {
    expect(holidayDays(["2017-12-11-2017-12-11"])).toEqual([
      { startDay: day(2017, 12, 11), endDay: day(2017, 12, 11) }
    ]);
  });

  it("merges overlapping and adjacent ranges and sorts them", () => {
    expect(
      holidayDays([
        "2017-12-26",
        "2017-12-23-2017-12-25",
        "2017-12-24-2017-12-30",
        "2017-01-05"
      ])
    ).toEqual([
      { startDay: day(2017, 1, 5), endDay: day(2017, 1, 5) },
      { startDay: day(2017, 12, 23), endDay: day(2017, 12, 30) }
    ]);
  });

  it("keeps ranges apart when there is a gap", () => {
    expect(holidayDays(["2017-12-23", "2017-12-25"])).toEqual([
      { startDay: day(2017, 12, 23), endDay: day(2017, 12, 23) },
      { startDay: day(2017, 12, 25), endDay: day(2017, 12, 25) }
    ]);
  });

  it("rejects a value that is not an array", () => {
    expect(errorsOf(configWith({ holidays: 5 }))).toEqual([
      "holidays must be an array of dates or date ranges, got 5."
    ]);
    expect(errorsOf(configWith({ holidays: null }))).toEqual([
      "holidays must be an array of dates or date ranges, got null."
    ]);
    expect(errorsOf(configWith({ holidays: { "2017-12-11": true } }))).toEqual([
      "holidays must be an array of dates or date ranges, got an object."
    ]);
  });

  it("reports a hole in the array, which a loop over the entries would skip", () => {
    const sparse = withAHole(["2017-12-11", "2017-12-13"]);
    expect(errorsOf(configWith({ holidays: sparse }))).toEqual([
      'holidays[1]: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got undefined.'
    ]);
  });

  it("names a value by its kind, with the right article", () => {
    expect(errorsOf(configWith({ holidays: [new TypeError("nope")] }))).toEqual(
      [
        'holidays[0]: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got an error.'
      ]
    );
    expect(errorsOf(configWith({ holidays: [new Date(0)] }))).toEqual([
      'holidays[0]: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got a date.'
    ]);
    // "A", although the name begins with a vowel: it is said "you".
    expect(errorsOf(configWith({ holidays: [new Uint8Array(1)] }))).toEqual([
      'holidays[0]: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got a uint8array.'
    ]);
  });

  it("lists at most a hundred problems, and counts the rest", () => {
    // A long array with nothing in it would make a message of megabytes.
    // oxlint-disable-next-line unicorn/no-new-array -- that nothing is in it is the point
    const empty = new Array<unknown>(250);
    empty[0] = "2026-12-25";
    let caught: unknown;
    try {
      compileConfig(configWith({ holidays: empty }));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BusinessHoursConfigError);
    const { errors, message } = caught as BusinessHoursConfigError;
    expect(errors).toHaveLength(101);
    expect(errors[0]).toBe(
      'holidays[1]: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got undefined.'
    );
    expect(errors[99]).toBe(
      'holidays[100]: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got undefined.'
    );
    expect(errors[100]).toBe("… and 149 more.");
    expect(message.length).toBeLessThan(12000);
  });

  it.each([
    5,
    null,
    "christmas",
    "2017-12",
    "2017-12-11-2017",
    "2017-12/11",
    "17-12-11"
  ])("rejects the entry %j", (entry) => {
    const shown =
      typeof entry === "string"
        ? JSON.stringify(entry)
        : entry === null
          ? "null"
          : String(entry);
    expect(errorsOf(configWith({ holidays: [entry] }))).toEqual([
      `holidays[0]: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got ${shown}.`
    ]);
  });

  it("rejects a date that does not exist", () => {
    expect(errorsOf(configWith({ holidays: ["2017-02-30"] }))).toEqual([
      `holidays[0]: "2017-02-30" is not a real calendar date.`
    ]);
    expect(errorsOf(configWith({ holidays: ["2017/13/01"] }))).toEqual([
      `holidays[0]: "2017/13/01" is not a real calendar date.`
    ]);
    expect(errorsOf(configWith({ holidays: ["2023-02-29"] }))).toEqual([
      `holidays[0]: "2023-02-29" is not a real calendar date.`
    ]);
    expect(
      errorsOf(configWith({ holidays: ["2017-02-30-2017-03-05"] }))
    ).toEqual([`holidays[0]: "2017-02-30" is not a real calendar date.`]);
    expect(
      errorsOf(configWith({ holidays: ["2017-12-23-2017-02-30"] }))
    ).toEqual([`holidays[0]: "2017-02-30" is not a real calendar date.`]);
    expect(
      errorsOf(configWith({ holidays: ["2017/12/23-2017/13/05"] }))
    ).toEqual([`holidays[0]: "2017/13/05" is not a real calendar date.`]);
  });

  it("rejects a range that ends before it starts", () => {
    expect(
      errorsOf(configWith({ holidays: ["2018-01-02-2017-12-23"] }))
    ).toEqual([
      `holidays[0]: range ends before it starts, "2018-01-02-2017-12-23".`
    ]);
  });

  it("reports a misspelt key", () => {
    const { timeZone: _timeZone, ...rest } = office();
    expect(
      errorsOf({ ...rest, Holidays: ["2017-12-11"], timeZone: _timeZone })
    ).toEqual([`Unknown key "Holidays". Did you mean "holidays"?`]);
  });
});

describe("exceptions", () => {
  it("takes hours for one date", () => {
    const schedule = compileConfig(
      configWith({
        exceptions: { "2017-12-24": [{ from: "09:00", to: "13:00" }] }
      })
    );
    expect(schedule.exceptions.get(day(2017, 12, 24))).toEqual([
      { start: 540, end: 780 }
    ]);
  });

  it("accepts the legacy date spelling, closed and open", () => {
    const schedule = compileConfig(
      configWith({
        exceptions: { "2017/12/24": "closed", "2017-12-25": "open" }
      })
    );
    expect(schedule.exceptions.get(day(2017, 12, 24))).toEqual([]);
    expect(schedule.exceptions.get(day(2017, 12, 25))).toEqual([
      { start: 0, end: 1440 }
    ]);
  });

  it("counts a closed exception as a holiday, merged with nearby holidays", () => {
    const schedule = compileConfig(
      configWith({
        holidays: ["2017-12-22-2017-12-24"],
        exceptions: {
          "2017-12-25": "closed",
          "2017-12-27": [],
          "2017-12-26": [{ from: "09:00", to: "13:00" }]
        }
      })
    );
    expect(schedule.holidays).toEqual([
      { startDay: day(2017, 12, 22), endDay: day(2017, 12, 25) },
      { startDay: day(2017, 12, 27), endDay: day(2017, 12, 27) }
    ]);
  });

  it("rejects a date listed twice", () => {
    expect(
      errorsOf(
        configWith({
          exceptions: { "2017-12-26": "closed", "2017/12/26": "open" }
        })
      )
    ).toEqual([
      `exceptions["2017/12/26"]: the date is already listed as exceptions["2017-12-26"].`
    ]);
  });

  it("rejects a value that is not an object", () => {
    expect(errorsOf(configWith({ exceptions: 5 }))).toEqual([
      "exceptions must be an object mapping dates to hours, got 5."
    ]);
    expect(errorsOf(configWith({ exceptions: [] }))).toEqual([
      "exceptions must be an object mapping dates to hours, got an array."
    ]);
  });

  it("refuses a map or a set, which would have no effect at all", () => {
    const asMap = new Map([["2017-12-24", "open"]]);
    expect(errorsOf(configWith({ exceptions: asMap }))).toEqual([
      "exceptions must be an object mapping dates to hours, got a map."
    ]);
    expect(errorsOf(configWith({ exceptions: new Set() }))).toEqual([
      "exceptions must be an object mapping dates to hours, got a set."
    ]);
  });

  it("takes any object whose own keys can be the dates, from this realm or another", () => {
    class Exceptions {
      "2017-12-24" = "open";
    }
    const elsewhere = vm.runInNewContext("({ '2017-12-24': 'open' })");
    const withAPrototype = Object.create(
      {},
      { "2017-12-24": { value: "open", enumerable: true } }
    );
    const without = Object.create(null);
    without["2017-12-24"] = "open";
    for (const exceptions of [
      new Exceptions(),
      elsewhere,
      withAPrototype,
      without
    ]) {
      expect(compileConfig(configWith({ exceptions })).exceptions.size).toBe(1);
    }
  });

  it.each(["christmas", "2017-12", "17-12-11", "2017-12/11"])(
    "rejects the key %j",
    (key) => {
      expect(errorsOf(configWith({ exceptions: { [key]: "closed" } }))).toEqual(
        [`exceptions["${key}"]: expected a date "YYYY-MM-DD".`]
      );
    }
  );

  it("rejects a range as a key", () => {
    const key = "2017-12-23-2017-12-25";
    expect(errorsOf(configWith({ exceptions: { [key]: "closed" } }))).toEqual([
      `exceptions["${key}"]: use a single date as the key, not a range.`
    ]);
  });

  it("rejects a key that is not a real date", () => {
    expect(
      errorsOf(configWith({ exceptions: { "2017-02-30": "closed" } }))
    ).toEqual([
      `exceptions["2017-02-30"]: "2017-02-30" is not a real calendar date.`
    ]);
  });

  it("validates exception hours like weekday hours", () => {
    const key = "2017-12-24";
    expect(
      errorsOf(configWith({ exceptions: { [key]: "sometimes" } }))
    ).toEqual([
      `exceptions["${key}"] must be "closed", "open" or an array of { from, to }.`
    ]);
    expect(
      errorsOf(
        configWith({ exceptions: { [key]: [{ from: "25:00", to: "13:00" }] } })
      )
    ).toEqual([
      `exceptions["${key}"][0]: "from" must be "HH:MM" with hours 00-23, got "25:00".`
    ]);
    expect(errorsOf(configWith({ exceptions: { [key]: null } }))).toEqual([
      `exceptions["${key}"] must be "closed", "open" or an array of { from, to }.`
    ]);
  });

  it("reports a misspelt key", () => {
    const { timeZone: _timeZone, ...rest } = office();
    expect(errorsOf({ ...rest, Exceptions: {}, timeZone: _timeZone })).toEqual([
      `Unknown key "Exceptions". Did you mean "exceptions"?`
    ]);
  });

  it.each([
    ["hollidays", "holidays"],
    ["Holudays", "holidays"],
    ["HOLIDAY", "holidays"],
    ["timezne", "timeZone"],
    ["excepions", "exceptions"],
    ["Exception", "exceptions"]
  ])("reports %s as a misspelling of %s", (key, known) => {
    // The real key must be absent, as it is when a key is misspelt.
    const config = { ...office(), [key]: "anything" };
    delete config[known];
    expect(errorsOf(config)).toEqual([
      `Unknown key "${key}". Did you mean "${known}"?`
    ]);
  });

  it("points a misspelling at the key, and a missing weekday at its own hint", () => {
    const { Tuesday: _tuesday, ...rest } = office();
    expect(errorsOf({ ...rest, hollidays: [], Thuesday: "closed" })).toEqual([
      `Tuesday is missing from configuration. Found "Thuesday": did you mean "Tuesday"?`,
      `Unknown key "hollidays". Did you mean "holidays"?`
    ]);
  });

  it("hints a key that is close to a weekday and to an optional key only once", () => {
    // "hoiday" is two edits from both "Monday" and "holidays".
    const { Monday: _monday, ...rest } = office();
    expect(errorsOf({ ...rest, hoiday: "closed" })).toEqual([
      "Monday is missing from configuration.",
      `Unknown key "hoiday". Did you mean "holidays"?`
    ]);
  });

  it("leaves a similar key alone once the real one is given", () => {
    // Extra data may ride along under a name close to a key.
    const schedule = compileConfig(
      configWith({
        exceptions: { "2026-12-24": "closed" },
        exception: "nothing to do with hours"
      })
    );
    expect(schedule.exceptions.size).toBe(1);
    expect(() =>
      compileConfig(configWith({ holidays: ["2026-12-25"], holiday: "a note" }))
    ).not.toThrow();
  });
});

describe("interval validation", () => {
  it.each([
    [null, `Monday[0] must be an object with "from" and "to".`],
    [["09:00", "17:00"], `Monday[0] must be an object with "from" and "to".`],
    ["09:00-17:00", `Monday[0] must be an object with "from" and "to".`],
    [
      { from: "09:00" },
      `Monday[0]: "to" must be "HH:MM" with hours 00-24, got undefined.`
    ],
    [
      { to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got undefined.`
    ],
    [
      { from: 9, to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got 9.`
    ],
    [
      { from: "9:00", to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "9:00".`
    ],
    [
      { from: "09:0", to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "09:0".`
    ],
    [
      { from: "09:60", to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "09:60".`
    ],
    [
      { from: "24:00", to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "24:00".`
    ],
    [
      { from: "25:00", to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "25:00".`
    ],
    [
      { from: "az:00", to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "az:00".`
    ],
    [
      { from: "09:00 ", to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "09:00 ".`
    ],
    [
      { from: "１０:００", to: "17:00" },
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "１０:００".`
    ],
    [
      { from: "09:00", to: "24:15" },
      `Monday[0]: "to" must be "HH:MM" with hours 00-24, got "24:15".`
    ],
    [
      { from: "09:00", to: "99:99" },
      `Monday[0]: "to" must be "HH:MM" with hours 00-24, got "99:99".`
    ],
    [
      { from: "09:00", to: null },
      `Monday[0]: "to" must be "HH:MM" with hours 00-24, got null.`
    ],
    [
      { from: "09:00", to: ["17:00"] },
      `Monday[0]: "to" must be "HH:MM" with hours 00-24, got an array.`
    ]
  ])("rejects %j", (interval, message) => {
    expect(errorsOf(configWith({ Monday: [interval] }))).toEqual([message]);
  });

  it.each([
    ["09:00", "17:00", 540, 1020],
    ["00:00", "24:00", 0, 1440],
    ["23:59", "24:00", 1439, 1440],
    ["00:00", "00:30", 0, 30]
  ])("accepts %s to %s", (from, to, start, end) => {
    expect(
      compileConfig(configWith({ Monday: [{ from, to }] })).week[0]
    ).toEqual([{ start, end }]);
  });

  it("validates every interval, not only the first", () => {
    const monday = [
      { from: "09:00", to: "12:00" },
      { from: "bad", to: "nope" },
      { from: "13:00", to: "13:00" }
    ];
    expect(errorsOf(configWith({ Monday: monday }))).toEqual([
      `Monday[1]: "from" must be "HH:MM" with hours 00-23, got "bad".`,
      `Monday[1]: "to" must be "HH:MM" with hours 00-24, got "nope".`,
      `Monday[2]: "to" must not equal "from". Use "open" or 00:00 to 24:00 for 24-hour opening.`
    ]);
  });

  it("reports a hole in the list, which a loop over the entries would skip", () => {
    const monday = withAHole([
      { from: "09:00", to: "12:00" },
      { from: "14:00", to: "17:00" }
    ]);
    expect(errorsOf(configWith({ Monday: monday }))).toEqual([
      `Monday[1] must be an object with "from" and "to".`
    ]);
  });
});

describe("day value validation", () => {
  it.each([
    [5, `Monday must be "closed", "open" or an array of { from, to }.`],
    [null, `Monday must be "closed", "open" or an array of { from, to }.`],
    [
      { from: "09:00", to: "17:00" },
      `Monday must be "closed", "open" or an array of { from, to }.`
    ],
    ["oops", `Monday must be "closed", "open" or an array of { from, to }.`],
    [true, `Monday must be "closed", "open" or an array of { from, to }.`]
  ])("rejects %j", (value, message) => {
    expect(errorsOf(configWith({ Monday: value }))).toEqual([message]);
  });
});

describe("the configuration object itself", () => {
  it.each([null, undefined, 5, "Monday", [], true])("rejects %j", (config) => {
    expect(errorsOf(config)).toEqual([
      "Configuration must be an object with the seven weekdays."
    ]);
  });

  it("collects every problem into one error", () => {
    const errors = errorsOf({
      Monday: [{ from: "25:00", to: "99:99" }],
      Wednesday: "sometimes",
      timeZone: "Mars/Olympus_Mons",
      holidays: ["christmas"]
    });
    expect(errors).toEqual([
      `Monday[0]: "from" must be "HH:MM" with hours 00-23, got "25:00".`,
      `Monday[0]: "to" must be "HH:MM" with hours 00-24, got "99:99".`,
      `Tuesday is missing from configuration.`,
      `Wednesday must be "closed", "open" or an array of { from, to }.`,
      `Thursday is missing from configuration.`,
      `Friday is missing from configuration.`,
      `Saturday is missing from configuration.`,
      `Sunday is missing from configuration.`,
      `timeZone "Mars/Olympus_Mons" is not a valid IANA time zone.`,
      `holidays[0]: expected a date "YYYY-MM-DD" or a range "YYYY-MM-DD-YYYY-MM-DD", got "christmas".`
    ]);
  });

  it("formats the message as a list", () => {
    const { Monday: _monday, Tuesday: _tuesday, ...rest } = office();
    expect(messageOf({ ...rest, Monday: "sometimes" })).toBe(
      [
        "Invalid business hours configuration:",
        `  - Monday must be "closed", "open" or an array of { from, to }.`,
        `  - Tuesday is missing from configuration.`
      ].join("\n")
    );
  });

  it("exposes the errors and its name on the error object", () => {
    let caught: unknown;
    try {
      compileConfig(configWith({ Monday: "sometimes" }));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BusinessHoursConfigError);
    expect(caught).toBeInstanceOf(Error);
    const configError = caught as BusinessHoursConfigError;
    expect(configError.name).toBe("BusinessHoursConfigError");
    expect(configError.errors).toEqual([
      `Monday must be "closed", "open" or an array of { from, to }.`
    ]);
  });

  it("ignores keys it does not recognise", () => {
    const schedule = compileConfig(
      configWith({
        version: 3,
        name: "Front desk",
        notes: ["closed in August"]
      })
    );
    expect(schedule.week[0]).toEqual([{ start: 540, end: 1020 }]);
  });

  it("never mutates or needs to mutate the configuration", () => {
    const config: BusinessHoursConfig = {
      ...configWith({
        holidays: ["2017-12-11"],
        exceptions: { "2017-12-24": "closed" }
      }),
      Monday: [{ from: "18:00", to: "02:00" }]
    } as BusinessHoursConfig;
    const frozen = Object.freeze({
      ...config,
      Monday: Object.freeze([Object.freeze({ from: "18:00", to: "02:00" })]),
      holidays: Object.freeze(["2017-12-11"]),
      exceptions: Object.freeze({ "2017-12-24": "closed" })
    });
    const before = structuredClone({ ...config });
    compileConfig(frozen);
    compileConfig(frozen);
    expect({ ...frozen }).toEqual(before);
  });

  it("treats an optional key set to undefined as absent", () => {
    // TypeScript's optional properties are commonly present with the value
    // undefined, for example after spreading a partially filled object.
    const schedule = compileConfig({
      ...office(),
      timeZone: undefined,
      holidays: undefined,
      exceptions: undefined
    });
    expect(schedule.timeZone).toBe(localTimeZoneName());
    expect(schedule.holidays).toEqual([]);
    expect(schedule.exceptions.size).toBe(0);
    expect(errorsOf({ ...office(), Monday: undefined })).toEqual([
      "Monday is missing from configuration."
    ]);
    expect(
      errorsOf({ ...office(), timeZone: undefined, Timezone: "Europe/Paris" })
    ).toEqual([`Unknown key "Timezone". Did you mean "timeZone"?`]);
  });

  it("reads only own properties", () => {
    const inherited = Object.create({ Sunday: "closed" }) as Record<
      string,
      unknown
    >;
    Object.assign(inherited, { ...office(), Sunday: undefined });
    delete inherited.Sunday;
    expect(errorsOf(inherited)).toEqual([
      "Sunday is missing from configuration."
    ]);
  });
});

describe("dayScheduleFor", () => {
  const schedule = compileConfig(
    configWith({
      holidays: ["2017-12-11", "2017-12-23/2018-01-02"],
      exceptions: { "2017-12-25": [{ from: "09:00", to: "13:00" }] }
    })
  );

  it("returns the weekday's hours on an ordinary day", () => {
    expect(dayScheduleFor(schedule, day(2017, 12, 12))).toEqual([
      { start: 540, end: 1020 }
    ]);
    expect(dayScheduleFor(schedule, day(2017, 12, 16))).toEqual([]);
  });

  it("returns no hours on a holiday", () => {
    expect(dayScheduleFor(schedule, day(2017, 12, 11))).toEqual([]);
    expect(dayScheduleFor(schedule, day(2018, 1, 2))).toEqual([]);
  });

  it("lets an exception win over both a holiday and the weekday", () => {
    expect(dayScheduleFor(schedule, day(2017, 12, 25))).toEqual([
      { start: 540, end: 780 }
    ]);
  });

  it("returns the exception for an ordinary exception day", () => {
    const withException = compileConfig(
      configWith({ exceptions: { "2026-06-15": "closed" } })
    );
    expect(dayScheduleFor(withException, day(2026, 6, 15))).toEqual([]);
    expect(dayScheduleFor(withException, day(2026, 6, 16))).toEqual([
      { start: 540, end: 1020 }
    ]);
  });

  it("works for dates long before and after any special day", () => {
    const weekdayOf = (ms: number) => new Date(ms).getUTCDay();
    // 1900-01-01 was a Monday.
    expect(weekdayOf(day(1900, 1, 1) * 86400000)).toBe(1);
    expect(dayScheduleFor(schedule, day(1900, 1, 1))).toEqual([
      { start: 540, end: 1020 }
    ]);
    // The first Saturday of the year 3000.
    let saturday = Date.UTC(3000, 0, 1);
    while (weekdayOf(saturday) !== 6) {
      saturday += 86400000;
    }
    expect(dayScheduleFor(schedule, saturday / 86400000)).toEqual([]);
  });
});

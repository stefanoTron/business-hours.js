"use strict";

// Exercises the built library with nothing installed:
//
//   pnpm run build && node tests/smoke.cjs
//
// It uses only the assertions of Node itself, so continuous integration can
// run it on Node versions the development tools no longer support.

const assert = require("node:assert/strict");
const path = require("node:path");

const library = require(path.join(__dirname, "..", "dist", "index.cjs"));
const { BusinessHours, BusinessHoursConfigError, businessHours } = library;

// The example of the README: hours are Amsterdam wall-clock times.
const config = {
  Monday: [
    { from: "10:00", to: "13:30" },
    { from: "18:00", to: "22:00" }
  ],
  Tuesday: "closed",
  Wednesday: [
    { from: "10:00", to: "13:30" },
    { from: "18:00", to: "22:00" }
  ],
  Thursday: [
    { from: "10:00", to: "13:30" },
    { from: "18:00", to: "22:00" }
  ],
  Friday: [
    { from: "10:00", to: "13:30" },
    { from: "18:00", to: "22:00" }
  ],
  Saturday: [
    { from: "10:00", to: "13:30" },
    { from: "18:00", to: "22:00" }
  ],
  Sunday: [
    { from: "10:00", to: "13:30" },
    { from: "17:00", to: "20:00" },
    { from: "21:00", to: "24:00" }
  ],
  holidays: ["2017/12/11", "2017-12-23-2018/01/02"],
  timeZone: "Europe/Amsterdam"
};

const utc = (iso) => new Date(Date.parse(iso));
const everyDay = (hours) => ({
  Monday: hours,
  Tuesday: hours,
  Wednesday: hours,
  Thursday: hours,
  Friday: hours,
  Saturday: hours,
  Sunday: hours,
  timeZone: "UTC"
});

let checks = 0;
function check(name, body) {
  body();
  checks += 1;
  console.log(`  ok  ${name}`);
}

console.log(`business-hours.js smoke test on Node ${process.version}`);
const hours = new BusinessHours(config);

check("open", () => {
  // Monday 2 October 2017, 12:00 in Amsterdam.
  assert.equal(hours.isOpenAt(utc("2017-10-02T10:00:00Z")), true);
});

check("closed", () => {
  // The same day at 16:00, between the two periods.
  assert.equal(hours.isClosedAt(utc("2017-10-02T14:00:00Z")), true);
  assert.equal(hours.isOpenAt(utc("2017-10-02T14:00:00Z")), false);
});

check("closed all day on Tuesday", () => {
  assert.equal(hours.willBeOpenOn(utc("2017-10-03T12:00:00Z")), false);
});

check("holiday", () => {
  // 11 December 2017 is a Monday with hours, but it is listed as a holiday.
  assert.equal(hours.isOnHoliday(utc("2017-12-11T12:00:00Z")), true);
  assert.equal(hours.isOpenAt(utc("2017-12-11T12:00:00Z")), false);
  // The last day of the range, 2 January 2018, is a holiday too.
  assert.equal(hours.isOnHoliday(utc("2018-01-02T12:00:00Z")), true);
  assert.equal(hours.isOnHoliday(utc("2018-01-03T12:00:00Z")), false);
});

check("an exception wins over the weekday", () => {
  const special = new BusinessHours({
    ...config,
    exceptions: { "2017-12-25": [{ from: "09:00", to: "12:00" }] }
  });
  assert.equal(special.isOpenAt(utc("2017-12-25T10:00:00Z")), true);
  assert.equal(special.isOpenAt(utc("2017-12-25T13:00:00Z")), false);
});

check("overnight", () => {
  const night = new BusinessHours(everyDay([{ from: "22:00", to: "02:00" }]));
  // Tuesday 01:00 UTC lies inside the period that began on Monday.
  assert.equal(night.isOpenAt(utc("2017-10-03T01:00:00Z")), true);
  assert.equal(night.isOpenAt(utc("2017-10-03T03:00:00Z")), false);
  // A period that ends at 02:00 every night meets the next one at 22:00.
  const period = night.getOpeningPeriods(utc("2017-10-02T12:00:00Z"))[0];
  assert.equal(period.to, "02:00");
  assert.equal(period.endsNextDay, true);
});

check("next opening", () => {
  assert.deepEqual(
    hours.nextOpeningHour(utc("2017-10-02T14:00:00Z")),
    utc("2017-10-02T16:00:00Z")
  );
  // After Saturday's last period the next one is Sunday at 10:00.
  assert.deepEqual(
    hours.nextOpeningHour(utc("2017-10-07T21:00:00Z")),
    utc("2017-10-08T08:00:00Z")
  );
});

check("next closing", () => {
  assert.deepEqual(
    hours.nextClosingHour(utc("2017-10-02T10:00:00Z")),
    utc("2017-10-02T11:30:00Z")
  );
  // Monday closes at 22:00; the next closing after that is Tuesday's would-be
  // one, which is really Wednesday 13:30.
  assert.deepEqual(
    hours.nextClosingHour(utc("2017-10-02T21:00:00Z")),
    utc("2017-10-04T11:30:00Z")
  );
});

check("null when there is no next opening or closing", () => {
  const never = new BusinessHours(everyDay("closed"));
  assert.equal(never.nextOpeningHour(), null);
  assert.equal(never.nextClosingHour(), null);
  assert.equal(never.nextOpeningDate(), null);
  const always = new BusinessHours(everyDay("open"));
  assert.equal(always.nextOpeningHour(), null);
  assert.equal(always.nextClosingHour(), null);
});

check("clock changes", () => {
  // 26 March 2017 the clocks in Amsterdam jump from 02:00 to 03:00.
  const spring = new BusinessHours({
    ...everyDay("closed"),
    Sunday: [{ from: "02:30", to: "03:30" }],
    timeZone: "Europe/Amsterdam"
  });
  // 02:30 does not exist: the period is the half hour from 03:00 to 03:30,
  // which is 01:00 to 01:30 UTC.
  assert.equal(spring.isOpenAt(utc("2017-03-26T00:45:00Z")), false);
  assert.equal(spring.isOpenAt(utc("2017-03-26T01:15:00Z")), true);
  assert.equal(spring.isOpenAt(utc("2017-03-26T01:45:00Z")), false);
  // On an ordinary Sunday the same hours are a full hour.
  assert.equal(spring.isOpenAt(utc("2017-04-02T00:45:00Z")), true);
  assert.equal(spring.isOpenAt(utc("2017-04-02T01:15:00Z")), true);

  // 29 October 2017 the clocks fall back from 03:00 to 02:00, so every time
  // from 02:00 to 02:59:59 comes twice. A period that ends after the repeated
  // hour covers both of them: the clock stays inside it the whole time.
  const through = new BusinessHours({
    ...everyDay("closed"),
    Sunday: [{ from: "02:00", to: "03:00" }],
    timeZone: "Europe/Amsterdam"
  });
  // 02:30 the first time, and again an hour later.
  assert.equal(through.isOpenAt(utc("2017-10-29T00:30:00Z")), true);
  assert.equal(through.isOpenAt(utc("2017-10-29T01:30:00Z")), true);
  assert.equal(through.isOpenAt(utc("2017-10-29T02:00:00Z")), false);

  // A period whose closing time is inside the repeated hour ends the first
  // time the clock reaches it.
  const until = new BusinessHours({
    ...everyDay("closed"),
    Sunday: [{ from: "01:00", to: "02:30" }],
    timeZone: "Europe/Amsterdam"
  });
  assert.equal(until.isOpenAt(utc("2017-10-29T00:29:59.999Z")), true);
  assert.equal(until.isOpenAt(utc("2017-10-29T00:30:00Z")), false);
  assert.equal(until.isOpenAt(utc("2017-10-29T01:30:00Z")), false);
});

check("getHolidays", () => {
  assert.deepEqual(hours.getHolidays(utc("2017-12-20T00:00:00Z")), [
    { startDate: "2017-12-23", endDate: "2018-01-02" }
  ]);
  assert.deepEqual(hours.getHolidays(utc("2017-12-01T00:00:00Z")), [
    { startDate: "2017-12-11", endDate: "2017-12-11" },
    { startDate: "2017-12-23", endDate: "2018-01-02" }
  ]);
});

check("formatWeeklyHours", () => {
  const week = hours.formatWeeklyHours({ locale: "en-GB" });
  assert.equal(week.length, 7);
  assert.deepEqual(week[0], {
    weekday: "Monday",
    closed: false,
    periods: [
      { from: "10:00", to: "13:30" },
      { from: "18:00", to: "22:00" }
    ],
    text: "10:00 – 13:30, 18:00 – 22:00"
  });
  assert.deepEqual(week[1], {
    weekday: "Tuesday",
    closed: true,
    periods: [],
    text: "Closed"
  });
  assert.deepEqual(week[6].periods[2], { from: "21:00", to: "24:00" });
});

check("an invalid configuration names every problem", () => {
  let caught;
  try {
    new BusinessHours({ Monday: [{ from: "25:00", to: "17:00" }] });
  } catch (error) {
    caught = error;
  }
  assert.ok(
    caught instanceof BusinessHoursConfigError,
    "throws the named error"
  );
  assert.equal(caught.name, "BusinessHoursConfigError");
  assert.equal(caught.errors.length, 7);
  assert.ok(
    caught.errors.includes(
      'Monday[0]: "from" must be "HH:MM" with hours 00-23, got "25:00".'
    )
  );
  assert.ok(
    caught.message.startsWith("Invalid business hours configuration:\n  - ")
  );
});

check("the shared instance and the default export", () => {
  assert.equal(library.default, businessHours);
  assert.ok(businessHours instanceof BusinessHours);
  businessHours.init(config);
  assert.equal(businessHours.isOpenNow(utc("2017-10-02T10:00:00Z")), true);
  assert.equal(businessHours.timeZone, "Europe/Amsterdam");
});

check(
  "keeps the names of what it exports, though the build is minified",
  () => {
    assert.equal(BusinessHours.name, "BusinessHours");
    assert.equal(BusinessHoursConfigError.name, "BusinessHoursConfigError");
    assert.equal(businessHours.constructor.name, "BusinessHours");
  }
);

check("the given configuration is left as it was", () => {
  const copy = JSON.stringify(config);
  new BusinessHours(config);
  assert.equal(JSON.stringify(config), copy);
});

// The ES module build, loaded the way a bundler or a modern Node loads it.
async function moduleBuild() {
  const { pathToFileURL } = require("node:url");
  const esm = await import(
    pathToFileURL(path.join(__dirname, "..", "dist", "index.mjs")).href
  );

  check("the ES module build exports and answers like the CommonJS one", () => {
    assert.deepEqual(Object.keys(esm).sort(), [
      "BusinessHours",
      "BusinessHoursConfigError",
      "businessHours",
      "default"
    ]);
    assert.equal(esm.default, esm.businessHours);
    assert.ok(esm.businessHours instanceof esm.BusinessHours);
    const same = new esm.BusinessHours(config);
    assert.equal(
      same.isOpenAt(utc("2017-10-02T10:00:00Z")),
      hours.isOpenAt(utc("2017-10-02T10:00:00Z"))
    );
    assert.deepEqual(
      same.nextOpeningHour(utc("2017-10-02T14:00:00Z")),
      utc("2017-10-02T16:00:00Z")
    );
    assert.equal(same.timeZone, "Europe/Amsterdam");
  });

  console.log(`${checks} checks passed.`);
}

moduleBuild().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

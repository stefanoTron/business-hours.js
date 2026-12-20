// Benchmark for business-hours.js v3. The v2 benchmark ran the same six
// operations on the same schedule, with the same inputs:
//
//   pnpm run bench

import { readFileSync } from "node:fs";
import moment from "moment-timezone";
import businessHours from "../dist/index.mjs";

const hours = JSON.parse(
  readFileSync(new URL("../tests/fixtures/hours.json", import.meta.url), "utf8")
);
businessHours.init(hours);
// A moment object, as the v2 benchmark passed: anything with valueOf() is accepted.
const now = moment.tz("2026-12-14 12:30:00", "Europe/Amsterdam");
const N = 20000;

function bench(name, fn) {
  for (let i = 0; i < 2000; i++) {
    fn();
  }
  const started = process.hrtime.bigint();
  for (let i = 0; i < N; i++) {
    fn();
  }
  const micros = Number(process.hrtime.bigint() - started) / N / 1000;
  console.log(name.padEnd(22), micros.toFixed(2).padStart(8), "us/op");
}

console.log(`business-hours.js v3 on Node ${process.version}`);
bench("isOpenNow(date)", () => businessHours.isOpenNow(now));
bench("isClosedNow(date)", () => businessHours.isClosedNow(now));
bench("willBeOpenOn(date)", () => businessHours.willBeOpenOn(now));
bench("isOnHoliday(date)", () => businessHours.isOnHoliday(now));
bench("nextOpeningDate()", () => businessHours.nextOpeningDate());
bench("nextOpeningHour()", () => businessHours.nextOpeningHour());

// The rows above ask about the same day again and again, which the library
// remembers. This one meets a day it has never resolved before on every call.
let day = 0;
const start = Date.UTC(2026, 11, 14, 11, 30);
bench("isOpenNow, first ask", () =>
  businessHours.isOpenNow(start + (day++ % 20000) * 86400000)
);

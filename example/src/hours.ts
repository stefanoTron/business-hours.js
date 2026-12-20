import type { BusinessHoursConfig } from "business-hours.js";
import week from "./hours.json";

/** The hours are Amsterdam wall-clock times, written for the browser's clock. */
export const timeZone: string = week.timeZone;

const pad = (value: number) => String(value).padStart(2, "0");
const date = (year: number, month: number, day: number) =>
  `${year}-${pad(month)}-${pad(day)}`;

/**
 * The configuration for one year: the week from `hours.json`, the days off,
 * and the one date with hours of its own.
 *
 * A real shop has its days off written down once; an example that must not go
 * stale writes them for whichever year it is asked about.
 */
export function hoursFor(year: number): BusinessHoursConfig {
  return {
    ...week,
    holidays: [
      date(year, 1, 1),
      `${date(year, 12, 25)}-${date(year, 12, 26)}`,
      `${date(year, 12, 31)}-${date(year + 1, 1, 1)}`
    ],
    // Christmas Eve closes early.
    exceptions: { [date(year, 12, 24)]: [{ from: "10:00", to: "14:00" }] }
  };
}

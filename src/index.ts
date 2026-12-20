import { BusinessHours } from "./BusinessHours";

/**
 * The shared instance, as in every earlier version: configure it once with
 * `init(config)` and import it anywhere.
 *
 * @example
 * ```ts
 * import businessHours from "business-hours.js";
 *
 * // `hours` is the configuration of the example of the class.
 * businessHours.init(hours);
 * businessHours.isOpenNow(); // true
 * ```
 */
// The type is written out for JSR, which refuses an exported symbol without one.
const businessHours: BusinessHours = new BusinessHours();

export { BusinessHours, businessHours };
export { BusinessHoursConfigError } from "./config";
export default businessHours;
export type {
  BusinessHoursConfig,
  DaySchedule,
  OpeningHoursInterval
} from "./config";
export type { DateInput, OpeningPeriod } from "./BusinessHours";
export type {
  FormatWeeklyHoursOptions,
  HolidayPeriod,
  WeekdayHours
} from "./format";

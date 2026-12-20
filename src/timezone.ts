/**
 * Time-zone conversion on top of `Intl.DateTimeFormat`, with no data files.
 *
 * The runtime already ships the IANA database inside its internationalisation
 * data; this module is the thinnest reliable way to query it. Every other
 * module reaches `Intl` for zone information only through here.
 */

import { civilFromDayNumber, dayNumberFrom } from "./time";

const MS_PER_DAY = 86400000;

/** `Date.UTC` maps years 0-99 to 1900-1899; this is the length of that detour. */
const MS_400_YEARS = (400 * 365 + 97) * MS_PER_DAY;

interface WallTime {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

interface Zone {
  readonly name: string;
  /** The wall clock shown in the zone at `instant`. */
  wallTimeAt(instant: number): WallTime;
  /** Zone time minus UTC, in milliseconds, in effect at `instant`. */
  offsetAt(instant: number): number;
  /**
   * Every instant at which the zone's wall clock reads exactly the given
   * wall time, earliest first: usually one, two on the night clocks fall
   * back. For a wall time that does not exist, the instant of the jump, which
   * is the earliest instant whose wall clock reads at least that time.
   *
   * @param wallMs - the wall time expressed as if it were UTC.
   */
  instantsForWall(wallMs: number): number[];
}

class InvalidTimeZoneError extends RangeError {
  readonly timeZone: string;

  constructor(timeZone: string) {
    super(`"${timeZone}" is not a valid IANA time zone.`);
    this.name = "InvalidTimeZoneError";
    this.timeZone = timeZone;
  }
}

// en-US with these options prints fixed-width fields, for example
// "07/15/2026 AD, 09:05:03" or "04/20/271822 BC, 00:17:30". Reading that
// string costs about a third of `formatToParts`.
const STRING_SHAPE =
  /^(\d{1,2})\/(\d{1,2})\/(\d+)( BC| AD)?, (\d{2}):(\d{2}):(\d{2})$/;

function parseWallTime(text: string, millisecond: number): WallTime | null {
  const match = STRING_SHAPE.exec(text);
  if (!match || Number(match[5]) > 23) {
    return null;
  }
  const printedYear = Number(match[3]);
  return {
    year: match[4] === " BC" ? 1 - printedYear : printedYear,
    month: Number(match[1]),
    day: Number(match[2]),
    hour: Number(match[5]),
    minute: Number(match[6]),
    second: Number(match[7]),
    millisecond
  };
}

// The day periods that place an hour in the afternoon or at night, as an
// engine printing a twelve-hour clock reports them for en-US.
const AFTER_NOON =
  /^(?:P(?:\.?M\.?)?|noon|in the (?:afternoon|evening)|at night)$/i;

function wallTimeFromParts(
  parts: readonly Intl.DateTimeFormatPart[],
  millisecond: number
): WallTime {
  let year = 0;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let beforeCommonEra = false;
  let twelveHourClock = false;
  let afternoon = false;
  for (const part of parts) {
    switch (part.type) {
      case "year":
        year = Number(part.value);
        break;
      case "month":
        month = Number(part.value);
        break;
      case "day":
        day = Number(part.value);
        break;
      case "hour":
        hour = Number(part.value);
        break;
      case "minute":
        minute = Number(part.value);
        break;
      case "second":
        second = Number(part.value);
        break;
      case "era":
        beforeCommonEra = part.value.startsWith("B");
        break;
      case "dayPeriod":
        twelveHourClock = true;
        afternoon = AFTER_NOON.test(part.value);
        break;
      default:
        break;
    }
  }
  if (beforeCommonEra) {
    // Year 1 BC is astronomical year 0.
    year = 1 - year;
  }
  if (twelveHourClock) {
    // An engine that ignored the hour cycle asked for.
    hour = (hour % 12) + (afternoon ? 12 : 0);
  }
  if (hour === 24) {
    // An engine reporting midnight as the end of the day it closes.
    hour = 0;
    const nextDay = civilFromDayNumber(dayNumberFrom(year, month, day) + 1);
    year = nextDay.year;
    month = nextDay.month;
    day = nextDay.day;
  }
  return { year, month, day, hour, minute, second, millisecond };
}

function readWallTime(
  dateTimeFormat: Intl.DateTimeFormat,
  instant: number
): WallTime {
  // Intl prints whole seconds and rejects an instant outside Date's range,
  // so the instant goes through untouched.
  const millisecond = instant - Math.floor(instant / 1000) * 1000;
  const parsed = parseWallTime(dateTimeFormat.format(instant), millisecond);
  if (parsed) {
    return parsed;
  }
  return wallTimeFromParts(dateTimeFormat.formatToParts(instant), millisecond);
}

function wallTimeAsUtcMs(wall: WallTime): number {
  const { year, month, day, hour, minute, second, millisecond } = wall;
  const whole =
    year >= 0 && year <= 99
      ? Date.UTC(year + 400, month - 1, day, hour, minute, second) -
        MS_400_YEARS
      : Date.UTC(year, month - 1, day, hour, minute, second);
  return whole + millisecond;
}

function createZone(name: string, dateTimeFormat: Intl.DateTimeFormat): Zone {
  function offsetAt(instant: number): number {
    return wallTimeAsUtcMs(readWallTime(dateTimeFormat, instant)) - instant;
  }

  function instantsForWall(wallMs: number): number[] {
    // The offset a day either side of the wall time. They differ only when a
    // transition falls within a day of it.
    const before = offsetAt(wallMs - MS_PER_DAY);
    const after = offsetAt(wallMs + MS_PER_DAY);
    if (before === after) {
      return [wallMs - before];
    }
    const withBefore = wallMs - before;
    const withAfter = wallMs - after;
    const beforeValid = offsetAt(withBefore) === before;
    const afterValid = offsetAt(withAfter) === after;
    // Twice: the clock fell back. Once: unambiguous. Never: the clock sprang
    // forward over this wall time.
    if (beforeValid) {
      return afterValid ? [withBefore, withAfter] : [withBefore];
    }
    if (afterValid) {
      return [withAfter];
    }
    // Find the instant of the jump: the first instant on this side of it.
    let low = withAfter;
    let high = withBefore;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (offsetAt(middle) === before) {
        low = middle;
      } else {
        high = middle;
      }
    }
    return [high];
  }

  return Object.freeze({
    name,
    wallTimeAt(instant: number) {
      return readWallTime(dateTimeFormat, instant);
    },
    offsetAt,
    instantsForWall
  });
}

// Keyed by the spelling given, which a caller may vary without end: past this
// many, the cache starts over.
const zones = new Map<string, Zone>();
const ZONE_CACHE_LIMIT = 100;

function getZone(name: string): Zone {
  const existing = zones.get(name);
  if (existing) {
    return existing;
  }
  let dateTimeFormat: Intl.DateTimeFormat;
  try {
    dateTimeFormat = new Intl.DateTimeFormat("en-US", {
      timeZone: name,
      hourCycle: "h23",
      era: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  } catch {
    throw new InvalidTimeZoneError(name);
  }
  const zone = createZone(name, dateTimeFormat);
  if (zones.size >= ZONE_CACHE_LIMIT) {
    zones.clear();
  }
  zones.set(name, zone);
  return zone;
}

function localTimeZoneName(): string {
  const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return resolved === undefined ? "UTC" : resolved;
}

export {
  InvalidTimeZoneError,
  getZone,
  localTimeZoneName,
  parseWallTime,
  readWallTime,
  wallTimeAsUtcMs,
  wallTimeFromParts
};
export type { WallTime, Zone };

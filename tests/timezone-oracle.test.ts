import moment from "moment-timezone";
import { describe, expect, it } from "vitest";
import {
  getZone,
  wallTimeAsUtcMs,
  type WallTime,
  type Zone
} from "../src/timezone";

/**
 * moment-timezone computes with its own copy of the IANA database; this
 * engine asks the runtime's `Intl`. Agreeing with the former across every
 * zone and every transition is the strongest check available that the
 * offset-search is right.
 */

const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;

// Past transitions are stable in tzdata; predicted ones are revised between
// releases, so stop at the end of the current year to stay deterministic.
const FROM = Date.UTC(2000, 0, 1);
const TO = Date.UTC(new Date().getUTCFullYear(), 11, 31);

function wallOf(instant: number, zone: string): WallTime {
  const value = moment.tz(instant, zone);
  return {
    year: value.year(),
    month: value.month() + 1,
    day: value.date(),
    hour: value.hour(),
    minute: value.minute(),
    second: value.second(),
    millisecond: value.millisecond()
  };
}

function sameWall(a: WallTime, b: WallTime): boolean {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute &&
    a.second === b.second &&
    a.millisecond === b.millisecond
  );
}

function show(wall: WallTime): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)} ${pad(wall.hour)}:${pad(wall.minute)}:${pad(wall.second)}.${pad(wall.millisecond).slice(0, 3)}`;
}

/** A repeatable source of fractions, so a failure reproduces exactly. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function wallAsUtc(wallMs: number): WallTime {
  const date = new Date(wallMs);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    millisecond: date.getUTCMilliseconds()
  };
}

const names = moment.tz.names();
const nextRandom = random(20261214);

function transitionsOf(name: string): number[] {
  const data = moment.tz.zone(name);
  if (!data) {
    return [];
  }
  return data.untils.filter(
    (instant) => instant >= FROM && instant <= TO && Number.isFinite(instant)
  );
}

/**
 * Zones the runtime does not know, and zones whose clock it reads differently
 * from moment's. The two databases are revised apart, so a few zones are out
 * of step at any time; the tests that lean on moment's skip those.
 */
function zonesApart(): { unknown: Set<string>; differing: Set<string> } {
  const unknown = new Set<string>();
  const differing = new Set<string>();
  for (const name of names) {
    let zone: Zone;
    try {
      zone = getZone(name);
    } catch {
      unknown.add(name);
      continue;
    }
    const samples: number[] = [];
    for (let i = 0; i < 24; i++) {
      samples.push(FROM + Math.floor(nextRandom() * (TO - FROM)));
    }
    for (const transition of transitionsOf(name)) {
      for (const delta of [-1, 0, 1, -HOUR, HOUR, -DAY, DAY]) {
        samples.push(transition + delta);
      }
    }
    if (
      samples.some(
        (instant) => !sameWall(zone.wallTimeAt(instant), wallOf(instant, name))
      )
    ) {
      differing.add(name);
    }
  }
  return { unknown, differing };
}

// Each test asks moment-timezone about every zone and every clock change:
// seconds of work here, and more on a slow machine.
const SWEEP = 60000;

describe("the zone engine agrees with moment-timezone", () => {
  it(
    "reads the same wall clock for the same instant in nearly every zone",
    () => {
      const { unknown, differing } = zonesApart();
      const apart = [...unknown, ...differing];
      // A non-empty list means the two databases are out of step for that zone
      // (a tzdata revision), not that the engine is wrong: reading a wall clock
      // is a direct question to the runtime. A long list would mean the engine.
      expect(apart.length, `zones apart: ${apart.join(", ")}`).toBeLessThan(
        names.length / 10
      );
    },
    SWEEP
  );

  it(
    "resolves wall times the same way around every transition",
    () => {
      const { unknown } = zonesApart();
      const mismatches: string[] = [];
      const drifted: string[] = [];
      let checks = 0;
      let transitions = 0;
      let ambiguous = 0;
      let nonexistent = 0;

      for (const name of names) {
        if (unknown.has(name)) {
          continue;
        }
        const zone = getZone(name);
        for (const transition of transitionsOf(name)) {
          const offsetBefore =
            moment.tz(transition - 1, name).utcOffset() * MINUTE;
          const offsetAfter = moment.tz(transition, name).utcOffset() * MINUTE;
          // Where the runtime places this change differently, moment's offsets
          // describe another clock: a revision of the data, not an answer to
          // check. Only that change is left out, never the whole zone.
          if (
            zone.offsetAt(transition - 1) !== offsetBefore ||
            zone.offsetAt(transition) !== offsetAfter
          ) {
            drifted.push(name);
            continue;
          }
          transitions++;
          const low = Math.min(offsetBefore, offsetAfter);
          const high = Math.max(offsetBefore, offsetAfter);
          const probes = [
            transition + low - 2 * HOUR,
            transition + low - 1,
            transition + low,
            transition + low + 1,
            transition + low + 30 * MINUTE,
            transition + (low + high) / 2,
            transition + high - 30 * MINUTE,
            transition + high - 1,
            transition + high,
            transition + high + 1,
            transition + high + 2 * HOUR,
            transition + low + Math.floor(nextRandom() * (high - low))
          ];
          for (const wallMs of probes) {
            checks++;
            const wall = wallAsUtc(wallMs);
            // Ask moment whether each candidate lands on that wall clock; two
            // answers agree only if the wall time occurs twice.
            const withBefore = wallMs - offsetBefore;
            const withAfter = wallMs - offsetAfter;
            const beforeExists = sameWall(wallOf(withBefore, name), wall);
            const afterExists = sameWall(wallOf(withAfter, name), wall);
            let expected: number[];
            if (offsetBefore === offsetAfter) {
              expected = [withBefore];
            } else if (beforeExists && afterExists) {
              ambiguous++;
              expected =
                offsetBefore > offsetAfter
                  ? [withBefore, withAfter]
                  : [withAfter, withBefore];
            } else if (beforeExists) {
              expected = [withBefore];
            } else if (afterExists) {
              expected = [withAfter];
            } else {
              nonexistent++;
              expected = [transition];
            }
            const actual = zone.instantsForWall(wallMs);
            if (
              actual.length !== expected.length ||
              actual.some((v, i) => v !== expected[i])
            ) {
              if (mismatches.length < 10) {
                const render = (instants: number[]) =>
                  instants
                    .map((i) => `${i} (${show(wallOf(i, name))})`)
                    .join(", ");
                mismatches.push(
                  `${name}: wall ${show(wall)} ours=[${render(actual)}] moment=[${render(expected)}]`
                );
              }
            }
          }
        }
      }

      expect(checks).toBeGreaterThan(100000);
      expect(ambiguous).toBeGreaterThan(1000);
      expect(nonexistent).toBeGreaterThan(1000);
      expect(mismatches).toEqual([]);
      // A revision of the data moves a few changes; more would be something else.
      expect(drifted.length, drifted.join(", ")).toBeLessThan(transitions / 50);
    },
    SWEEP
  );

  // A property of the engine alone, on instants moment's data finds
  // interesting: whatever the runtime's database says, an instant must come
  // back from the wall clock it reads.
  it(
    "round-trips instants next to every transition",
    () => {
      const mismatches: string[] = [];
      for (const name of names) {
        let zone: Zone;
        try {
          zone = getZone(name);
        } catch {
          continue;
        }
        for (const transition of transitionsOf(name)) {
          for (const delta of [-1, 0, 1, -HOUR, HOUR]) {
            const instant = transition + delta;
            const wallMs = wallTimeAsUtcMs(zone.wallTimeAt(instant));
            if (!zone.instantsForWall(wallMs).includes(instant)) {
              mismatches.push(
                `${name}: ${instant} is lost through ${show(wallAsUtc(wallMs))}`
              );
            }
          }
        }
      }
      expect(mismatches).toEqual([]);
    },
    SWEEP
  );
});

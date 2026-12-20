import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BusinessHours,
  BusinessHoursConfigError,
  businessHours,
  type BusinessHoursConfig
} from "../src/index";
import {
  blocksOf,
  complaintsOf,
  examplesContext,
  runIn,
  scriptOf
} from "./examples";

/**
 * The code blocks of the README are run here as a reader follows the page: each
 * one with the blocks before it, since a block may use what an earlier one
 * declared. Wherever a statement states its answer in a comment, the answer is
 * compared with what the statement really gives. The block written in
 * TypeScript is compiled too.
 */

const README = new URL("../README.md", import.meta.url);

describe("the README", () => {
  const blocks = blocksOf(readFileSync(README, "utf8"));
  const json = blocks.filter((block) => block.language === "json");
  const typescript = blocks.filter((block) => block.language === "ts");
  const javascript = blocks.filter((block) => block.language === "js");
  const hours = JSON.parse(json[0]?.code ?? "null");

  const warehouseHours: BusinessHoursConfig = {
    Monday: [{ from: "09:00", to: "17:00" }],
    Tuesday: [{ from: "09:00", to: "17:00" }],
    Wednesday: [{ from: "09:00", to: "17:00" }],
    Thursday: [{ from: "09:00", to: "17:00" }],
    Friday: [{ from: "09:00", to: "17:00" }],
    Saturday: "closed",
    Sunday: "closed",
    timeZone: "UTC"
  };

  /**
   * Reads the page up to code block number `last`, in a context of its own,
   * and holds block `last` to what it says. The blocks before it are only read,
   * each having a test of its own.
   */
  function read(last: number) {
    const { context, failures } = examplesContext(
      {
        "business-hours.js": {
          default: businessHours,
          BusinessHours,
          BusinessHoursConfigError
        },
        "./hours.json": { default: hours }
      },
      { restaurantHours: hours, warehouseHours }
    );
    for (const [index, block] of javascript.slice(0, last).entries()) {
      runIn(
        scriptOf(block.code).script,
        context,
        failures,
        `code block ${index + 1}`
      );
    }
    const foundSoFar = failures.length;
    runIn(
      scriptOf(javascript[last]!.code).script,
      context,
      failures,
      `code block ${last + 1}`
    );
    expect(failures.slice(foundSoFar)).toEqual([]);
  }

  it("shows one JSON block, and it is a configuration the library accepts", () => {
    expect(json).toHaveLength(1);
    expect(() => new BusinessHours(hours)).not.toThrow();
  });

  javascript.forEach((_block, index) => {
    it(`code block ${index + 1} runs and answers what it says`, () => {
      read(index);
    });
  });

  it("states an answer in every block, except in one that asks about now, whose answer moves with the clock", () => {
    for (const block of javascript) {
      const asksAboutNow = /is(?:Open|Closed)Now\(\)/.test(block.code);
      expect(
        asksAboutNow || scriptOf(block.code).answers > 0,
        block.code.split("\n")[0]
      ).toBe(true);
    }
  });

  it("shows one TypeScript block, and it is valid under the compiler settings of the library", () => {
    expect(typescript).toHaveLength(1);
    expect(
      complaintsOf(
        { "readme.ts": typescript[0]!.code, "hours.json": json[0]!.code },
        { resolveJsonModule: true }
      )
    ).toBe("");
  }, 30_000);
});

import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as index from "../src/index";
import {
  BusinessHours,
  BusinessHoursConfigError,
  businessHours
} from "../src/index";
import {
  complaintsOf,
  examplesContext,
  runIn,
  scriptOf,
  statementsOf
} from "./examples";

/**
 * The JSDoc of the sources is the documentation: JSR renders it, and an editor
 * shows it over a name. Every `@example` of `src/` runs here on its own, with
 * the example of the class run before it, because that declares `hours` and
 * `shop`, which the others ask. The clock is stopped where the examples say it
 * is: ten in the morning of Monday 14 December 2026, in Amsterdam.
 *
 * The examples carry no type syntax, so that they run as they are written, and
 * all of them together are compiled as one TypeScript file, under the settings
 * of the library.
 */

const SOURCES = new URL("../src/", import.meta.url);

/** Where the examples say it is: Monday 14 December 2026, ten in Amsterdam. */
const NOW = new Date("2026-12-14T09:00:00Z");

/** What the examples import, by the name they import it by. */
const PROVIDED = {
  "business-hours.js": {
    default: businessHours,
    BusinessHours,
    BusinessHoursConfigError
  }
};

/**
 * The members of the class that are not private: the names of its prototype,
 * without the ones its source declares `private`.
 */
const MEMBERS = (() => {
  const source = readFileSync(new URL("BusinessHours.ts", SOURCES), "utf8");
  const secret = new Set(
    [...source.matchAll(/^\s+private (?:get )?(\w+)/gm)].map(
      (match) => match[1]
    )
  );
  return Object.getOwnPropertyNames(BusinessHours.prototype).filter(
    (name) => !secret.has(name)
  );
})();

/** The types the entry point exports, read from its `export` statements. */
const TYPES = [
  ...readFileSync(new URL("index.ts", SOURCES), "utf8").matchAll(
    /^export type \{([^}]*)\}|^export (?:type|interface) (\w+)/gm
  )
].flatMap((match) =>
  (match[1] ?? match[2]!)
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "")
);

/**
 * What each member throws, by type. Its documentation has to say exactly this;
 * whether it is true is what the unit tests of the library hold it to.
 */
const THROWS: Record<string, string[]> = {
  constructor: ["BusinessHoursConfigError"],
  init: ["BusinessHoursConfigError"],
  timeZone: ["Error"],
  isOpenNow: ["TypeError", "Error"],
  isOpenAt: ["TypeError", "Error"],
  isClosedNow: ["TypeError", "Error"],
  isClosedAt: ["TypeError", "Error"],
  willBeOpenOn: ["TypeError", "Error"],
  isOpenTomorrow: ["TypeError", "Error"],
  isOpenAfterTomorrow: ["TypeError", "Error"],
  nextOpeningDate: ["TypeError", "Error"],
  nextOpeningHour: ["TypeError", "Error"],
  nextClosingHour: ["TypeError", "Error"],
  getOpeningPeriods: ["TypeError", "Error"],
  getHolidays: ["TypeError", "Error"],
  formatWeeklyHours: ["RangeError", "Error"],
  isOnHoliday: ["TypeError", "Error"],
  isOnHolidayInDays: ["Error", "TypeError"]
};

/** One JSDoc comment of a source file, without its stars. */
interface Doc {
  /** The file it is in, for the report. */
  file: string;
  comment: string;
  /** What it documents, as written, to the end of its list of parameters. */
  declared: string;
  /** The name of what it documents, or null when that is not recognised. */
  symbol: string | null;
}

/** The name a declaration declares. */
function symbolOf(declared: string): string | null {
  const line = declared.trim();
  if (line.startsWith("constructor(")) {
    return "constructor";
  }
  return (
    line.match(/^(?:class|interface|type|const|function) (\w+)/)?.[1] ??
    line.match(/^get (\w+)/)?.[1] ??
    line.match(/^(\w+)\(/)?.[1] ??
    null
  );
}

/**
 * What follows a comment, up to the line that closes the list of parameters of
 * what it documents. A `//` line in between is skipped.
 */
function declaredAfter(source: string): string {
  const lines: string[] = [];
  let open = 0;
  for (const line of source.split("\n")) {
    if (
      lines.length === 0 &&
      (line.trim() === "" || line.trim().startsWith("//"))
    ) {
      continue;
    }
    lines.push(line);
    open += (line.match(/\(/g)?.length ?? 0) - (line.match(/\)/g)?.length ?? 0);
    if (open <= 0) {
      break;
    }
  }
  return lines.join("\n");
}

function docsOf(source: string, file: string): Doc[] {
  const docs: Doc[] = [];
  for (const match of source.matchAll(/\/\*\*([\s\S]*?)\*\/[ \t]*([^\n]*)/g)) {
    const comment = match[1]!
      .split("\n")
      .map((line) => line.replace(/^\s*\* ?/, ""))
      .join("\n")
      .trim();
    // A comment sits above what it documents, or at the end of its line.
    const declared =
      match[2]!.trim() !== ""
        ? match[2]!
        : declaredAfter(source.slice(match.index! + match[0].length));
    docs.push({ file, comment, declared, symbol: symbolOf(declared) });
  }
  return docs;
}

/** The fenced blocks of the `@example` parts of a comment. */
function examplesOf(
  comment: string
): Array<{ language: string; code: string }> {
  const blocks: Array<{ language: string; code: string }> = [];
  for (const part of comment.split(/^@example\s*$/m).slice(1)) {
    // An example ends where the next tag begins.
    const body = part.split(/^@\w+/m)[0]!;
    for (const match of body.matchAll(/```(\w*)\n([\s\S]*?)^```$/gm)) {
      blocks.push({ language: match[1]!, code: match[2]! });
    }
  }
  return blocks;
}

/** The error types a comment says its subject throws. */
const thrownOf = (comment: string): string[] =>
  [...comment.matchAll(/@throws \{(\w+)\}/g)].map((match) => match[1]!);

/** The names of the parameters of a declaration. */
function parametersOf(declared: string): string[] {
  const list = declared.slice(
    declared.indexOf("(") + 1,
    declared.lastIndexOf(")")
  );
  return list === ""
    ? []
    : list.split(",").map((parameter) => parameter.trim().match(/^\w+/)![0]);
}

const docs = readdirSync(SOURCES)
  .filter((name) => name.endsWith(".ts"))
  .sort()
  .flatMap((name) =>
    docsOf(readFileSync(new URL(name, SOURCES), "utf8"), name)
  );

/** The comments that document a member of the class. */
const memberDocs = docs.filter(
  (doc) => doc.file === "BusinessHours.ts" && MEMBERS.includes(doc.symbol ?? "")
);

/** Every documented name with its examples, in the order of the sources. */
const documented = docs.flatMap((doc) =>
  examplesOf(doc.comment).map((example) => ({ ...doc, ...example }))
);

/** The example of the class declares what the others use, so it comes first. */
const ordered = [
  ...documented.filter((doc) => doc.symbol === "BusinessHours"),
  ...documented.filter((doc) => doc.symbol !== "BusinessHours")
];

/**
 * The examples as one TypeScript file: the example of the class at the top,
 * where it declares what the others use, and each of the others in a block of
 * its own. Their import lines are joined into one.
 */
function typescriptOf(): string {
  const defaults = new Set<string>();
  const named = new Set<string>();
  const bodies = ordered.map((doc) => {
    const lines = doc.code.split("\n").filter((line) => {
      const match = line.match(
        /^import\s+(?:(\w+)\s*,\s*)?\{\s*([^}]*)\}\s+from\s+["']business-hours\.js["'];?$|^import\s+(\w+)\s+from\s+["']business-hours\.js["'];?$/
      );
      if (!match) {
        return true;
      }
      for (const name of [match[1], match[3]]) {
        if (name !== undefined) {
          defaults.add(name);
        }
      }
      for (const name of (match[2] ?? "").split(",")) {
        if (name.trim() !== "") {
          named.add(name.trim());
        }
      }
      return false;
    });
    const code = lines.join("\n").trim();
    return doc.symbol === "BusinessHours" ? code : `{\n${code}\n}`;
  });
  const importing = [
    ...defaults,
    ...(named.size === 0 ? [] : [`{ ${[...named].sort().join(", ")} }`])
  ].join(", ");
  return [`import ${importing} from "business-hours.js";`, ...bodies].join(
    "\n\n"
  );
}

describe("the JSDoc of the sources", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A context with the clock of the test, in which the example of the class has run. */
  function contextWithShop() {
    // A context has a `Date` of its own unless it is given this one.
    const run = examplesContext(PROVIDED, { Date });
    for (const doc of documented.filter(
      (doc) => doc.symbol === "BusinessHours"
    )) {
      runIn(
        scriptOf(doc.code).script,
        run.context,
        run.failures,
        `${doc.file}: ${doc.symbol}`
      );
    }
    expect(run.failures).toEqual([]);
    return run;
  }

  documented.forEach((doc) => {
    it(`the example of ${doc.symbol ?? "an unnamed thing"} in ${doc.file} runs and answers what it says`, () => {
      const { script, answers } = scriptOf(doc.code);
      // An example without an answer is run, but nothing of it is compared.
      expect(answers).toBeGreaterThan(0);
      const { context, failures } = contextWithShop();
      runIn(script, context, failures, `${doc.file}: ${doc.symbol}`);
      expect(failures).toEqual([]);
    });
  });

  it("runs its examples where the clock stands still, at the instant the examples name", () => {
    const { context, failures } = contextWithShop();
    const { script } = scriptOf(`Date.now(); // ${NOW.getTime()}`);
    runIn(script, context, failures, "clock");
    expect(failures).toEqual([]);
  });

  it("gives every member of the class an example", () => {
    for (const member of MEMBERS) {
      expect(
        memberDocs.some(
          (doc) => doc.symbol === member && examplesOf(doc.comment).length > 0
        ),
        member
      ).toBe(true);
    }
  });

  it("gives everything the package exports an example", () => {
    // The default export is the shared instance, documented as `businessHours`.
    const values = Object.keys(index).filter((name) => name !== "default");
    for (const name of [...values, ...TYPES]) {
      expect(
        documented.some((doc) => doc.symbol === name),
        name
      ).toBe(true);
    }
  });

  it("gives every example the name of what it documents", () => {
    expect(documented.every((doc) => doc.symbol !== null)).toBe(true);
  });

  it("says of every member exactly what it throws, by type", () => {
    expect(Object.keys(THROWS).sort()).toEqual([...MEMBERS].sort());
    for (const doc of memberDocs) {
      // A type may be named twice, for two reasons.
      const said = [...new Set(thrownOf(doc.comment))].sort();
      expect(said, doc.symbol ?? "").toEqual([...THROWS[doc.symbol!]!].sort());
    }
  });

  it("documents every parameter of every member", () => {
    for (const doc of memberDocs) {
      for (const parameter of parametersOf(doc.declared)) {
        expect(
          new RegExp(`^@param ${parameter} -`, "m").test(doc.comment),
          `${doc.symbol}: ${parameter}`
        ).toBe(true);
      }
    }
  });

  it("writes every example as a TypeScript block", () => {
    const asked = docs.reduce(
      (count, doc) => count + doc.comment.split(/^@example\s*$/m).length - 1,
      0
    );
    // An example that is not in a block would be neither run nor noticed.
    expect(documented).toHaveLength(asked);
    expect(documented.every((doc) => doc.language === "ts")).toBe(true);
  });

  it("says where `shop` and `hours` come from, where an example uses one without declaring it", () => {
    // The examples of the members are read with the class; the others stand alone.
    const standing = documented.filter(
      (doc) => !MEMBERS.includes(doc.symbol ?? "")
    );
    for (const doc of standing) {
      // A comment may well use either word, and so does the name of the
      // package in an import line: only the other code counts.
      const lines = doc.code
        .split("\n")
        .filter((line) => !/^\s*import\b/.test(line));
      const code = lines.join("\n");
      const written = statementsOf(lines)
        .map(({ statement }) => statement.code)
        .join("\n");
      for (const name of ["shop", "hours"]) {
        const used =
          new RegExp(`\\b${name}\\b`).test(written) &&
          !new RegExp(`\\b(?:const|let|var) ${name}\\b`).test(written);
        if (used) {
          expect(
            code.includes("example of the class"),
            `${doc.symbol}: ${name}`
          ).toBe(true);
        }
      }
    }
  });

  it("is valid TypeScript, under the compiler settings of the library", () => {
    expect(complaintsOf({ "examples.ts": typescriptOf() })).toBe("");
  }, 30_000);
});

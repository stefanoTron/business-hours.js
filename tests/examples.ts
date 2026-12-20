import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/**
 * Code examples that state their answers, as the README and the JSDoc of the
 * sources do. An example runs as a reader follows it, and wherever a
 * statement states its answer in a comment, the answer is compared with what
 * the statement really gives, so that neither can drift away from the library.
 *
 * A statement states its answer in one of two ways: a comment at its end, for
 * one value, or comment lines directly below it, for a value too long for one.
 *
 * An example written in TypeScript is also compiled, under the settings of the
 * library, with {@link complaintsOf}.
 */

export interface Block {
  language: string;
  code: string;
}

/** A statement as written, which may run over more than one line. */
export interface Statement {
  /** Its code: its lines without their comments. */
  code: string;
  /** The indentation of its first line. */
  indent: string;
  /** The comment at the end of its last line, or null. */
  trailing: string | null;
}

/** A statement of a block, and the lines it occupies. */
interface Placed {
  statement: Statement;
  first: number;
  last: number;
}

/** An answer as written and as computed, made comparable. */
export function normalise(text: string): string {
  return text.replace(/\s+/g, "").replace(/'/g, '"');
}

/** The fenced code blocks of a page, in order. */
export function blocksOf(markdown: string): Block[] {
  const blocks: Block[] = [];
  const pattern = /^```(\w+)\n([\s\S]*?)^```$/gm;
  for (const match of markdown.matchAll(pattern)) {
    blocks.push({ language: match[1]!, code: match[2]! });
  }
  return blocks;
}

/** Where a `//` that starts a comment begins in a line, or -1 if there is none. */
function commentStart(line: string): number {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;
    if (quote) {
      if (char === "\\") {
        i++;
      } else if (char === quote) {
        quote = null;
      }
    } else if (char === "'" || char === '"' || char === "`") {
      quote = char;
    } else if (char === "/" && line[i + 1] === "/") {
      return i;
    }
  }
  return -1;
}

/**
 * The statements of a block. A line continues the statement before it when
 * that one has not ended, as after an opening bracket or before a closing
 * one; the formatter of the page wraps long lines that way.
 */
export function statementsOf(lines: string[]): Placed[] {
  const placed: Placed[] = [];
  lines.forEach((line, index) => {
    const at = commentStart(line);
    const code = at >= 0 ? line.slice(0, at) : line;
    const trailing = at >= 0 && line.slice(at + 2).trim() !== "";
    if (code.trim() === "") {
      return;
    }
    const previous = placed[placed.length - 1];
    const unbroken = previous?.last === index - 1;
    const open =
      previous !== undefined && !/[;{}]$/.test(previous.statement.code.trim());
    if (previous && unbroken && open) {
      previous.statement.code += `\n${code}`;
      previous.statement.trailing = trailing ? line.slice(at + 2) : null;
      previous.last = index;
    } else {
      placed.push({
        statement: {
          code,
          indent: line.match(/^\s*/)?.[0] ?? "",
          trailing: trailing ? line.slice(at + 2) : null
        },
        first: index,
        last: index
      });
    }
  });
  return placed;
}

const NOT_AN_EXPRESSION =
  /^(?:var|const|let|function|class|if|else|for|while|return|throw|try|catch|import)\b/;

/** Whether a statement is a bare expression, the kind that can state an answer. */
export function isExpression(code: string): boolean {
  const trimmed = code.trim();
  return (
    trimmed.endsWith(";") &&
    !NOT_AN_EXPRESSION.test(trimmed) &&
    !/^[{})]/.test(trimmed)
  );
}

interface Stated {
  text: string;
  /** How many comment lines below the statement hold the answer. */
  linesBelow: number;
}

/** The answer a statement states, or null when it states none. */
export function statedAnswer(
  statement: Statement,
  linesBelow: string[]
): Stated | null {
  if (statement.trailing !== null) {
    return { text: statement.trailing, linesBelow: 0 };
  }
  // Comment lines directly below, until a blank line or a line of code.
  const below: string[] = [];
  for (const line of linesBelow) {
    const start = commentStart(line);
    if (start !== 0 || line.slice(start + 2).trim() === "") {
      break;
    }
    below.push(line.slice(start + 2));
  }
  return below.length === 0
    ? null
    : { text: below.join(" "), linesBelow: below.length };
}

/** Replaces each import line with the things it names, from what is provided. */
export function withoutImports(code: string): string {
  return code.replace(
    /^import\s+([\s\S]*?)\s+from\s+["']([^"']+)["'];?[ \t]*$/gm,
    (_match, clause: string, specifier: string) => {
      const source = `__imports[${JSON.stringify(specifier)}]`;
      const braces = clause.indexOf("{");
      const defaultName = (braces === -1 ? clause : clause.slice(0, braces))
        .replace(/,$/, "")
        .trim();
      const named =
        braces === -1
          ? []
          : clause.slice(braces + 1, clause.lastIndexOf("}")).split(",");
      return [
        ...(defaultName ? [`var ${defaultName} = ${source}.default;`] : []),
        ...named
          .map((part) => part.trim())
          .filter((part) => part !== "" && !part.startsWith("type "))
          .map((part) => {
            const [name, alias] = part.split(/\s+as\s+/);
            return `var ${alias ?? name} = ${source}[${JSON.stringify(name)}];`;
          })
      ].join("\n");
    }
  );
}

/**
 * A block as a script that checks each stated answer where it stands, through
 * `__check` of the context. A declaration at the very top of a block becomes a
 * global of the context, so that it stays in reach of the blocks after it.
 */
export function scriptOf(code: string): { script: string; answers: number } {
  const lines = withoutImports(code)
    .replace(/^(?:const|let) /gm, "var ")
    .split("\n");
  const rewritten = [...lines];
  let answers = 0;
  for (const { statement, first, last } of statementsOf(lines)) {
    const stated = isExpression(statement.code)
      ? statedAnswer(statement, lines.slice(last + 1))
      : null;
    if (!stated) {
      continue;
    }
    const expression = statement.code.trim().replace(/;$/, "");
    rewritten[first] =
      `${statement.indent}__check(() => (${expression}), ${JSON.stringify(stated.text)}, ${first + 1});`;
    const until = last + stated.linesBelow;
    for (let i = first + 1; i <= until; i++) {
      rewritten[i] = "";
    }
    answers++;
  }
  return { script: rewritten.join("\n"), answers };
}

/** What `__imports` of a context holds: for each module, its exports by name. */
export type Provided = Record<string, Record<string, unknown>>;

/**
 * A context for examples to run in, with the given names and the given modules
 * in reach of their import lines. Every answer found wrong is collected in
 * `failures`, saying where it was found.
 */
export function examplesContext(provided: Provided, names: object) {
  const failures: string[] = [];
  // A context has a `Date` of its own unless `names` holds one.
  const sandbox = {
    ...names,
    __imports: provided,
    /** The block being run, as {@link runIn} names it. */
    __where: "",
    __check: (answer: () => unknown, stated: string, at: number) => {
      const actual = inspect(answer(), { depth: null, breakLength: Infinity });
      if (normalise(actual) !== normalise(stated)) {
        failures.push(
          `${sandbox.__where}, line ${at}: the code gives ${normalise(actual)}; the page says ${normalise(stated)}`
        );
      }
    }
  };
  return { context: vm.createContext(sandbox), failures };
}

/** Runs a script of {@link scriptOf} in a context; a throw is collected, not raised. */
export function runIn(
  script: string,
  context: vm.Context,
  failures: string[],
  filename: string
): void {
  (context as { __where: string }).__where = filename;
  try {
    vm.runInContext(script, context, { filename });
  } catch (error) {
    failures.push(`${filename}: a block threw: ${(error as Error).message}`);
  }
}

const TSC = fileURLToPath(new URL("../node_modules/.bin/tsc", import.meta.url));
const TSCONFIG = fileURLToPath(new URL("../tsconfig.json", import.meta.url));
const ENTRY = fileURLToPath(new URL("../src/index.ts", import.meta.url));

/**
 * Compiles files together under the compiler settings of the library, with
 * `options` added, and returns what the compiler has to say: nothing for code
 * that is valid. What the files import from `business-hours.js` is found at the
 * entry point of the sources.
 */
export function complaintsOf(
  files: Record<string, string>,
  options: Record<string, unknown> = {}
): string {
  const dir = mkdtempSync(join(tmpdir(), "business-hours-examples-"));
  try {
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(dir, name), content);
    }
    const shown = JSON.parse(
      execFileSync(TSC, ["--showConfig", "-p", TSCONFIG], { encoding: "utf8" })
    ) as {
      compilerOptions: Record<string, unknown> & { rootDir: string };
    };
    // The files are not in the tree of the library, and an example may declare
    // a name only to show its shape.
    const { rootDir: _rootDir, ...settings } = shown.compilerOptions;
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          ...settings,
          noUnusedLocals: false,
          noUnusedParameters: false,
          paths: { "business-hours.js": [ENTRY] },
          ...options
        },
        files: Object.keys(files).filter((name) => /\.tsx?$/.test(name))
      })
    );
    try {
      execFileSync(TSC, ["-p", join(dir, "tsconfig.json")], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"]
      });
      return "";
    } catch (error) {
      const failure = error as { stdout?: string; stderr?: string };
      return `${failure.stdout ?? ""}${failure.stderr ?? ""}`;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

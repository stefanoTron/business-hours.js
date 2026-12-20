import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * What `pnpm pack` would put into the package, in alphabetical order.
 * Nothing is written, and no script runs: the package has none for packing.
 */
function packedFiles(): string[] {
  // Under pnpm its own file is named. Since pnpm 12 that is a native binary,
  // which Node cannot run, so only a script is handed to Node. Outside pnpm
  // the name is looked up.
  const named = process.env.npm_execpath;
  const script =
    named !== undefined && /\.(?:c|m)?js$/.test(named) ? named : undefined;
  const command = script === undefined ? (named ?? "pnpm") : process.execPath;
  const args = script === undefined ? [] : [script];
  args.push("pack", "--dry-run", "--json");
  try {
    const out = execFileSync(command, args, { encoding: "utf8" });
    const tarball = JSON.parse(
      out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)
    ) as { files: Array<{ path: string }> };
    return tarball.files.map((file) => file.path).sort();
  } catch (error) {
    throw new Error("pnpm pack failed", { cause: error });
  }
}

describe("the package that is published", () => {
  it("holds the build, the licence, the readme, the changelog and package.json, and nothing else", () => {
    expect(packedFiles()).toEqual([
      "CHANGELOG.md",
      "LICENSE",
      "README.md",
      "dist/index.cjs",
      "dist/index.cjs.map",
      "dist/index.d.cts",
      "dist/index.d.mts",
      "dist/index.mjs",
      "dist/index.mjs.map",
      "package.json"
    ]);
  }, 30_000);

  it("names its author by the public handle", () => {
    const { author } = JSON.parse(readFileSync("package.json", "utf8")) as {
      author: { name: string; url: string };
    };
    expect(author).toEqual({
      name: "Stefano Tron",
      url: "https://github.com/stefanoTron"
    });
  });

  it("offers the same version and licence to JSR, as the TypeScript sources", () => {
    const jsr = JSON.parse(readFileSync("jsr.json", "utf8")) as {
      name: string;
      version: string;
      license: string;
      exports: string;
      publish?: { include?: string[] };
    };
    const { version, license } = JSON.parse(
      readFileSync("package.json", "utf8")
    ) as { version: string; license: string };
    // Two registries, one version and one licence: a release cannot disagree
    // with itself.
    expect(jsr.version).toBe(version);
    expect(jsr.license).toBe(license);
    expect(jsr.name).toBe("@stefanotron/business-hours");
    expect(existsSync(jsr.exports)).toBe(true);
    // The list has its place under "publish"; at the top level it is ignored.
    expect(jsr.publish?.include).toContain("src/**/*.ts");
    // JSR leaves the licence file out once the licence is named in jsr.json,
    // and the package should carry its text.
    expect(jsr.publish?.include).toContain("LICENSE");
    // A key JSR does not know is ignored without a word, so there is none.
    expect(Object.keys(jsr).sort()).toEqual([
      "exports",
      "license",
      "name",
      "publish",
      "version"
    ]);
  });
});

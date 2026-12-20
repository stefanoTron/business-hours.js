import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The changelog is the one page that is read without the repository around
 * it, so its shape is held here: it opens with the version of the package,
 * its releases are dated and in order, and each links to its changes.
 */

const changelog = readFileSync(
  new URL("../CHANGELOG.md", import.meta.url),
  "utf8"
);
const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8")
) as { version: string };

/** Each release, as its heading names it: `## [1.2.3] - 2017-10-05`. */
const releases = [...changelog.matchAll(/^## \[([^\]]+)\] - (\S+)$/gm)];

/** Each address line at the end of the page: `[1.2.3]: https://…`. */
const linked = new Set(
  [...changelog.matchAll(/^\[([^\]]+)\]: https:\/\/\S+$/gm)].map(
    (match) => match[1]!
  )
);

function numbersOf(version: string): number[] {
  return version.split(".").map(Number);
}

describe("CHANGELOG.md", () => {
  it("opens with the version of the package", () => {
    expect(releases[0]?.[1]).toBe(version);
  });

  it("dates every release but one that is not released yet", () => {
    const [newest, ...older] = releases.map((match) => match[2]!);
    expect(newest === "unreleased" || /^\d{4}-\d{2}-\d{2}$/.test(newest!)).toBe(
      true
    );
    for (const date of older) {
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("lists its releases from the newest, no two alike", () => {
    const versions = releases.map((match) => numbersOf(match[1]!));
    for (let i = 1; i < versions.length; i++) {
      const later = versions[i - 1]!;
      const earlier = versions[i]!;
      const firstDifference = later.findIndex(
        (part, index) => part !== earlier[index]
      );
      expect(firstDifference).toBeGreaterThanOrEqual(0);
      expect(later[firstDifference]).toBeGreaterThan(earlier[firstDifference]!);
    }
  });

  it("links every release to its changes", () => {
    for (const match of releases) {
      expect(linked.has(match[1]!)).toBe(true);
    }
  });
});

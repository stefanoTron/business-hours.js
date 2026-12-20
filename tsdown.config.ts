import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  dts: true,
  platform: "neutral",
  target: "es2020",
  fixedExtension: true,
  sourcemap: true,
  minify: {
    mangle: {
      // A class keeps its name in the minified build, for stack traces and
      // for whatever prints it.
      keepNames: { function: false, class: true }
    }
  },
  clean: true
});

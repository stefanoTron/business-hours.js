import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Two projects: the library's tests run in Node with nothing else loaded, and
// the example app's run in a browser-like document with React's transform.
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      // Only the library is held to the thresholds; the example is a demo.
      include: ["src/**/*.ts"],
      reporter: ["text", "lcov"],
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100
      }
    },
    projects: [
      {
        test: {
          name: "library",
          include: ["tests/**/*.test.ts"],
          environment: "node"
        }
      },
      {
        plugins: [react()],
        test: {
          name: "example",
          include: ["example/src/**/*.test.tsx"],
          environment: "jsdom"
        }
      }
    ]
  }
});

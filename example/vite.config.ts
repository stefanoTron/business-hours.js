import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Relative paths, so that the build works from any folder it is put in.
export default defineConfig({
  base: "./",
  plugins: [react()]
});

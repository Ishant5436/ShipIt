import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Imported by vitest only (pnpm test). Maps the "@" alias used in src/ to the
// src directory and runs tests/**/*.test.ts in a plain node environment, so
// no Mongo or Next runtime is needed.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});

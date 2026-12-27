import { createRequire } from "node:module";
const safety = createRequire(import.meta.url)("../chtaw-team-backend/scripts/test-safety.cjs");
safety.assertTestContext();
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) }, dedupe: ["react", "react-dom"] },
  // Rendu jsdom en un seul worker : 5 s (défaut) est trop juste selon la charge de la machine.
  test: { include: ["src/**/*.ui.test.tsx"], environment: "jsdom", testTimeout: 20000 },
});

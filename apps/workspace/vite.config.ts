import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  build: {
    // Source maps stay out of the public bundle.
    sourcemap: false,
  },
  test: {
    // Node's own runner covers the pure logic in test/. Vitest covers the React components in ui-test/.
    include: ["ui-test/**/*.spec.tsx"],
    environment: "jsdom",
  },
});

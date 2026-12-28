import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // Source maps stay out of the public bundle.
    sourcemap: false,
    // Never inline fonts or images as data: URIs. The Content-Security-Policy allows 'self' only.
    assetsInlineLimit: 0,
  },
  test: {
    // Node's own runner covers the pure logic in test/. Vitest covers the React components in ui-test/.
    include: ["ui-test/**/*.spec.tsx"],
    environment: "jsdom",
  },
});

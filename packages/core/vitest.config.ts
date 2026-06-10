import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Renderer tests launch real Chromium; allow for cold starts.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'static/architect-hub/src/**/*.test.ts'],
    environment: 'node',
  },
});

import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    // Unit tests run in Node; component tests (F26) declare
    // `@vitest-environment jsdom` at the top of the file.
    include: ['tests/unit/**/*.test.ts', 'tests/components/**/*.test.tsx'],
    setupFiles: ['tests/components/setup.ts'],
    // Lets src/lib/supabaseClient.ts load; component tests mock every API call.
    env: {
      VITE_SUPABASE_URL: 'http://localhost:54321',
      VITE_SUPABASE_ANON_KEY: 'test-anon-key',
    },
    // Silence pino output during test runs
    silent: false,
  },
});

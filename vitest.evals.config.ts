import 'dotenv/config';
import { defineConfig } from 'vitest/config';

// Lookups against the real Mapbox: npm run eval:places
export default defineConfig({
  test: { environment: 'node', include: ['tests/evals/*.eval.ts'], testTimeout: 30_000, fileParallelism: false },
});

import { defineConfig } from '@playwright/test';

// F21: axe checks against a local production build with Supabase stubbed.
// See tests/a11y/a11y.spec.ts.
export default defineConfig({
  testDir: './tests/a11y',
  timeout: 30_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: 'http://localhost:4174', viewport: { width: 390, height: 844 }, serviceWorkers: 'block',
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {} },
  webServer: {
    command: 'npx vite build --mode a11y && npx vite preview --port 4174 --strictPort',
    url: 'http://localhost:4174',
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: {
      VITE_SUPABASE_URL: 'https://a11y-stub.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'a11y-stub-anon-key',
      VITE_MAPBOX_TOKEN: 'pk.a11y-stub',
    },
  },
});

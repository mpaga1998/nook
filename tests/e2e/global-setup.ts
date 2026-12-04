import { request, type FullConfig } from '@playwright/test';

/**
 * Vercel Deployment Protection bypass (F14).
 *
 * Preview URLs sit behind Vercel Authentication. When
 * VERCEL_AUTOMATION_BYPASS_SECRET is set, make one request with the bypass
 * headers so Vercel answers with a bypass cookie, and save it as the storage
 * state every test starts from.
 *
 * We use a cookie instead of `extraHTTPHeaders` because extra headers would
 * also go to Supabase and Mapbox, turning their requests into CORS
 * preflights those services may refuse.
 */
const BYPASS_STATE = 'playwright/.cache/vercel-bypass.json';

export default async function globalSetup(config: FullConfig) {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const baseURL = config.projects[0]?.use.baseURL;
  if (!secret || !baseURL || !process.env.PLAYWRIGHT_BASE_URL) return;

  const ctx = await request.newContext({ baseURL });
  const res = await ctx.get('/', {
    headers: {
      'x-vercel-protection-bypass': secret,
      'x-vercel-set-bypass-cookie': 'true',
    },
  });
  if (!res.ok()) {
    throw new Error(`Vercel bypass request to ${baseURL} failed: HTTP ${res.status()}`);
  }
  await ctx.storageState({ path: BYPASS_STATE });
  await ctx.dispose();
}

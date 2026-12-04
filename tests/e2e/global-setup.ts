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
 *
 * Against a protected URL with no (or a wrong) secret, fail here with a clear
 * message instead of letting every test time out on Vercel's login page.
 */
const BYPASS_STATE = 'playwright/.cache/vercel-bypass.json';

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL || !process.env.PLAYWRIGHT_BASE_URL) return;

  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const ctx = await request.newContext({ baseURL });
  const res = await ctx.get('/', {
    maxRedirects: 0,
    headers: secret
      ? { 'x-vercel-protection-bypass': secret, 'x-vercel-set-bypass-cookie': 'true' }
      : {},
  });

  const location = res.headers()['location'] ?? '';
  const blocked =
    res.status() === 401 ||
    res.status() === 403 ||
    (res.status() >= 300 && res.status() < 400 && /vercel\.com\/(sso|login)/.test(location));
  if (blocked) {
    throw new Error(
      secret
        ? `Vercel rejected VERCEL_AUTOMATION_BYPASS_SECRET for ${baseURL} (HTTP ${res.status()}). Check the secret matches Vercel → Deployment Protection → Protection Bypass for Automation.`
        : `${baseURL} is behind Vercel Deployment Protection (HTTP ${res.status()}). Set the VERCEL_AUTOMATION_BYPASS_SECRET repository secret.`,
    );
  }

  if (secret) await ctx.storageState({ path: BYPASS_STATE });
  await ctx.dispose();
}

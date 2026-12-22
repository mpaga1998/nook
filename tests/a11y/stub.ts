/**
 * Supabase stub for the browser tests in this folder (axe + routing): a
 * signed-in session in localStorage and every Supabase request answered
 * locally with empty data. No account, no network, no real data.
 */
import type { Page, Route } from '@playwright/test';

const SUPABASE = 'https://a11y-stub.supabase.co';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const now = Math.floor(Date.now() / 1000);

const user = {
  id: USER_ID,
  aud: 'authenticated',
  role: 'authenticated',
  email: 'a11y@example.com',
  user_metadata: { first_name: 'Alex' },
  app_metadata: { provider: 'email' },
  created_at: '2026-01-01T00:00:00Z',
};

const profile = {
  id: USER_ID,
  username: 'alex',
  handle: 'alex',
  first_name: 'Alex',
  last_name: 'Tester',
  bio: null,
  role: 'traveler',
  hostel_name: null,
  avatar_url: null,
  followers_count: 0,
  following_count: 0,
  created_at: '2026-01-01T00:00:00Z',
};

/**
 * `tables` answers GET /rest/v1/<table> with fixed rows (everything else is
 * empty), e.g. { trip_lists: [...] } for the My Map check.
 */
export async function stubSupabase(page: Page, signedIn: boolean, tables: Record<string, unknown[]> = {}) {
  // Answer the measurement banner up front; the consent test clears it again.
  await page.addInitScript(() => localStorage.setItem('nook_consent_v1', 'essential'));
  // Skip the first-run tour on the map; the tour test clears this again.
  await page.addInitScript(() => localStorage.setItem('nook_tour_done', '1'));
  if (signedIn) {
    await page.addInitScript(
      ([key, session]) => localStorage.setItem(key, session),
      [
        'sb-a11y-stub-auth-token',
        JSON.stringify({
          access_token: 'stub',
          refresh_token: 'stub',
          token_type: 'bearer',
          expires_in: 3600 * 24,
          expires_at: now + 3600 * 24,
          user,
        }),
      ] as const,
    );
    // Skip the first-run welcome banner except where we test it explicitly.
  }
  await page.route(`${SUPABASE}/**`, (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const json = (body: unknown, headers: Record<string, string> = {}) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'content-range': '*/0', ...headers },
        body: JSON.stringify(body),
      });
    if (url.pathname.startsWith('/auth/v1/user')) return json(user);
    if (url.pathname.startsWith('/auth/')) return json({});
    if (url.pathname === '/rest/v1/rpc/is_admin') return json(false);
    if (url.pathname === '/rest/v1/rpc/get_my_profile') return json(single ? profile : [profile]);
    if (url.pathname === '/rest/v1/profiles') return json(single ? profile : [profile]);
    const table = url.pathname.replace('/rest/v1/', '');
    if (req.method() === 'GET' && tables[table]) return json(single ? tables[table][0] ?? null : tables[table]);
    if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '*/0' } });
    return json(single ? null : []);
  });
  // No map tiles or geocoding in this check.
  await page.route('https://api.mapbox.com/**', (r) => r.abort());
  await page.route('https://events.mapbox.com/**', (r) => r.abort());
}

/** Mapbox finds every city and venue a trip names, all at one spot in Lisbon. */
export async function stubPlaceLookups(page: Page): Promise<void> {
  const point = [-9.14, 38.72];
  await page.route('https://api.mapbox.com/geocoding/**', (r) =>
    r.fulfill({ json: { features: [{ center: point, text: 'Lisbon' }] } }));
  await page.route('https://api.mapbox.com/search/searchbox/**', (r) =>
    r.fulfill({
      json: {
        features: [{
          geometry: { coordinates: point },
          properties: { name: new URL(r.request().url()).searchParams.get('q') },
        }],
      },
    }));
}

/**
 * F21: axe accessibility check on the main screens.
 *
 * Runs against a local production build with Supabase stubbed in the browser
 * (see stubSupabase below), so it needs no account, touches no real data and
 * also exercises every list's empty state. Mapbox tiles are blocked too, so
 * the map screen is checked for its overlay UI (buttons, filters, empty
 * card), not for the canvas.
 *
 *   npm run test:a11y
 *
 * Fails on any "serious" or "critical" axe violation.
 */
import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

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

async function stubSupabase(page: Page, signedIn: boolean) {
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
    if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '*/0' } });
    return json(single ? null : []);
  });
  // No map tiles or geocoding in this check.
  await page.route('https://api.mapbox.com/**', (r) => r.abort());
  await page.route('https://events.mapbox.com/**', (r) => r.abort());
}

async function expectNoSeriousViolations(page: Page, name: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    // Mapbox's own canvas and controls are not ours to fix.
    .exclude('.mapboxgl-canvas-container')
    .exclude('.mapboxgl-control-container')
    .analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const report = serious
    .map((v) => `${v.impact} ${v.id}: ${v.help}\n${v.nodes.map((n) => `    ${n.target.join(' ')}  ${n.failureSummary?.split('\n')[1] ?? ''}`).join('\n')}`)
    .join('\n');
  expect(serious, `${name}:\n${report}`).toEqual([]);
}

test.describe('axe: signed out', () => {
  test('sign-in page', async ({ page }) => {
    await stubSupabase(page, false);
    await page.goto('/');
    await page.getByRole('button', { name: /sign in|log in|continue/i }).first().waitFor();
    await expectNoSeriousViolations(page, 'sign-in');
  });

  test('privacy page', async ({ page }) => {
    await stubSupabase(page, false);
    await page.goto('/privacy');
    await page.getByRole('heading').first().waitFor();
    await expectNoSeriousViolations(page, 'privacy');
  });
});

test.describe('axe: signed in', () => {
  test('home', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/');
    await page.getByRole('button', { name: /Where next/i }).waitFor();
    await expectNoSeriousViolations(page, 'home');
  });

  test('profile menu', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/');
    await page.getByRole('button', { name: 'Open profile' }).click();
    await page.getByRole('button', { name: /Profile Info/ }).waitFor();
    await expectNoSeriousViolations(page, 'profile menu');
  });

  test('profile info and my places', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/');
    await page.getByRole('button', { name: 'Open profile' }).click();
    await page.getByRole('button', { name: /Profile Info/ }).click();
    await page.getByRole('button', { name: /Delete account/i }).waitFor();
    await expectNoSeriousViolations(page, 'profile info');
  });

  test('trip planner', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/');
    await page.getByRole('button', { name: 'Find your nook' }).last().click();
    await page.getByRole('dialog').or(page.getByText(/where|destination/i).first()).first().waitFor();
    await page.waitForTimeout(500);
    await expectNoSeriousViolations(page, 'trip planner');
  });

  test('dialogs trap focus and close on Escape', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/');
    const opener = page.getByRole('button', { name: 'Sign out' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Sign out?' });
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test('feed (no follows)', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/feed');
    await page.getByText(/feed is waiting|Nothing new yet/).waitFor();
    await expectNoSeriousViolations(page, 'feed');
  });

  test('notifications (empty)', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/notifications');
    await page.getByText('No notifications yet').waitFor();
    await expectNoSeriousViolations(page, 'notifications');
  });

  test('public profile (own, empty)', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/u/alex');
    await page.getByText(/haven't shared any pins|No pins yet/).waitFor();
    await expectNoSeriousViolations(page, 'public profile');
  });

  test('map overlay', async ({ page }) => {
    await stubSupabase(page, true);
    // Home reaches the map through search (Mapbox geocoding, stubbed out
    // here), so enter it from the feed's "Explore the map" button instead.
    await page.goto('/feed');
    await page.getByRole('button', { name: 'Explore the map' }).click();
    await page.getByText(/quiet here/).waitFor();
    await expectNoSeriousViolations(page, 'map');
  });
});

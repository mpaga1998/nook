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
import { test, expect, type Page } from '@playwright/test';
import { stubSupabase, stubPlaceLookups } from './stub';
import { planMarkdown } from '../../api/lib/tripPlanText';
import { PLAN, PIN_ID } from './tripPlan';
import AxeBuilder from '@axe-core/playwright';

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

  test('map (guest)', async ({ page }) => {
    await stubSupabase(page, false);
    await page.goto('/map');
    await page.getByText(/quiet here/).waitFor();
    await expectNoSeriousViolations(page, 'guest map');
  });

  test('privacy page', async ({ page }) => {
    await stubSupabase(page, false);
    await page.goto('/privacy');
    await page.getByRole('heading').first().waitFor();
    await expectNoSeriousViolations(page, 'privacy');
  });

  test('measurement consent banner', async ({ page }) => {
    await stubSupabase(page, false);
    await page.addInitScript(() => localStorage.removeItem('nook_consent_v1'));
    await page.goto('/');
    const banner = page.getByRole('region', { name: 'Privacy choice' });
    await banner.waitFor();
    await expectNoSeriousViolations(page, 'consent banner');
    await banner.getByRole('button', { name: 'No thanks' }).click();
    await expect(banner).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('nook_consent_v1'))).toBe('essential');
  });
});

test.describe('axe: signed in', () => {
  test('map is home, with the first-run tour', async ({ page }) => {
    await stubSupabase(page, true);
    await page.addInitScript(() => localStorage.removeItem('nook_tour_done'));
    await page.goto('/');
    await expect(page).toHaveURL(/\/map$/);
    await page.getByRole('region', { name: 'Getting started' }).waitFor();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expectNoSeriousViolations(page, 'map home + tour');
  });

  test('profile tab and settings', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/map');
    await page.getByRole('link', { name: 'Profile' }).click();
    await expect(page).toHaveURL(/\/me$/);
    await page.getByRole('tab', { name: /Pins/ }).waitFor();
    await expectNoSeriousViolations(page, 'profile tab');
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/me\/settings$/);
    await page.getByRole('button', { name: /Profile info/ }).waitFor();
    await expectNoSeriousViolations(page, 'settings');
  });

  test('profile info and my places', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/me/settings');
    await page.getByRole('button', { name: /Profile info/ }).click();
    await page.getByRole('button', { name: /Delete account/i }).waitFor();
    await expectNoSeriousViolations(page, 'profile info');
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: /My places/ }).click();
    await page.getByRole('button', { name: 'Back' }).waitFor();
    await expectNoSeriousViolations(page, 'my places');
  });

  test('plan tab and trip planner', async ({ page }) => {
    await stubSupabase(page, true);
    const allowance = { member: false, premiumLeft: 0, standardLeft: 5, next: 'standard', resetsOn: '2027-01-01' };
    await page.route('**/api/itinerary', (r) => r.fulfill({ json: allowance }));
    await page.goto('/plan');
    await page.getByText('Standard planner', { exact: true }).waitFor();
    await expectNoSeriousViolations(page, 'plan tab');
    await page.getByRole('button', { name: 'Start a new plan' }).click();
    await page.getByRole('dialog').first().waitFor();
    await page.waitForTimeout(500);
    await expectNoSeriousViolations(page, 'trip planner');
  });

  test('dialogs trap focus and close on Escape', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/me/settings');
    const opener = page.getByRole('button', { name: /Sign out/ });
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

  test('hostel application page', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/hostels/apply');
    await page.getByRole('button', { name: 'Apply' }).waitFor();
    await expectNoSeriousViolations(page, 'hostel apply');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText("Add the hostel's website, like hostelname.com.")).toBeVisible();
  });

  test('feed (no follows)', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/feed');
    await page.getByText(/feed is waiting|Nothing new yet/).waitFor();
    await expectNoSeriousViolations(page, 'feed: for you');
    await page.getByRole('tab', { name: 'Following' }).click();
    await page.getByText(/feed is waiting|Nothing new yet/).waitFor();
    await expectNoSeriousViolations(page, 'feed: following');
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

  test('import dialog from the share sheet', async ({ page }) => {
    await stubSupabase(page, true);
    // What Android's share sheet lands on when nothing usable was shared:
    // /share → /map?import= → the import dialog, empty.
    await page.goto('/share');
    const dialog = page.getByRole('dialog', { name: 'Import places from a link or screenshot' });
    await dialog.waitFor();
    await expect(page).toHaveURL(/\/map$/);
    await expect(dialog.getByRole('button', { name: /Screenshot/ })).toBeVisible();
    await expectNoSeriousViolations(page, 'import dialog');
  });

  test('My Map trip lists', async ({ page }) => {
    const user = '00000000-0000-4000-8000-000000000001';
    await stubSupabase(page, true, {
      trip_lists: [{ id: 'aaaaaaaa-0000-4000-8000-000000000001', user_id: user, name: 'Lisbon, March', created_at: '2026-12-05T10:00:00Z' }],
      saved_places: [{
        id: 'bbbbbbbb-0000-4000-8000-000000000001', user_id: user, pin_id: null, title: 'Miradouro da Graça',
        note: null, category: 'viewpoint', lat: 38.716, lng: -9.131, city: 'Lisbon', country: 'Portugal',
        source: 'manual', source_url: null, source_author: null, visited: false,
        created_at: '2026-12-05T10:00:00Z', list_id: 'aaaaaaaa-0000-4000-8000-000000000001',
      }],
    });
    await page.goto('/map');
    await page.getByRole('button', { name: 'Filters' }).click();
    await page.getByRole('button', { name: /My Map/ }).first().click();
    await page.keyboard.press('Escape');
    const lists = page.getByRole('group', { name: 'Trip lists' });
    await lists.getByRole('button', { name: /Lisbon, March · 1/ }).click();
    await expect(page.getByRole('button', { name: 'Plan a trip from Lisbon, March' })).toBeEnabled();
    await expectNoSeriousViolations(page, 'My Map trip lists');
  });

  test('map overlay', async ({ page }) => {
    await stubSupabase(page, true);
    await page.goto('/map');
    await page.getByText(/quiet here/).waitFor();
    await expectNoSeriousViolations(page, 'map');
  });
});

test('axe: trip plan and map', async ({ page }) => {
  await stubSupabase(page, true);
  await page.route('https://a11y-stub.supabase.co/rest/v1/itineraries**', (r) =>
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        id: '00000000-0000-4000-8000-0000000000bb', title: 'Lisbon weekend',
        markdown_content: '## Day 1\n- [Fábrica](mapbox:F%C3%A1brica|Lisbon)\n## Day 2\n- [Graça](mapbox:Gra%C3%A7a|Lisbon)',
        arrival_location: 'Lisbon', start_date: '2026-12-07', end_date: '2026-12-08',
      }),
    }));
  await stubPlaceLookups(page);
  await page.goto('/trip/00000000-0000-4000-8000-0000000000bb');
  await page.getByRole('button', { name: /Day 1/ }).waitFor();
  await expectNoSeriousViolations(page, 'trip plan');
  await page.getByRole('tab', { name: /Map/ }).click();
  await page.getByRole('region', { name: 'Places' }).waitFor();
  await page.getByRole('button', { name: /Fábrica/ }).click();
  await expectNoSeriousViolations(page, 'trip map');
});

test('axe: trip as cards', async ({ page }) => {
  const id = '00000000-0000-4000-8000-0000000000bc';
  await stubSupabase(page, true, {
    itineraries: [{
      id, user_id: '00000000-0000-4000-8000-000000000001', title: 'Berlin to Kraków', trip_plan: PLAN, markdown_content: planMarkdown(PLAN),
      arrival_location: 'Berlin', departure_location: 'Kraków', start_date: '2027-04-16', end_date: '2027-04-18',
    }],
    pins: [{ id: PIN_ID, lat: 52.502, lng: 13.431 }],
  });
  await stubPlaceLookups(page);
  await page.goto(`/trip/${id}`);
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add trip to your calendar' }).click();
  expect((await file).suggestedFilename()).toBe('Berlin-to-Krakow.ics');
  await expect(page.getByRole('heading', { name: 'Arrival and Kreuzberg' })).toBeVisible();
  await expectNoSeriousViolations(page, 'day 1');

  await page.getByRole('button', { name: 'Day 2' }).click();
  await expect(page.getByText('Berlin Hauptbahnhof to Kraków Główny')).toBeVisible();
  await expect(page.getByText('Markthalle Neun')).toHaveCount(0);
  await expectNoSeriousViolations(page, 'travel day');

  // The map opens on the same day, and brings the plan along when it changes.
  await page.getByRole('tab', { name: /Map/ }).click();
  const places = page.getByRole('region', { name: 'Places' });
  await expect(places.getByRole('button', { name: /Berlin Wall Memorial/ })).toBeVisible();
  await expect(places.getByRole('button', { name: /SO36/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Day 1' }).click();
  await page.getByRole('tab', { name: /Plan/ }).click();
  await expect(page.getByRole('heading', { name: 'Arrival and Kreuzberg' })).toBeVisible();

  await page.getByRole('button', { name: 'Tips' }).click();
  await expect(page.getByText("Don't miss Berlin Wall Memorial")).toBeVisible();
  await expectNoSeriousViolations(page, 'tips');
});

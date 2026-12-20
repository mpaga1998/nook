/**
 * F24: routing smoke tests (React Router). Deep links, the in-page Back
 * buttons and the browser back/forward buttons, signed in and signed out.
 *
 * Runs with the axe suite (`npm run test:a11y`, CI job "Accessibility (axe)")
 * because it needs the same stubbed Supabase: a production build, no
 * account and no real data.
 */
import { test, expect } from '@playwright/test';
import { stubSupabase } from './stub';

/** Signed in, home is the map. */
const home = (page: import('@playwright/test').Page) => page.getByText(/quiet here/);
const tab = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: new RegExp(`^${name}`) });

test.describe('routing: signed in', () => {
  test.beforeEach(async ({ page }) => {
    await stubSupabase(page, true);
  });

  test('deep links open their page', async ({ page }) => {
    await page.goto('/feed');
    await expect(page.getByRole('heading', { name: 'Feed', exact: true }).first()).toBeVisible();
    await page.goto('/notifications');
    await expect(page.getByText('No notifications yet')).toBeVisible();
    await page.goto('/map');
    await expect(page.getByText(/quiet here/)).toBeVisible();
    await page.goto('/u/alex');
    await expect(page.getByText(/haven't shared any pins|No pins yet/)).toBeVisible();
  });

  test('home is the map, and the tab bar moves between tabs', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/map$/);
    await home(page).waitFor();
    await tab(page, 'Feed').click();
    await expect(page).toHaveURL(/\/feed$/);
    await expect(page.getByRole('heading', { name: 'Feed', exact: true }).first()).toBeVisible();
    await tab(page, 'Plan').click();
    await expect(page).toHaveURL(/\/plan$/);
    await expect(page.getByRole('heading', { name: 'Plan a trip' })).toBeVisible();
    await tab(page, 'Profile').click();
    await expect(page).toHaveURL(/\/me$/);
    await expect(tab(page, 'Profile')).toHaveAttribute('aria-current', 'page');
    await tab(page, 'Explore').click();
    await expect(page).toHaveURL(/\/map$/);
    await expect(home(page)).toBeVisible();
  });

  test('browser back and forward move between tabs', async ({ page }) => {
    await page.goto('/map');
    await home(page).waitFor();
    await tab(page, 'Feed').click();
    await expect(page).toHaveURL(/\/feed$/);
    await page.getByRole('button', { name: 'Explore the map' }).click();
    await expect(page).toHaveURL(/\/map$/);
    await expect(home(page)).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/feed$/);
    await expect(page.getByRole('heading', { name: 'Feed', exact: true }).first()).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/map$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/feed$/);
  });

  test('in-page Back returns to the previous page', async ({ page }) => {
    await page.goto('/me');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: /Notifications/ }).click();
    await expect(page).toHaveURL(/\/notifications$/);
    await page.getByText('No notifications yet').waitFor();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/me\/settings$/);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/me$/);
  });

  test('in-page Back on a deep link goes home (the map)', async ({ page }) => {
    await page.goto('/notifications');
    await page.getByText('No notifications yet').waitFor();
    await page.getByRole('button', { name: /back/i }).first().click();
    await expect(page).toHaveURL(/\/map$/);
    await expect(home(page)).toBeVisible();
  });

  test('a saved trip opens on its map with places grouped by day', async ({ page }) => {
    const md = [
      '## Day 1 — Monday',
      '- Coffee at [Fábrica](mapbox:F%C3%A1brica%20Coffee|Lisbon)',
      '## Day 2 — Tuesday',
      '- Walk up to [Miradouro da Graça](mapbox:Miradouro%20da%20Gra%C3%A7a|Lisbon)',
    ].join('\n');
    await page.route('https://a11y-stub.supabase.co/rest/v1/itineraries**', (r) =>
      r.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          id: '00000000-0000-4000-8000-0000000000bb', title: 'Lisbon weekend', markdown_content: md,
          arrival_location: 'Lisbon', start_date: '2026-12-07', end_date: '2026-12-08',
        }),
      }));
    await page.route('https://api.mapbox.com/geocoding/**', (r) =>
      r.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ features: [{ center: [-9.14, 38.72], place_name: 'Lisbon', relevance: 1 }] }),
      }));
    await page.goto('/trip/00000000-0000-4000-8000-0000000000bb');
    await expect(page.getByRole('heading', { name: 'Lisbon weekend' })).toBeVisible();
    // The plan opens first: day 1 unfolded, day 2 folded.
    await expect(page.getByRole('button', { name: /Day 1 — Monday/ })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('button', { name: /Day 2 — Tuesday/ })).toHaveAttribute('aria-expanded', 'false');
    // Someone else's trip: they can save a copy, not flip it public.
    await expect(page.getByRole('button', { name: /Save a copy/ })).toBeVisible();
    await page.getByRole('tab', { name: /Map/ }).click();
    const places = page.getByRole('region', { name: 'Places' });
    await expect(places.getByRole('button', { name: /Fábrica/ })).toBeVisible();
    await expect(places.getByRole('button', { name: /Miradouro da Graça/ })).toBeVisible();
    await page.getByRole('button', { name: 'Day 2', exact: true }).click();
    await expect(places.getByRole('button', { name: /Fábrica/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add all to My Map' })).toBeEnabled();
  });

  test('unknown paths and /admin for non-admins show the 404', async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page.getByText('This page could not be found.')).toBeVisible();
    await page.goto('/admin');
    await expect(page.getByText('This page could not be found.')).toBeVisible();
    await page.getByRole('button', { name: 'Go home' }).click();
    await expect(home(page)).toBeVisible();
  });
});

test.describe('routing: signed out', () => {
  test.beforeEach(async ({ page }) => {
    await stubSupabase(page, false);
  });

  test('a signed-in route shows the sign-in form at its own URL', async ({ page }) => {
    await page.goto('/notifications');
    await expect(page.getByPlaceholder('Email')).toBeVisible();
    await expect(page).toHaveURL(/\/notifications$/);
  });

  test('signed-out visitors can open the map, and Sign in brings them back', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Browse the map first' }).click();
    await expect(page).toHaveURL(/\/map$/);
    await expect(page.getByText(/quiet here/)).toBeVisible();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/signin\?next=%2Fmap$/);
    await expect(page.getByPlaceholder('Email')).toBeVisible();
  });

  test('a trip that is missing or private shows a message, not the sign-in form', async ({ page }) => {
    await page.goto('/trip/00000000-0000-4000-8000-0000000000aa');
    await expect(page.getByText("This trip doesn't exist or isn't public.")).toBeVisible();
  });

  test('public pages open from a deep link and Back goes home', async ({ page }) => {
    await page.goto('/terms');
    await expect(page.getByRole('heading', { name: /^terms of service$/i }).first()).toBeVisible();
    await page.getByRole('button', { name: /back/i }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByPlaceholder('Email')).toBeVisible();
  });
});

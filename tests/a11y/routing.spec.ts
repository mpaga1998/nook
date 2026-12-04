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

const home = (page: import('@playwright/test').Page) =>
  page.getByRole('button', { name: /Where next/i });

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

  test('browser back and forward move between pages', async ({ page }) => {
    await page.goto('/');
    await home(page).waitFor();
    await page.getByRole('button', { name: /feed/i }).first().click();
    await expect(page).toHaveURL(/\/feed$/);
    await page.getByRole('button', { name: 'Explore the map' }).click();
    await expect(page).toHaveURL(/\/map$/);
    await expect(page.getByText(/quiet here/)).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/feed$/);
    await expect(page.getByRole('heading', { name: 'Feed', exact: true }).first()).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(home(page)).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/\/feed$/);
  });

  test('in-page Back returns to the previous page', async ({ page }) => {
    await page.goto('/feed');
    await page.getByRole('button', { name: 'Explore the map' }).click();
    await expect(page).toHaveURL(/\/map$/);
    // The feed stays on screen while the map chunk loads; wait for the map.
    await page.getByText(/quiet here/).waitFor();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/feed$/);
  });

  test('in-page Back on a deep link goes home', async ({ page }) => {
    await page.goto('/notifications');
    await page.getByText('No notifications yet').waitFor();
    await page.getByRole('button', { name: /back/i }).first().click();
    await expect(page).toHaveURL(/\/$/);
    await expect(home(page)).toBeVisible();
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

  test('public pages open from a deep link and Back goes home', async ({ page }) => {
    await page.goto('/terms');
    await expect(page.getByRole('heading', { name: /^terms of service$/i }).first()).toBeVisible();
    await page.getByRole('button', { name: /back/i }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByPlaceholder('Email')).toBeVisible();
  });
});

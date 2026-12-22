/**
 * Import → My Map → public pins, in a real browser with Supabase and the API
 * stubbed (see stub.ts). Checks the requests that would be written, plus axe
 * on each step.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { stubSupabase } from './stub';

type Row = Record<string, unknown>;

const candidates = [
  { name: 'Manteigaria', lat: 38.7107, lng: -9.1437, type: 'food', context: 'the best pastel de nata, eat it at the counter', confidence: 'high', city: 'Lisbon' },
  { name: 'Miradouro da Graça', lat: 38.7163, lng: -9.1316, type: 'sight', context: 'sunset with a beer', confidence: 'high', city: 'Lisbon' },
  { name: 'Lisbon', lat: 38.7223, lng: -9.1393, type: 'other', context: '3 days in Lisbon', confidence: 'low' },
];

async function setUp(page: Page, tables: Record<string, unknown[]> = {}) {
  await stubSupabase(page, true, tables);
  const pins: Row[] = [];
  const linked: Row[] = [];
  await page.route('**/api/social/extract', (r) => r.fulfill({
    json: { success: true, candidates, platform: 'instagram', attribution: { sourceUrl: 'https://www.instagram.com/ana/', author: 'ana' } },
  }));
  await page.route('**/api/moderate', (r) => r.fulfill({ json: { success: true, flagged: false } }));
  await page.route('**/rest/v1/saved_places*', async (r) => {
    const req = r.request();
    if (req.method() === 'POST') {
      const rows = (req.postDataJSON() as Row[]).map((row, i) => ({ ...row, id: `place-${i}`, visited: false, created_at: '2026-12-22T09:00:00Z' }));
      return r.fulfill({ status: 201, json: rows });
    }
    if (req.method() === 'PATCH') {
      linked.push(req.postDataJSON() as Row);
      return r.fulfill({ status: 204 });
    }
    return r.fallback();
  });
  await page.route('**/rest/v1/pins*', async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    const body = r.request().postDataJSON() as Row;
    pins.push(body);
    return r.fulfill({ status: 201, json: { id: `pin-${pins.length}` } });
  });
  return { pins, linked };
}

async function expectAccessible(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('.mapboxgl-canvas-container')
    .exclude('.mapboxgl-control-container')
    .analyze();
  const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), name).toEqual([]);
}

test('imported places go to My Map and the public map in one pass', async ({ page }) => {
  const { pins, linked } = await setUp(page);
  await page.goto('/map?import=https%3A%2F%2Fwww.pinterest.com%2Fpin%2F1');
  const dialog = page.getByRole('dialog', { name: /Import places/ });
  await expect(dialog.getByRole('checkbox', { name: 'Manteigaria' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Lisbon' })).not.toBeChecked();
  await expectAccessible(page, 'import results');

  await dialog.getByRole('button', { name: 'Save and make public' }).click();
  const cafe = dialog.getByRole('group', { name: 'Manteigaria' });
  await cafe.getByRole('combobox', { name: 'Category' }).selectOption('cafe');
  await expectAccessible(page, 'publish step');

  await dialog.getByRole('button', { name: 'Publish 2 pins' }).click();
  await expect(dialog.getByText(/find them on the public map too/)).toBeVisible();
  expect(pins).toHaveLength(2);
  expect(pins[0]).toMatchObject({ title: 'Manteigaria', category: 'cafe', source_platform: 'instagram', source_author: 'ana' });
  expect(linked).toEqual([{ pin_id: 'pin-1' }, { pin_id: 'pin-2' }]);

  await dialog.getByRole('button', { name: 'See on My Map' }).click();
  await expect(dialog).toBeHidden();
});

test('a place saved earlier can be made public from My places', async ({ page }) => {
  const base = { user_id: '00000000-0000-4000-8000-000000000001', lat: 38.71, lng: -9.14, city: 'Lisbon', country: null, source_url: null, source_author: null, visited: false, list_id: null, created_at: '2026-12-20T09:00:00Z' };
  const { pins } = await setUp(page, {
    saved_places: [
      { ...base, id: 'a', title: 'Manteigaria', note: 'the best pastel de nata', category: 'food', source: 'instagram', pin_id: null },
      { ...base, id: 'b', title: 'Miradouro da Graça', note: null, category: 'sight', source: 'manual', pin_id: null },
      { ...base, id: 'c', title: 'Yes! Hostel', note: null, category: 'accommodation', source: 'community_pin', pin_id: 'someone-elses' },
    ],
  });
  await page.goto('/me/settings');
  await page.getByRole('button', { name: /My places/ }).click();
  await page.getByRole('button', { name: 'Make places public' }).click();
  const dialog = page.getByRole('dialog', { name: 'Make public' });
  // Nothing is ticked, and the pin saved from someone else isn't listed.
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Publish pin' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /Manteigaria/ }).check();
  await expectAccessible(page, 'publish from My places');
  await dialog.getByRole('button', { name: 'Publish pin' }).click();
  await expect(dialog).toBeHidden();
  expect(pins).toHaveLength(1);
  await expect(page.getByText('Public pin', { exact: true })).toBeVisible();
});

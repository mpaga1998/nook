/** Swap, move and remove on a saved trip, against a stubbed planner and database. Runs with the axe suite. */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { stubSupabase, stubPlaceLookups } from './stub';
import { PLAN } from './tripPlan';
import { planMarkdown } from '../../api/lib/tripPlanText';
import { TRIP_EVENTS_TYPE, type TripPlan } from '../../api/lib/tripPlan';

const ID = '00000000-0000-4000-8000-0000000000bc';

async function openTrip(page: Page, owner = '00000000-0000-4000-8000-000000000001', works = true, plan = PLAN) {
  const saved: { trip_plan: TripPlan; markdown_content: string }[] = [];
  await stubSupabase(page, true, {
    itineraries: [{
      id: ID, user_id: owner, title: 'Berlin to Kraków', trip_plan: plan, markdown_content: planMarkdown(plan), is_public: true,
      arrival_location: 'Berlin, Germany', departure_location: 'Kraków, Poland', start_date: '2027-04-16', end_date: '2027-04-18',
    }],
  });
  await stubPlaceLookups(page);
  await page.route('**/rest/v1/itineraries*', async (r) => {
    if (r.request().method() !== 'PATCH') return r.fallback();
    if (works) saved.push(r.request().postDataJSON());
    return works ? r.fulfill({ json: [{ id: ID }] }) : r.fulfill({ status: 500, json: { message: 'down' } });
  });
  await page.goto(`/trip/${ID}`);
  await expect(page.getByRole('button', { name: 'Day 1' })).toBeVisible();
  return saved;
}

async function expectAccessible(page: Page) {
  // A message that is still fading in has too little contrast.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished.catch(() => undefined))));
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}

const actions = (page: Page) => page.getByRole('button', { name: /^(Swap|Move|Remove) / });

test('swap a meal, and undo it', async ({ page }) => {
  const saved = await openTrip(page);
  let asked: { town?: string; used?: string[]; wish?: string } = {};
  await page.route('**/api/itinerary/swap', async (r) => {
    asked = r.request().postDataJSON();
    await r.fulfill({ json: asked.wish
      ? { pins: [], ideas: [{ name: 'Vöner', why: 'vegan döner', price: 7 }] }
      : { pins: [{ name: 'Burgermeister', why: '', pinId: '00000000-0000-4000-8000-00000000a002' }], ideas: [{ name: 'Henne', why: 'fried chicken', price: 14 }] } });
  });
  const swaps: string[] = [];
  await page.route('**/rest/v1/trip_swaps*', async (r) => {
    swaps.push(r.request().method() === 'POST' ? `${r.request().postDataJSON().from_place} > ${r.request().postDataJSON().to_place}` : r.request().method());
    await r.fulfill({ json: { id: 's1' } });
  });
  await expect(actions(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit day' }).click();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Swap Markthalle Neun' }).click();
  const sheet = page.getByRole('dialog', { name: 'Instead of Markthalle Neun' });
  await expect(sheet.getByRole('listitem')).toHaveText([/Burgermeister.*nook pin/, /Curry 36.*second choice/, /Henne.*about €14/]);
  expect(asked).toMatchObject({ town: 'Berlin', meal: 'lunch', near: ['Berlin Brandenburg Airport', 'Free time by the canal'] });
  expect(asked.used).toContain('SO36');
  await expectAccessible(page);

  await sheet.getByLabel('Or tell nook what you want').fill('vegan');
  await sheet.getByRole('button', { name: 'Find' }).click();
  await sheet.getByRole('button', { name: /Vöner/ }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Lunch: Vöner' })).toBeVisible();
  await expect(page.getByText('Changed', { exact: true })).toBeVisible();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0].markdown_content).toContain('Vöner');
  expect(JSON.stringify(saved[0].trip_plan)).toContain('Vöner');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { name: 'Lunch: Markthalle Neun' })).toBeVisible();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1].markdown_content).toBe(planMarkdown(PLAN));
  await expect.poll(() => swaps).toEqual(['Markthalle Neun > Vöner', 'DELETE']);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(actions(page)).toHaveCount(0);
});

test('a move that runs into the train is noticed, and the day can be fixed', async ({ page }) => {
  await openTrip(page);
  let sent: { regenerateDay?: { fix?: unknown; keep?: string[] } } = {};
  await page.route('**/api/itinerary', async (r) => {
    sent = r.request().postDataJSON();
    const day = PLAN.days[1];
    const items = day.items.map((i) => (i.type === 'stop' ? { ...i, time: '11:00' } : i));
    await r.fulfill({ contentType: TRIP_EVENTS_TYPE, body: `${JSON.stringify({ type: 'day', day: { ...day, items } })}\n${JSON.stringify({ type: 'end' })}\n` });
  });
  await page.getByRole('button', { name: 'Day 2' }).click();
  await page.getByRole('button', { name: 'Edit day' }).click();
  // A train leaves when it leaves.
  await expect(page.getByRole('button', { name: 'Move Berlin Hauptbahnhof to Kraków Główny', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Move Berlin Wall Memorial', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Move Berlin Wall Memorial' });
  await sheet.getByLabel('New time').fill('12:15');
  await sheet.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText('Moved from 10:00')).toBeVisible();
  const notice = page.getByRole('alert');
  await expect(notice).toContainText('Berlin Wall Memorial ends at 13:15, but the train to Kraków leaves at 12:50.');
  await expect(notice).toBeInViewport();
  await expectAccessible(page);

  await notice.getByRole('button', { name: 'Fix the day' }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByText('Day 2 fixed')).toBeVisible();
  await expect(page.locator('time', { hasText: '11:00' })).toBeVisible();
  expect(sent.regenerateDay?.keep).toEqual(['Berlin Wall Memorial']);

  // Back past the repair, to the move and its notice, and then to the start.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Keep it' }).click();
  await expect(notice).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('time', { hasText: '10:00' })).toBeVisible();
});

test('a change that cannot be saved is taken back', async ({ page }) => {
  await openTrip(page, undefined, false);
  await page.getByRole('button', { name: 'Edit day' }).click();
  await page.getByRole('button', { name: 'Remove SO36' }).click();
  await expect(page.getByText(/Could not save|down/).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'SO36' })).toBeVisible();
});

test("someone else's trip can't be changed", async ({ page }) => {
  await openTrip(page, '00000000-0000-4000-8000-000000000002');
  await expect(page.getByRole('button', { name: 'Save a copy to my trips' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit day' })).toHaveCount(0);
});

test('rate a day that is over', async ({ page }) => {
  let sent: unknown;
  // Yesterday was day 1, so today is day 2.
  const date = (n: number) => {
    const d = new Date(Date.now() + (n - 1) * 86_400_000);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
  };
  await openTrip(page, undefined, true, { ...PLAN, days: PLAN.days.map((d, i) => ({ ...d, date: date(i) })) });
  await page.route('**/rest/v1/trip_day_ratings*', async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    sent = r.request().postDataJSON();
    await r.fulfill({ status: 201, body: '' });
  });
  await expect(page.getByRole('heading', { name: 'Berlin to Kraków', level: 2 })).toBeVisible();
  await expect(page.getByText('How was this day?')).toHaveCount(0);
  await page.getByRole('button', { name: 'Day 1' }).click();
  await expect(page.getByText('How was this day?')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Loved it' }).click();
  await expect(page.getByRole('button', { name: 'Loved it' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => sent).toMatchObject({ itinerary_id: ID, day: 1, rating: 'loved' });
});

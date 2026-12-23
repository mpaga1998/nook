/** Plan, rewrite a day and save, against a stubbed planner. Runs with the axe suite. */
import { test, expect } from '@playwright/test';
import { stubSupabase, stubPlaceLookups } from './stub';
import { planEvents, TRIP_EVENTS_TYPE, type TripDay, type TripEvent, type TripPlan } from '../../api/lib/tripPlan';

const day = (n: number, name: string): TripDay => ({
  day: n, date: `2027-05-0${n}`, title: `Around ${name}`,
  items: [{ type: 'stop', time: '10:00', name, town: 'Lisbon', kind: 'sight', why: 'quiet', price: 0 }],
});
const plan: TripPlan = { version: 1, planner: 'premium', title: 'Lisbon slowly', summary: 'Two days.', currency: 'EUR', days: [day(1, 'Graça'), day(2, 'Belém')], tips: ['Go early'] };

test('plan a trip, rewrite a day, save it', async ({ page }) => {
  await stubSupabase(page, true);
  await stubPlaceLookups(page);
  let saved: { title?: string; plan?: TripPlan } = {};
  await page.route('**/api/itinerary', async (r) => {
    if (r.request().method() === 'GET') {
      await r.fulfill({ json: { member: false, premiumLeft: 2, standardLeft: 5, next: 'premium', resetsOn: '2027-01-01' } });
      return;
    }
    const rewrite = Boolean(r.request().postDataJSON().regenerateDay);
    const events: TripEvent[] = rewrite ? [{ type: 'day', day: day(2, 'Marvila') }, { type: 'end' }] : planEvents(plan);
    await r.fulfill({ contentType: TRIP_EVENTS_TYPE, body: events.map((e) => `${JSON.stringify(e)}\n`).join('') });
  });
  await page.route('**/api/itinerary/save', async (r) => {
    saved = r.request().postDataJSON();
    await r.fulfill({ json: { success: true, itineraryId: 't1', message: '' } });
  });

  await page.goto('/plan');
  await expect(page.getByText('2 trips left on our best planner')).toBeVisible();
  await page.getByRole('button', { name: 'Start a new plan' }).click();
  await page.getByLabel('Where are you going?').fill('Lisbon, Portugal');
  await page.getByLabel('First day').fill('2027-05-01');
  await page.getByLabel('Last day').fill('2027-05-02');
  await page.getByRole('button', { name: 'Plan my trip' }).click();
  await expect(page.getByText('Lisbon slowly')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Premium Planner')).toBeVisible();
  await page.getByRole('button', { name: /Day 2 ·/ }).click();
  await expect(page.getByRole('link', { name: 'Map: Belém' })).toBeVisible();

  await page.getByRole('button', { name: /New plan for this day/ }).last().click();
  await page.getByRole('button', { name: 'Rewrite day' }).click();
  await expect(page.getByText(/Around Marvila/).first()).toBeVisible();
  await expect(page.getByText(/Around Belém/)).toHaveCount(0);

  // Closing a sheet leaves the planner open.
  await page.getByRole('button', { name: 'Edit day' }).last().click();
  await page.getByRole('button', { name: 'Move Marvila' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Move Marvila' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Move Marvila' }).click();
  await page.getByLabel('New time').fill('11:30');
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText('Moved from 10:00')).toBeVisible();

  await page.getByRole('button', { name: /^Save/ }).last().click();
  await page.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect.poll(() => saved.plan?.days.map((d) => d.title)).toEqual(['Around Graça', 'Around Marvila']);
  expect(saved.plan?.days[1].items[0]).toMatchObject({ name: 'Marvila', time: '11:30' });
  await expect(page.getByText('Itinerary saved to your profile')).toBeVisible();
});

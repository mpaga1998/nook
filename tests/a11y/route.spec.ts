/** A trip by stops: plan it, open it, and have one stop planned day by day, against a stubbed planner. Runs with the axe suite. */
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { stubPlaceLookups, stubSupabase } from './stub';
import { ROUTE } from './tripPlan';
import { planEvents, TRIP_EVENTS_TYPE, type TripDay, type TripEvent, type TripPlan } from '../../api/lib/tripPlan';

const ID = '00000000-0000-4000-8000-0000000000bb';
const seaDays: TripDay[] = [7, 8, 9].map((n) => ({ ...ROUTE.days[4], day: n, date: ROUTE.days[n - 1].date, title: `Sea ${n}`, sleepIn: 'Puerto Escondido' }));

async function serious(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map((v) => `${v.id}: ${v.nodes[0]?.html}`);
}

async function setUp(page: Page) {
  await stubSupabase(page, true, {
    itineraries: [{
      id: ID, user_id: '00000000-0000-4000-8000-000000000001', title: ROUTE.title, markdown_content: '', trip_plan: ROUTE, is_public: false,
      arrival_location: 'Mexico City, Mexico', departure_location: 'Puerto Escondido, Mexico', start_date: '2027-10-20', end_date: '2027-10-28',
    }],
  });
  await stubPlaceLookups(page);
  const sent: { shape?: string; planStop?: object; stored?: TripPlan } = {};
  await page.route('**/rest/v1/itineraries*', async (r) => {
    if (r.request().method() !== 'PATCH') return r.fallback();
    sent.stored = r.request().postDataJSON().trip_plan;
    await r.fulfill({ json: { id: ID } });
  });
  await page.route('**/api/itinerary', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { member: false, premiumLeft: 2, standardLeft: 5, next: 'premium', resetsOn: '2027-01-01' } });
    const body = r.request().postDataJSON();
    Object.assign(sent, body);
    const events: TripEvent[] = body.planStop
      ? [...seaDays.map((day) => ({ type: 'day' as const, day })), { type: 'end' }]
      : [...planEvents(ROUTE).slice(0, -1), { type: 'saved', id: ID, title: ROUTE.title }, { type: 'end' }];
    await r.fulfill({ contentType: TRIP_EVENTS_TYPE, body: events.map((e) => `${JSON.stringify(e)}\n`).join('') });
  });
  return sent;
}

test('a long trip is planned as a route', async ({ page }) => {
  const sent = await setUp(page);
  await page.goto('/plan');
  await page.getByRole('button', { name: 'Start a new plan' }).click();
  await page.getByLabel('Where are you going?').fill('Mexico City, Mexico');
  await page.getByLabel('First day').fill('2027-10-20');
  await page.getByLabel('Last day').fill('2027-10-28');
  await expect(page.getByRole('button', { name: /A route with stops/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Plan my trip' }).click();
  await expect(page.getByText(`Saved to your trips as ${ROUTE.title}`)).toBeVisible();
  expect(sent.shape).toBe('route');
  await page.getByRole('button', { name: /^3?\s*Puerto Escondido/ }).click();
  await expect(page.getByText('Open your trip to plan this stop day by day.')).toBeVisible();
  expect(await serious(page)).toEqual([]);
});

test('one stop becomes days, and the back button goes one step back', async ({ page }) => {
  const sent = await setUp(page);
  await page.goto(`/trip/${ID}`);
  await expect(page.getByRole('list', { name: 'Stops' })).toBeVisible();
  expect(await serious(page)).toEqual([]);
  await page.getByRole('list', { name: 'Stops' }).getByRole('button', { name: /Puerto Escondido/ }).click();
  await expect(page).toHaveURL(/stop=3$/);
  expect(await serious(page)).toEqual([]);
  await page.getByRole('button', { name: 'Plan these days' }).click();
  await expect(page.getByRole('heading', { name: 'Puerto Escondido, day by day' })).toBeVisible();
  // A title takes the focus to be read out, not to look like a button.
  await expect(page.getByRole('heading', { name: 'Puerto Escondido, day by day' })).toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
  await expect(page.getByRole('button', { name: /Sea 7/ })).toBeVisible();
  expect(await serious(page)).toEqual([]);
  expect(sent.planStop).toEqual({ tripId: ID, stop: 2 });
  await expect.poll(() => sent.stored?.days.map((d) => d.title)).toEqual(['', '', '', 'Oaxaca, part 1', 'Oaxaca, part 2', 'Oaxaca, part 3', 'Sea 7', 'Sea 8', 'Sea 9']);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'See your days' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('list', { name: 'Stops' })).toBeVisible();
});

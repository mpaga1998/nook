// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { ConnectionLost, planStopDays, loadTrip } = vi.hoisted(() => ({ ConnectionLost: class extends Error {}, planStopDays: vi.fn(), loadTrip: vi.fn() }));
vi.mock('../../src/features/itinerary/itineraryApi', () => ({ planStopDays, ConnectionLost }));
vi.mock('../../src/features/itinerary/tripApi', () => ({ loadTrip }));
vi.mock('../../src/features/itinerary/useAddToMyMap', () => ({ useAddToMyMap: () => ({ stateOf: () => 'idle', add: vi.fn() }) }));
vi.mock('../../src/lib/analytics', () => ({ track: vi.fn() }));

import { RouteBrowser } from '../../src/features/itinerary/RouteView';
import { useStopPlanning } from '../../src/features/itinerary/useStopPlanning';
import { ROUTE } from '../a11y/tripPlan';
import type { TripPlan } from '../../api/lib/tripPlan';

const idle = { plan: vi.fn(), busy: null, error: null };
const open = (name: RegExp) => userEvent.click(screen.getByRole('button', { name }));

describe('RouteView', () => {
  it('lists the stops with their dates and the way between them', () => {
    render(<RouteBrowser plan={ROUTE} withTitle />);
    expect(screen.getByRole('heading', { name: ROUTE.title })).toBeInTheDocument();
    expect(screen.getByText('October 20 to October 28 · 9 days · 3 stops')).toBeInTheDocument();
    const stops = within(screen.getByRole('list', { name: 'Stops' })).getAllByRole('button');
    expect(stops.map((s) => s.textContent)).toEqual([
      expect.stringContaining('Mexico City3 nightsOctober 20 to October 23'),
      expect.stringContaining('October 23 to October 26 · planned day by day'),
      expect.stringContaining('Puerto Escondido2 nightsOctober 26 to October 28'),
    ]);
    expect(screen.getByText(/Bus to Oaxaca, 6 h 30 min. The night bus saves a day./)).toBeInTheDocument();
    expect(screen.getByText('Bed in Oaxaca for October 23')).toBeInTheDocument();
  });

  it('opens a stop, asks to plan it, and goes on to the next', async () => {
    render(<RouteBrowser plan={ROUTE} planning={idle} />);
    await open(/^Mexico City/);
    expect(screen.getByRole('heading', { name: 'Mexico City' })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'nook pin: Museo Nacional de Antropología' })).toBeInTheDocument();
    expect(screen.getByText('In San Juan Teotihuacán')).toBeInTheDocument();
    await open(/Plan these days/);
    expect(idle.plan).toHaveBeenCalledWith(0);
    await open(/Next: Oaxaca/);
    expect(screen.getByText('In any order, except what has a date.')).toBeInTheDocument();
    await open(/See your days/);
    expect(screen.getByRole('heading', { name: 'Oaxaca, day by day' })).toHaveFocus();
    expect(screen.getAllByRole('button', { name: /Oaxaca, part/ })).toHaveLength(3);
    await open(/Back to your route/);
    expect(screen.getByRole('list', { name: 'Stops' })).toBeInTheDocument();
  });

  it('only says where to plan days when it cannot do it here', async () => {
    render(<RouteBrowser plan={ROUTE} hint="Open your trip first." />);
    await open(/^Mexico City/);
    expect(screen.queryByRole('button', { name: /Plan these days/ })).not.toBeInTheDocument();
    expect(screen.getByText('Open your trip first.')).toBeInTheDocument();
  });

  it('says which stop is being written', () => {
    const plan = { ...ROUTE, tips: [], route: { stops: ROUTE.route!.stops.slice(0, 1), book: [] } };
    render(<RouteBrowser plan={plan} writing stopCount={3} />);
    expect(screen.getByRole('status')).toHaveTextContent('Planning stop 2 of 3');
  });
});

describe('useStopPlanning', () => {
  const days = [7, 8, 9].map((day) => ({ ...ROUTE.days[4], day, title: 'By the sea' }));
  const setup = () => {
    const page = {
      trip: { id: 't1', trip_plan: ROUTE } as never, apply: vi.fn(), openSpot: vi.fn(),
      editor: { forget: vi.fn() } as never, spot: { stop: 2, days: false },
    };
    return { page, ...renderHook((p: typeof page) => useStopPlanning(p), { initialProps: page }) };
  };
  beforeEach(() => { planStopDays.mockReset(); loadTrip.mockReset(); });

  it('puts the new days in the trip as it is by then, and shows them', async () => {
    let answer = (_: typeof days) => {};
    planStopDays.mockReturnValue(new Promise((r) => { answer = r; }));
    const { page, result, rerender } = setup();
    act(() => result.current.plan(2));
    expect(result.current.busy).toBe(2);
    rerender({ ...page, trip: { id: 't1', trip_plan: { ...ROUTE, title: 'Changed' } } as never });
    await act(async () => answer(days));
    const next = page.apply.mock.calls[0][0] as TripPlan;
    expect([next.title, next.days[8].title, next.days[3].title]).toEqual(['Changed', 'By the sea', 'Oaxaca, part 1']);
    expect(page.openSpot).toHaveBeenCalledWith({ stop: 2, days: true });
    expect(result.current).toMatchObject({ busy: null, error: null });
  });

  it('finds the days in the saved trip after the connection drops', async () => {
    planStopDays.mockRejectedValue(new ConnectionLost());
    loadTrip.mockResolvedValue({ status: 'ready', offline: false, trip: { title: 'x', trip_plan: { ...ROUTE, days: [...ROUTE.days.slice(0, 6), ...days] } } });
    const { page, result } = setup();
    await act(async () => result.current.plan(2));
    expect((page.apply.mock.calls[0][0] as TripPlan).days[6].title).toBe('By the sea');
  });

  it('says what went wrong and leaves the trip alone', async () => {
    planStopDays.mockRejectedValue(new Error('Rate limit reached'));
    const { page, result } = setup();
    await act(async () => result.current.plan(2));
    expect(result.current.error).toBe('Rate limit reached');
    expect(page.apply).not.toHaveBeenCalled();
  });
});

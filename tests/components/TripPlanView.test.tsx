// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../src/features/savedPlaces/savedPlacesApi', () => ({ addSavedPlace: vi.fn() }));
vi.mock('../../src/features/pins/pinApi', () => ({ getPinPoints: vi.fn() }));
vi.mock('../../src/lib/venueGeocoding', () => ({ openVenueInMapsSync: vi.fn(), geocodeVenue: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { TripPlanView } from '../../src/features/itinerary/TripPlanView';
import { addSavedPlace } from '../../src/features/savedPlaces/savedPlacesApi';
import { getPinPoints } from '../../src/features/pins/pinApi';
import { geocodeVenue, openVenueInMapsSync } from '../../src/lib/venueGeocoding';
import { PLAN, PIN_ID } from '../a11y/tripPlan';

const day = (name: RegExp) => screen.getByRole('button', { name });

describe('TripPlanView', () => {
  beforeEach(() => vi.clearAllMocks());

  it('opens day 1 and folds the rest', async () => {
    render(<TripPlanView plan={PLAN} />);
    expect(day(/Arrival and Kreuzberg/)).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByText('Berlin Wall Memorial')).not.toBeInTheDocument();
    await userEvent.click(day(/^Berlin to Kraków/));
    expect(screen.getByText('Berlin Wall Memorial')).toBeInTheDocument();
  });

  it('writes stops, meals, legs and hops as cards', async () => {
    render(<TripPlanView plan={PLAN} />);
    await userEvent.click(day(/^Berlin to Kraków/));
    expect(day(/^Berlin to Kraków/)).toHaveTextContent('Day 2 · Saturday, April 17 · sleep in Kraków');
    expect(day(/^Berlin to Kraków/)).toHaveTextContent('about €57');
    const leg = screen.getByText('Berlin Hauptbahnhof to Kraków Główny').closest('li')!;
    expect(leg).toHaveTextContent('12:50');
    expect(leg).toHaveTextContent('about 7 h');
    expect(leg).toHaveTextContent('Estimated. Check before you go.');
    expect(screen.getByText('Berlin Wall Memorial').closest('li')).toHaveTextContent(/1 h.*free.*nook pin.*Map/);
    expect(screen.getByText('Tram M10, 15 min')).toBeInTheDocument();
    expect(screen.getByText('Shops close early on Saturday.')).toBeInTheDocument();
    // Free time has nowhere to save or open.
    const rest = screen.getByText('Free time by the canal').closest('li')!;
    expect(within(rest).queryByRole('button')).not.toBeInTheDocument();
    expect(within(rest).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText("Don't miss Berlin Wall Memorial")).toBeInTheDocument();
    expect(screen.getByText('Carry some cash in Kraków.')).toBeInTheDocument();
  });

  it('opens the second choice in Maps', async () => {
    render(<TripPlanView plan={PLAN} />);
    await userEvent.click(screen.getByRole('link', { name: 'or Curry 36, about €6' }));
    expect(openVenueInMapsSync).toHaveBeenCalledWith('Curry 36', 'Berlin');
  });

  it('saves a nook pin where the pin is, and any other place by name', async () => {
    vi.mocked(getPinPoints).mockResolvedValue(new Map([[PIN_ID, { lat: 52.5, lng: 13.43 }]]));
    vi.mocked(geocodeVenue).mockResolvedValue({ lat: 52.49, lng: 13.42 });
    render(<TripPlanView plan={PLAN} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add Markthalle Neun to My Map' }));
    expect(geocodeVenue).not.toHaveBeenCalled();
    expect(addSavedPlace).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 52.5, source: 'community_pin', pinId: PIN_ID }));
    expect(screen.getByRole('button', { name: 'Markthalle Neun saved to My Map' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Add SO36 to My Map' }));
    expect(addSavedPlace).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'SO36', lat: 52.49, city: 'Berlin', source: 'itinerary' }));
  });

  it('offers a new plan for a day, and another try for one that failed', async () => {
    const onRegenerateDay = vi.fn();
    render(<TripPlanView plan={PLAN} onRegenerateDay={onRegenerateDay} />);
    await userEvent.click(screen.getByRole('button', { name: 'New plan for this day' }));
    await userEvent.click(day(/^Day 3/));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRegenerateDay.mock.calls).toEqual([[1], [3]]);
  });

  it('says which day comes next while the trip is being written', () => {
    render(<TripPlanView plan={{ ...PLAN, days: PLAN.days.slice(0, 1), tips: [] }} isStreaming totalDays={3} onRegenerateDay={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Planning day 2 of 3');
    expect(screen.getByText('SO36')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New plan for this day' })).not.toBeInTheDocument();
  });
});

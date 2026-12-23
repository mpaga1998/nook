// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ItineraryForm } from '../../src/features/itinerary/ItineraryForm';
import type { ItineraryInput } from '../../src/features/itinerary/types';

/** Mapbox geocoding answers for the location autocomplete. */
function mockGeocoding(names: string[]) {
  const fetchMock = vi.fn().mockResolvedValue({
    json: async () => ({
      features: names.map((place_name, i) => ({ id: `place.${i}`, place_name, geometry: { coordinates: [2.17, 41.39] } })),
    }),
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function setDate(label: RegExp, value: string) {
  // userEvent can't type into <input type="date"> reliably in jsdom.
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function fillRequired() {
  setDate(/First day/, '2027-05-01');
  setDate(/Last day/, '2027-05-04');
  await userEvent.type(screen.getByLabelText(/Where are you going/), 'Lisbon');
}

async function openMore() {
  await userEvent.click(screen.getByRole('button', { name: /More options/ }));
}

function submitted(onSubmit: ReturnType<typeof vi.fn>): ItineraryInput {
  expect(onSubmit).toHaveBeenCalledOnce();
  return onSubmit.mock.calls[0][0] as ItineraryInput;
}

describe('ItineraryForm', () => {
  beforeEach(() => {
    mockGeocoding([]);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks only 4 things up front and keeps the rest behind More options', () => {
    render(<ItineraryForm onSubmit={vi.fn()} error={null} isMobile={false} />);
    expect(screen.getByLabelText(/Where are you going/)).toBeInTheDocument();
    expect(screen.getByLabelText(/First day/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Last day/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Budget-friendly/ })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Places to visit/)).not.toBeInTheDocument();
    expect(screen.queryByText(/What's the vibe/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /More options/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('submits the 4 fields with defaults, ending the trip where it starts', async () => {
    const onSubmit = vi.fn();
    render(<ItineraryForm onSubmit={onSubmit} error={null} isMobile={false} />);
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: /Plan my trip/ }));

    expect(submitted(onSubmit)).toEqual({
      arrival: { date: '2027-05-01', location: 'Lisbon', time: undefined },
      departure: { date: '2027-05-04', location: 'Lisbon', time: undefined },
      stops: undefined,
      desiredAttractions: undefined,
      travelPace: 'moderate',
      interests: undefined,
      budget: 'mid-range',
      notes: undefined,
      tripType: undefined,
    });
  });

  it('includes every optional choice the user made', async () => {
    const onSubmit = vi.fn();
    render(<ItineraryForm onSubmit={onSubmit} error={null} isMobile={false} />);
    await fillRequired();
    await openMore();
    await userEvent.type(screen.getByLabelText('Leaving from'), 'Porto');
    await userEvent.click(screen.getAllByRole('button', { name: 'Morning' })[0]);
    await userEvent.click(screen.getAllByRole('button', { name: 'Night' })[1]);
    await userEvent.click(screen.getByRole('button', { name: /Hostel-hop/ }));
    await userEvent.click(screen.getByRole('button', { name: /Active/ }));
    await userEvent.click(screen.getByRole('button', { name: /Budget-friendly/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Food & Dining' }));
    await userEvent.type(screen.getByLabelText('Add another interest'), 'Surfing');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await userEvent.type(screen.getByLabelText(/Places to visit/), 'Belém Tower,  , LX Factory ');
    await userEvent.type(screen.getByLabelText(/Anything else/), '  vegetarian  ');
    await userEvent.click(screen.getByRole('button', { name: /Plan my trip/ }));

    const input = submitted(onSubmit);
    expect(input.departure.location).toBe('Porto');
    expect(input.arrival.time).toBe('morning');
    expect(input.departure.time).toBe('night');
    expect(input.tripType).toBe('hostel_hop');
    expect(input.travelPace).toBe('active');
    expect(input.budget).toBe('budget');
    expect(input.interests).toEqual(['Food & Dining', 'Surfing']);
    expect(input.desiredAttractions).toEqual(['Belém Tower', 'LX Factory']);
    expect(input.notes).toBe('vegetarian');
  });

  it('adds and removes stops in order', async () => {
    const onSubmit = vi.fn();
    render(<ItineraryForm onSubmit={onSubmit} error={null} isMobile={false} />);
    await fillRequired();
    await openMore();
    const stopInput = screen.getByLabelText('Add a stop');
    for (const stop of ['Sintra', 'Óbidos', 'Coimbra']) {
      await userEvent.type(stopInput, stop);
      await userEvent.click(screen.getByRole('button', { name: '+' }));
    }
    const removes = screen.getAllByRole('button', { name: /Remove$/ });
    await userEvent.click(removes[1]); // Óbidos
    await userEvent.click(screen.getByRole('button', { name: /Plan my trip/ }));
    expect(submitted(onSubmit).stops).toEqual(['Sintra', 'Coimbra']);
  });

  it('picks a route for a long trip, until the traveler picks', async () => {
    const onSubmit = vi.fn();
    render(<ItineraryForm onSubmit={onSubmit} error={null} isMobile={false} />);
    const pressed = () => screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent).join();
    await fillRequired();
    expect(pressed()).toContain('Day by day');
    expect(screen.getByText(/Your trip is 4 days, so we picked day by day/)).toBeInTheDocument();
    setDate(/Last day/, '2027-05-16');
    expect(pressed()).toContain('A route with stops');
    expect(screen.getByText(/Your trip is 16 days, so we picked a route/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Day by day/ }));
    setDate(/Last day/, '2027-05-17');
    expect(pressed()).toContain('Day by day');
    await userEvent.click(screen.getByRole('button', { name: /A route with stops/ }));
    await userEvent.click(screen.getByRole('button', { name: /Plan my trip/ }));
    expect(submitted(onSubmit).shape).toBe('route');
  });

  it('toggles interests off again', async () => {
    const onSubmit = vi.fn();
    render(<ItineraryForm onSubmit={onSubmit} error={null} isMobile={false} />);
    await fillRequired();
    await openMore();
    const chip = screen.getByRole('button', { name: 'History' });
    await userEvent.click(chip);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(chip);
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    await userEvent.type(screen.getByLabelText('Add another interest'), 'Surfing');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Surfing' }));
    await userEvent.click(screen.getByRole('button', { name: /Plan my trip/ }));
    expect(submitted(onSubmit).interests).toBeUndefined();
  });

  it('suggests places from Mapbox and fills the picked one', async () => {
    const fetchMock = mockGeocoding(['Lisbon, Portugal', 'Lisbon, Ohio, United States']);
    render(<ItineraryForm onSubmit={vi.fn()} error={null} isMobile={false} />);
    await userEvent.type(screen.getByLabelText(/Where are you going/), 'Lisb');
    await userEvent.click(await screen.findByRole('button', { name: /Lisbon, Portugal/ }, { timeout: 2000 }));
    expect(screen.getByLabelText(/Where are you going/)).toHaveValue('Lisbon, Portugal');
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('mapbox.places/Lisb.json');
  });

  it('hides the trip-type picker for hostel accounts', async () => {
    render(<ItineraryForm onSubmit={vi.fn()} error={null} isMobile={false} userRole="hostel" />);
    await openMore();
    expect(screen.queryByText(/What's the vibe/)).not.toBeInTheDocument();
  });

  it('shows the server error and pre-fills places from My Map', () => {
    render(
      <ItineraryForm onSubmit={vi.fn()} error="Rate limit reached" isMobile initialAttractions="Time Out Market" />,
    );
    expect(screen.getByText(/Rate limit reached/)).toBeInTheDocument();
    // Pre-filled places open More options so the traveler sees them.
    expect(screen.getByLabelText(/Places to visit/)).toHaveValue('Time Out Market');
  });
});

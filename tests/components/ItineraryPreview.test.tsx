// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../src/features/savedPlaces/savedPlacesApi', () => ({ addSavedPlace: vi.fn() }));
vi.mock('../../src/lib/venueGeocoding', () => ({ openVenueInMapsSync: vi.fn(), geocodeVenueDetailed: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ItineraryPreview } from '../../src/features/itinerary/ItineraryPreview';

const MD = `# Lisbon weekend
Two easy days.

## Day 1 — Friday, May 1 · Alfama
- **15:00** [Miradouro de Santa Luzia](mapbox:Miradouro%20de%20Santa%20Luzia|Lisbon) — quiet view

## Day 2 — Saturday, May 2 · Belém
- **10:00** [LX Factory](mapbox:LX%20Factory|Lisbon) — markets

## Smart tips
- Buy a Viva Viagem card.
`;

const dayButton = (name: RegExp) => screen.getByRole('button', { name });

describe('ItineraryPreview', () => {
  it('opens day 1 and folds the other days', () => {
    render(<ItineraryPreview markdown={MD} isStreaming={false} />);
    expect(screen.getByText('Two easy days.')).toBeInTheDocument();
    expect(dayButton(/Day 1 — Friday/)).toHaveAttribute('aria-expanded', 'true');
    expect(dayButton(/Day 2 — Saturday/)).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(/Miradouro de Santa Luzia/)).toBeInTheDocument();
    expect(screen.queryByText(/LX Factory/)).not.toBeInTheDocument();
  });

  it('expands a day on tap and all days at once', async () => {
    render(<ItineraryPreview markdown={MD} isStreaming={false} />);
    await userEvent.click(dayButton(/Day 2 — Saturday/));
    expect(screen.getByText(/LX Factory/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Expand all days' }));
    expect(screen.getByText(/Viva Viagem/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all days' }));
    expect(screen.queryByText(/LX Factory/)).not.toBeInTheDocument();
  });

  it('shows every day while streaming, without rewrite buttons', () => {
    render(<ItineraryPreview markdown={MD} isStreaming onRegenerateDay={vi.fn()} />);
    expect(screen.getByText(/LX Factory/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New plan for this day/ })).not.toBeInTheDocument();
  });

  it('asks for a new plan for one day, not for Smart tips', async () => {
    const onRegenerateDay = vi.fn();
    render(<ItineraryPreview markdown={MD} isStreaming={false} onRegenerateDay={onRegenerateDay} />);
    await userEvent.click(screen.getByRole('button', { name: 'Expand all days' }));
    const buttons = screen.getAllByRole('button', { name: /New plan for this day/ });
    expect(buttons).toHaveLength(2);
    await userEvent.click(buttons[1]);
    expect(onRegenerateDay).toHaveBeenCalledWith(2);
  });

  it('keeps the day being rewritten open and disables other rewrites', () => {
    render(<ItineraryPreview markdown={MD} isStreaming={false} onRegenerateDay={vi.fn()} regeneratingDay={2} dayError={null} />);
    expect(dayButton(/Day 2 — Saturday/)).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Writing a new plan for this day');
    for (const b of screen.getAllByRole('button', { name: /New plan for this day/ })) expect(b).toBeDisabled();
  });

  it('shows a rewrite error', () => {
    render(<ItineraryPreview markdown={MD} isStreaming={false} dayError="Rate limit reached" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Rate limit reached');
  });
});

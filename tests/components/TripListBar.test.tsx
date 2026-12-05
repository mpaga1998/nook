// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TripListBar } from '../../src/features/savedPlaces/TripListBar';

const lisbon = { id: 'l1', name: 'Lisbon, March', createdAt: '2026-12-05' };
const porto = { id: 'l2', name: 'Porto', createdAt: '2026-12-04' };

function renderBar(selectedListId: string | null = null) {
  const props = {
    lists: [lisbon, porto],
    counts: new Map([['l1', 3]]),
    totalCount: 5,
    selectedListId,
    onSelect: vi.fn(),
    onCreate: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onPlanTrip: vi.fn(),
  };
  render(<TripListBar {...props} />);
  return props;
}

describe('TripListBar', () => {
  it('shows every list with its place count', () => {
    renderBar();
    expect(screen.getByRole('button', { name: 'All · 5' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Lisbon, March · 3/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Porto · 0/ })).toBeInTheDocument();
  });

  it('selects a list, and a second tap goes back to all', async () => {
    const props = renderBar();
    await userEvent.click(screen.getByRole('button', { name: /Lisbon, March/ }));
    expect(props.onSelect).toHaveBeenCalledWith('l1');
  });

  it('plans a trip, renames and deletes the selected list', async () => {
    const props = renderBar('l1');
    await userEvent.click(screen.getByRole('button', { name: 'Plan a trip from Lisbon, March' }));
    await userEvent.click(screen.getByRole('button', { name: 'Rename Lisbon, March' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete Lisbon, March' }));
    expect(props.onPlanTrip).toHaveBeenCalledWith(lisbon);
    expect(props.onRename).toHaveBeenCalledWith(lisbon);
    expect(props.onDelete).toHaveBeenCalledWith(lisbon);
    await userEvent.click(screen.getByRole('button', { name: /Lisbon, March · 3/ }));
    expect(props.onSelect).toHaveBeenCalledWith(null);
  });

  it('explains an empty list and does not plan from it', () => {
    renderBar('l2');
    expect(screen.getByText(/This list is empty/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Plan a trip from Porto' })).toBeDisabled();
  });

  it('creates a list', async () => {
    const props = renderBar();
    await userEvent.click(screen.getByRole('button', { name: /New list/ }));
    expect(props.onCreate).toHaveBeenCalled();
  });
});

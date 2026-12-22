// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makePin } from './fixtures';

const reportPin = vi.fn();
vi.mock('../../src/features/pins/pinApi', () => ({ reportPin: (...a: unknown[]) => reportPin(...a) }));
vi.mock('../../src/features/pins/commentsApi', () => ({
  COMMENT_MAX_LENGTH: 1000,
  fetchComments: vi.fn().mockResolvedValue([]),
  addComment: vi.fn(),
  deleteComment: vi.fn(),
}));
vi.mock('../../src/lib/moderation', () => ({ checkContent: vi.fn().mockResolvedValue(null) }));
vi.mock('../../src/lib/analytics', () => ({ track: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const promptSignIn = vi.hoisted(() => vi.fn());
vi.mock('../../src/lib/guest', () => ({ promptSignIn }));

import { PinPopup, type PinPopupProps } from '../../src/features/map/PinPopup';

function renderPopup(props: Partial<PinPopupProps> = {}) {
  const handlers = {
    onReact: vi.fn(),
    onShowTips: vi.fn(),
    onShowImages: vi.fn(),
    onRequestDelete: vi.fn(),
    onOpenProfile: vi.fn(),
  };
  render(<PinPopup pin={makePin()} currentUserId="user-viewer" {...handlers} {...props} />);
  return handlers;
}

describe('PinPopup', () => {
  beforeEach(() => {
    reportPin.mockReset();
    toast.success.mockReset();
    toast.error.mockReset();
  });

  it('shows the photo credit under the photo', async () => {
    renderPopup({
      pin: makePin({ imageUrls: ['https://example.com/a.jpg'], photoCredit: 'Jane Doe, CC BY-SA 4.0, via Wikimedia Commons' }),
    });
    expect(screen.getByText('Photo: Jane Doe, CC BY-SA 4.0, via Wikimedia Commons')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Café Central' })).toBeInTheDocument();
    await screen.findByText('Be the first to comment.');
  });

  it('hides the credit line when the pin has no photo', async () => {
    renderPopup({ pin: makePin({ photoCredit: 'Jane Doe' }) });
    expect(screen.queryByText(/Photo:/)).not.toBeInTheDocument();
    await screen.findByText('Be the first to comment.');
  });

  it('asks signed-out visitors to sign in instead of opening the report form', async () => {
    promptSignIn.mockReset();
    renderPopup({ currentUserId: null });
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    await userEvent.click(screen.getByRole('button', { name: /Report/ }));
    expect(promptSignIn).toHaveBeenCalledWith('report a pin');
    expect(screen.queryByRole('dialog', { name: 'Report this pin' })).not.toBeInTheDocument();
    await screen.findByText('No comments yet.');
  });

  it('shows the title, description and author', async () => {
    renderPopup();
    expect(screen.getByText(/Café Central/)).toBeInTheDocument();
    expect(screen.getByText('Best cortado in town')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pinned by maria' })).toBeInTheDocument();
    await screen.findByText('Be the first to comment.');
  });

  it('labels hostel pins as recommendations', async () => {
    renderPopup({ pin: makePin({ createdByType: 'hostel', createdByLabel: 'Sun Hostel' }) });
    expect(screen.getByRole('button', { name: 'Recommended by Sun Hostel (verified hostel)' })).toBeInTheDocument();
    await screen.findByText('Be the first to comment.');
  });

  it('opens the author profile from the attribution pill', async () => {
    const { onOpenProfile } = renderPopup();
    await userEvent.click(screen.getByRole('button', { name: 'Pinned by maria' }));
    expect(onOpenProfile).toHaveBeenCalledWith('maria');
  });

  it('sends like and dislike reactions', async () => {
    const { onReact } = renderPopup();
    await userEvent.click(screen.getByRole('button', { name: /^Like/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Not for me' }));
    expect(onReact.mock.calls).toEqual([['like'], ['dislike']]);
  });

  it('shows the tips count and opens the tips', async () => {
    const tips = ['Go early', 'Cash only'];
    const { onShowTips } = renderPopup({ pin: makePin({ tips }) });
    await userEvent.click(screen.getByRole('button', { name: /Tips \(2\)/ }));
    expect(onShowTips).toHaveBeenCalledWith(tips);
  });

  it('offers Delete, not Report, on your own pin', async () => {
    const { onRequestDelete } = renderPopup({ currentUserId: 'user-author' });
    // Delete waits in the More list, away from Save.
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.queryByRole('button', { name: /Report/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onRequestDelete).toHaveBeenCalledOnce();
  });

  it('reports another user’s pin with the trimmed reason', async () => {
    reportPin.mockResolvedValue(undefined);
    renderPopup();
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Report/ }));
    const dialog = screen.getByRole('dialog', { name: 'Report this pin' });
    await userEvent.type(dialog.querySelector('textarea')!, '  spam  ');
    await userEvent.click(screen.getByRole('button', { name: 'Submit report' }));
    expect(reportPin).toHaveBeenCalledWith('pin-1', 'spam');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalled();
  });

  it('says so when the pin was already reported', async () => {
    reportPin.mockRejectedValue({ code: '23505' });
    renderPopup();
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    await userEvent.click(screen.getByRole('button', { name: /Report/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Submit report' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You've already reported this pin."));
  });

  it('credits the original post of an imported pin', () => {
    renderPopup({
      pin: makePin({ sourceUrl: 'https://tiktok.com/@ana/video/1', sourcePlatform: 'tiktok', sourceAuthor: 'ana' }),
    });
    const link = screen.getByRole('link', { name: /via TikTok · @ana/ });
    expect(link).toHaveAttribute('href', 'https://tiktok.com/@ana/video/1');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('hides social actions and comments on itinerary pins', () => {
    renderPopup({ isItineraryPin: true });
    expect(screen.getByText(/From your itinerary/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Like/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More options' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Report/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Comments/)).not.toBeInTheDocument();
  });

  it('shows how many travelers saved the pin and never the dislike count', async () => {
    renderPopup({ pin: makePin({ bookmarkCount: 7, dislikesCount: 42 }) });
    expect(screen.getByText('Saved by 7 travelers')).toBeInTheDocument();
    expect(screen.queryByText('42')).not.toBeInTheDocument();
    await screen.findByText('Be the first to comment.');
  });

  it('copies the pin link when the browser has no share sheet', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderPopup();
    await userEvent.click(screen.getByRole('button', { name: /Share/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/p/${makePin().id}`));
    expect(toast.success).toHaveBeenCalledWith('Link copied');
  });

  it('shows address and best time, and an Edit button only on your own pin', async () => {
    const onRequestEdit = vi.fn();
    const pin = makePin({ address: 'Rua da Rosa 12', bestTime: 'Sunset' });
    renderPopup({ pin, currentUserId: pin.createdById, onRequestEdit });
    expect(screen.getByText('Rua da Rosa 12')).toBeInTheDocument();
    expect(screen.getByText('Best time: Sunset')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    await userEvent.click(screen.getByRole('button', { name: /Edit/ }));
    expect(onRequestEdit).toHaveBeenCalled();
  });

  it('has no Edit button on someone else\'s pin', async () => {
    renderPopup({ onRequestEdit: vi.fn() });
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument();
    await screen.findByText('Be the first to comment.');
  });

  it('moves a saved place into a trip list, or a new one', async () => {
    const onChange = vi.fn();
    const onCreate = vi.fn();
    renderPopup({
      isSavedOnMyMap: true,
      listPicker: { lists: [{ id: 'l1', name: 'Lisbon, March' }], currentListId: null, onChange, onCreate },
    });
    const select = screen.getByRole('combobox', { name: 'Trip list' });
    await userEvent.selectOptions(select, 'l1');
    expect(onChange).toHaveBeenCalledWith('l1');
    await userEvent.selectOptions(select, '＋ New list…');
    expect(onCreate).toHaveBeenCalled();
  });

  it('has no trip-list picker until the place is saved', () => {
    renderPopup();
    expect(screen.queryByRole('combobox', { name: 'Trip list' })).not.toBeInTheDocument();
  });

  it('offers to publish an unpublished My Map place, and only that', async () => {
    const onMakePublic = vi.fn();
    renderPopup({ isMyMapPin: true, publicState: { published: false, onMakePublic } });
    await userEvent.click(screen.getByRole('button', { name: 'Make public' }));
    expect(onMakePublic).toHaveBeenCalled();
  });

  it('marks a My Map place that is already public', () => {
    renderPopup({ isMyMapPin: true, publicState: { published: true } });
    expect(screen.getByText('My Map and public')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make public' })).not.toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const generateItinerary = vi.fn();
vi.mock('../../src/features/itinerary/itineraryApi', () => ({
  generateItinerary: (...a: unknown[]) => generateItinerary(...a),
}));
const track = vi.fn();
vi.mock('../../src/lib/analytics', () => ({ track: (...a: unknown[]) => track(...a) }));

import { useItineraryDraft } from '../../src/features/itinerary/hooks/useItineraryDraft';
import type { ItineraryInput } from '../../src/features/itinerary/types';

const INPUT: ItineraryInput = {
  arrival: { date: '2027-05-01', location: 'Lisbon' },
  departure: { date: '2027-05-02', location: 'Lisbon' },
};
const MD = '# Trip\n\n## Day 1 — May 1\n- [A](mapbox:A|Lisbon)\n\n## Day 2 — May 2\n- [B](mapbox:B|Lisbon)\n\n## Smart tips\n- tip\n';

async function generated() {
  generateItinerary.mockResolvedValueOnce(MD);
  const hook = renderHook(() => useItineraryDraft());
  await act(() => hook.result.current.generate(INPUT));
  return hook;
}

describe('useItineraryDraft.regenerateDay', () => {
  beforeEach(() => {
    generateItinerary.mockReset();
    track.mockReset();
  });

  it('swaps in the new day and sends the current day and other places', async () => {
    const { result } = await generated();
    generateItinerary.mockImplementationOnce(async (_input, onToken) => {
      onToken('', '## Day 2 — May 2\n- [C]');
      return 'Here you go\n## Day 2 — May 2\n- [C](mapbox:C|Lisbon)';
    });
    let ok = false;
    await act(async () => { ok = await result.current.regenerateDay(2, 'more food'); });

    expect(ok).toBe(true);
    expect(generateItinerary).toHaveBeenLastCalledWith(INPUT, expect.any(Function), {
      day: 2,
      current: '## Day 2 — May 2\n\n- [B](mapbox:B|Lisbon)',
      otherPlaces: ['A'],
      request: 'more food',
    });
    expect(result.current.markdown).toContain('[C](mapbox:C|Lisbon)');
    expect(result.current.markdown).not.toContain('[B]');
    expect(result.current.markdown).toContain('## Smart tips');
    expect(result.current.regeneratingDay).toBeNull();
    expect(track).toHaveBeenCalledWith('itinerary_day_regenerated', { day: 2, withRequest: true });
  });

  it('keeps the old day and reports the error when the rewrite fails', async () => {
    const { result } = await generated();
    generateItinerary.mockRejectedValueOnce(new Error('Rate limit reached'));
    let ok = true;
    await act(async () => { ok = await result.current.regenerateDay(1); });
    expect(ok).toBe(false);
    expect(result.current.markdown).toBe(MD);
    expect(result.current.dayError).toBe('Rate limit reached');
  });

  it('treats a reply with no day header as a failure', async () => {
    const { result } = await generated();
    generateItinerary.mockResolvedValueOnce('Sorry, I cannot.');
    await act(async () => { await result.current.regenerateDay(1); });
    expect(result.current.markdown).toBe(MD);
    expect(result.current.dayError).toMatch(/did not send a new day/);
  });
});

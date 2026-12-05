import { describe, expect, it, vi } from 'vitest';
vi.mock('../../src/lib/supabaseClient', () => ({ supabase: {} }));
import { pickSuggestions } from '../../src/features/feed/feedApi';

const chip = (handle: string | null) => ({ username: handle ?? 'anon', handle, avatar_url: null, role: 'traveler', hostel_name: null });

describe('pickSuggestions', () => {
  it('ranks authors by pin count and skips me, people I follow and no-handle accounts', () => {
    const rows = [
      { created_by: 'a', profiles: chip('ana') },
      { created_by: 'b', profiles: chip('bo') },
      { created_by: 'b', profiles: chip('bo') },
      { created_by: 'c', profiles: chip('cy') },
      { created_by: 'me', profiles: chip('me') },
      { created_by: 'x', profiles: chip(null) },
      { created_by: 'f', profiles: chip('fol') },
    ];
    const out = pickSuggestions(rows, new Set(['me', 'f']), 2);
    expect(out.map((s) => [s.handle, s.pinCount])).toEqual([['bo', 2], ['ana', 1]]);
  });
});

import { describe, it, expect, vi } from 'vitest';

// The modules under test import the Supabase client, which needs env vars.
vi.mock('../../src/lib/supabaseClient', () => ({ supabase: {}, getAuthUser: async () => ({ data: { user: null }, error: null }) }));

import { coversView } from '../../src/features/map/hooks/useMapPins';
import { applyReactionChange } from '../../src/features/pins/pinApi';
import { imgCard, imgListThumb, imgPopup } from '../../src/lib/imageTransforms';
import type { Pin } from '../../src/features/pins/pinTypes';

const box = { west: 0, south: 0, east: 10, north: 10 };
const now = 1_000_000;

describe('coversView (skip refetch when panning inside loaded pins)', () => {
  it('a world-wide load that was not capped covers every view', () => {
    expect(coversView({ bounds: undefined, capped: false, at: now }, box, now)).toBe(true);
    expect(coversView({ bounds: undefined, capped: false, at: now }, undefined, now)).toBe(true);
  });
  it('a bounded load covers views inside it only', () => {
    const have = { bounds: box, capped: false, at: now };
    expect(coversView(have, { west: 2, south: 2, east: 8, north: 8 }, now)).toBe(true);
    expect(coversView(have, { west: 5, south: 5, east: 12, north: 8 }, now)).toBe(false);
    expect(coversView(have, undefined, now)).toBe(false);
  });
  it('capped, stale or missing loads never cover', () => {
    expect(coversView(null, box, now)).toBe(false);
    expect(coversView({ bounds: undefined, capped: true, at: now }, box, now)).toBe(false);
    expect(coversView({ bounds: undefined, capped: false, at: now - 6 * 60 * 1000 }, box, now)).toBe(false);
  });
});

describe('applyReactionChange (patch counts without a reload)', () => {
  const pin = { id: 'p', likesCount: 3, dislikesCount: 1 } as Pin;
  it('adds, removes and switches', () => {
    expect(applyReactionChange(pin, { previous: null, next: 'like' })).toMatchObject({ likesCount: 4, dislikesCount: 1 });
    expect(applyReactionChange(pin, { previous: 'like', next: null })).toMatchObject({ likesCount: 2, dislikesCount: 1 });
    expect(applyReactionChange(pin, { previous: 'dislike', next: 'like' })).toMatchObject({ likesCount: 4, dislikesCount: 0 });
  });
  it('never goes below zero', () => {
    expect(applyReactionChange({ ...pin, likesCount: 0 } as Pin, { previous: 'like', next: null }).likesCount).toBe(0);
  });
});

describe('Wikimedia photo sizes', () => {
  const url = 'https://commons.wikimedia.org/wiki/Special:FilePath/Caf%C3%A9_Munding.jpg?width=1280';
  it('asks for a standard width that fits the box', () => {
    expect(imgListThumb(url)).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Caf%C3%A9_Munding.jpg?width=120');
    expect(imgCard(url)).toContain('width=500');
    expect(imgPopup(url)).toContain('width=960');
  });
  it('leaves other hosts alone', () => {
    expect(imgListThumb('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
  });
});

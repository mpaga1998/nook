import { describe, expect, it, vi } from 'vitest';

const { asked } = vi.hoisted(() => ({ asked: [] as { categories: string[]; limit: number }[] }));
vi.mock('../../api/lib/log.js', () => ({ logger: { warn: vi.fn() } }));
vi.mock('../../api/lib/supabaseServer.js', () => ({
  initSupabase: () => {
    let categories: string[] = [];
    const query = {
      from: () => query, select: () => query, eq: () => query, gte: () => query, lte: () => query, order: () => query,
      in: (_: string, c: string[]) => { categories = c; return query; },
      limit: async (limit: number) => {
        asked.push({ categories, limit });
        return { data: [{ id: categories[0], title: `A ${categories[0]}`, category: categories[0], lat: 1, lng: 1, profiles: null }], error: null };
      },
    };
    return query;
  },
}));

import { fetchCommunityPins } from '../../api/lib/communityPins.js';

describe('fetchCommunityPins', () => {
  it('always brings places to eat, whatever the interests', async () => {
    const { pins } = await fetchCommunityPins(new Map([['Lisbon, Portugal', { lat: 1, lng: 1 }]]), ['Beach']);
    expect(asked).toEqual([{ categories: ['food', 'cafe'], limit: 12 }, { categories: ['beach'], limit: 12 }]);
    expect(pins.map((p) => [p.name, p.location])).toEqual([['A food', 'Lisbon'], ['A beach', 'Lisbon']]);
  });
});

import { describe, expect, it } from 'vitest';
import { matchPins, pinsInView } from '../../src/features/map/pinSearch';
import type { Pin } from '../../src/features/pins/pinTypes';

function pin(id: string, title: string, lat: number, lng: number, bookmarkCount = 0): Pin {
  return {
    id, title, description: '', category: 'sight', lat, lng,
    createdByLabel: 'x', createdByType: 'traveler', createdById: 'u', createdByAge: null,
    createdByHandle: null, likesCount: 0, dislikesCount: 0, bookmarkCount,
    reportCount: 0, commentCount: 0, createdAt: '2026-12-05T00:00:00Z',
  };
}

const pins = [
  pin('1', 'Miradouro da Graça', 38.716, -9.131, 2),
  pin('2', 'Miradouro de Santa Luzia', 38.711, -9.130, 5),
  pin('3', 'Time Out Market', 38.707, -9.146),
  pin('4', 'Berghain', 52.511, 13.443, 9),
];

describe('matchPins', () => {
  it('ranks title prefix matches first, then by saves', () => {
    expect(matchPins(pins, 'mira').map((p) => p.id)).toEqual(['2', '1']);
    expect(matchPins(pins, 'market').map((p) => p.id)).toEqual(['3']);
  });
  it('needs at least two characters', () => {
    expect(matchPins(pins, 'm')).toEqual([]);
  });
});

describe('pinsInView', () => {
  it('keeps pins inside the bounds, most saved first', () => {
    const lisbon = { west: -9.2, south: 38.68, east: -9.1, north: 38.75 };
    expect(pinsInView(pins, lisbon).map((p) => p.id)).toEqual(['2', '1', '3']);
    expect(pinsInView(pins, null)).toEqual([]);
  });
});

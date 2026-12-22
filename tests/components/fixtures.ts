import type { Pin } from '../../src/features/pins/pinTypes';
import type { SavedPlace } from '../../src/features/savedPlaces/savedPlacesApi';

export function makePin(overrides: Partial<Pin> = {}): Pin {
  return {
    id: 'pin-1',
    title: 'Café Central',
    description: 'Best cortado in town',
    category: 'food',
    lat: 41.39,
    lng: 2.17,
    createdByLabel: 'maria',
    createdByType: 'traveler',
    createdById: 'user-author',
    createdByAge: 27,
    createdByHandle: 'maria',
    likesCount: 4,
    dislikesCount: 1,
    bookmarkCount: 2,
    reportCount: 0,
    commentCount: 0,
    tips: [],
    imageUrls: [],
    createdAt: '2026-11-01T10:00:00Z',
    sourceUrl: null,
    sourceAuthor: null,
    sourcePlatform: null,
    ...overrides,
  };
}

export function makeSavedPlace(overrides: Partial<SavedPlace> = {}): SavedPlace {
  return {
    id: 'place-1',
    userId: 'user-viewer',
    pinId: null,
    title: 'Pastéis de Belém',
    note: 'best custard tarts',
    category: 'food',
    lat: 38.69,
    lng: -9.2,
    city: 'Lisbon',
    country: null,
    source: 'tiktok',
    sourceUrl: 'https://www.tiktok.com/@ana/video/123',
    sourceAuthor: 'ana',
    visited: false,
    createdAt: '2026-12-01T10:00:00Z',
    listId: null,
    ...overrides,
  };
}

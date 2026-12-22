import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeSavedPlace } from '../components/fixtures';

const m = vi.hoisted(() => ({
  createPin: vi.fn(),
  uploadPinImage: vi.fn(),
  updateSavedPlace: vi.fn(),
  checkContent: vi.fn(),
}));
vi.mock('../../src/features/pins/pinApi', () => ({ createPin: m.createPin, uploadPinImage: m.uploadPinImage }));
vi.mock('../../src/features/savedPlaces/savedPlacesApi', () => ({ updateSavedPlace: m.updateSavedPlace }));
vi.mock('../../src/lib/moderation', () => ({ checkContent: m.checkContent }));
vi.mock('../../src/lib/analytics', () => ({ track: vi.fn() }));

import {
  canPublish, creditLine, draftFor, isPublished, publishPlace, PublishRejectedError,
} from '../../src/features/savedPlaces/publishPlaces';
import { toSavedPlaceInput } from '../../src/features/import/importedPlaces';

beforeEach(() => {
  vi.resetAllMocks();
  m.checkContent.mockResolvedValue(null);
  m.createPin.mockResolvedValue('pin-7');
});

describe('publishPlace', () => {
  it('publishes the edited text with the source credited, and links the place to the pin', async () => {
    const place = makeSavedPlace();
    const id = await publishPlace(place, { ...draftFor(place), title: ' Belém tarts ', category: 'cafe' });
    expect(id).toBe('pin-7');
    expect(m.createPin).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Belém tarts', description: 'best custard tarts', category: 'cafe', lat: 38.69, lng: -9.2,
      sourceUrl: place.sourceUrl, sourceAuthor: 'ana', sourcePlatform: 'tiktok',
    }));
    expect(m.updateSavedPlace).toHaveBeenCalledWith('place-1', { pinId: 'pin-7' });
  });

  it('publishes nothing when moderation rejects the text', async () => {
    m.checkContent.mockResolvedValue('Please revise.');
    const place = makeSavedPlace();
    await expect(publishPlace(place, draftFor(place))).rejects.toThrow(PublishRejectedError);
    expect(m.createPin).not.toHaveBeenCalled();
  });

  it('still succeeds when only the link back fails, so nobody retries into a second pin', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    m.updateSavedPlace.mockRejectedValue(new Error('offline'));
    const place = makeSavedPlace();
    await expect(publishPlace(place, draftFor(place))).resolves.toBe('pin-7');
  });

  it('sends no platform for a place added by hand', async () => {
    const place = makeSavedPlace({ source: 'manual', sourceUrl: null, sourceAuthor: null });
    await publishPlace(place, draftFor(place));
    expect(m.createPin.mock.calls[0][0].sourcePlatform).toBeUndefined();
    expect(creditLine(place)).toBeNull();
  });
});

describe('who can publish what', () => {
  it('offers own places once, and never someone else\'s pin', () => {
    expect(canPublish(makeSavedPlace())).toBe(true);
    const done = makeSavedPlace({ pinId: 'pin-7' });
    expect([canPublish(done), isPublished(done)]).toEqual([false, true]);
    for (const pinId of ['pin-1', null]) {
      const saved = makeSavedPlace({ source: 'community_pin', pinId });
      expect([canPublish(saved), isPublished(saved)]).toEqual([false, false]);
    }
  });
});

describe('toSavedPlaceInput', () => {
  const candidate = { name: 'Yes! Hostel', lat: 1, lng: 2, type: 'accommodation', context: ' cheap dorms ', confidence: 'high' } as const;
  it('keeps the post line as the note and uses pin categories', () => {
    expect(toSavedPlaceInput(candidate, { sourceUrl: 'https://x.test', author: 'ana' }, 'pinterest'))
      .toMatchObject({ category: 'stay', note: 'cheap dorms', source: 'pinterest', sourceAuthor: 'ana' });
  });
  it('stores a screenshot from an unknown app as manual', () => {
    expect(toSavedPlaceInput(candidate, { sourceUrl: '' }, 'screenshot'))
      .toMatchObject({ source: 'manual', sourceUrl: undefined });
  });
});

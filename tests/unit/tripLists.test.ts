import { describe, it, expect } from 'vitest';
import { cleanListName, mainCity, MAX_LIST_NAME } from '../../src/features/savedPlaces/tripListsApi';

describe('cleanListName', () => {
  it('trims and collapses spaces', () => {
    expect(cleanListName('  Lisbon,   March ')).toBe('Lisbon, March');
  });
  it('rejects empty names', () => {
    expect(cleanListName('   ')).toBeNull();
  });
  it('caps the length', () => {
    expect(cleanListName('x'.repeat(100))).toHaveLength(MAX_LIST_NAME);
  });
});

describe('mainCity', () => {
  it('picks the city most places share', () => {
    expect(mainCity([{ city: 'Lisbon' }, { city: 'Sintra' }, { city: 'Lisbon' }, { city: null }])).toBe('Lisbon');
  });
  it('is null when no place has a city', () => {
    expect(mainCity([{ city: null }, {}])).toBeNull();
  });
});

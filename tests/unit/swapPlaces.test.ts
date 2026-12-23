import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ answer: vi.fn(), pins: vi.fn(), inTown: vi.fn(), search: vi.fn(), find: vi.fn() }));
vi.mock('../../api/lib/llm.js', () => ({ streamCompletion: m.answer }));
vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../api/lib/communityPins.js', () => ({ queryPinsNear: m.pins }));
vi.mock('../../api/lib/geocodeCity.js', () => ({ geocodeCity: async () => ({ lat: 38.72, lng: -9.14 }), townsNamed: async () => [] }));
vi.mock('../../api/lib/placeSearch.js', () => ({ isInTown: m.inTown, searchPlace: m.search, findInTown: m.find }));

import { parseSwap, swapOptions } from '../../api/lib/swapPlaces.js';
import type { SwapRequest } from '../../api/lib/tripEdit.js';

const BODY = {
  trip: { arrival: { location: 'Lisbon, Portugal', date: '2027-05-01' }, departure: { location: 'Lisbon, Portugal', date: '2027-05-03' }, notes: 'secret' },
  town: 'Lisbon', name: 'Tasca A', date: '2027-05-02', time: '13:30', meal: 'lunch', near: ['Graça'], used: ['Tasca A', 'Time Out Market'], currency: 'EUR',
};
const request = (more = {}) => parseSwap({ ...BODY, ...more }) as SwapRequest;
const pin = (name: string, more = {}) => ({ id: `id-${name}`, name, category: 'food', location: '', lat: 38.72, lng: -9.14, ...more });
const says = (...names: string[]) => m.answer.mockImplementation(async function* () {
  yield JSON.stringify({ places: names.map((name) => ({ name, kind: 'meal', why: 'good soup', price: 9 })) });
});

beforeEach(() => {
  vi.clearAllMocks();
  m.pins.mockResolvedValue([]);
  m.inTown.mockResolvedValue(true);
  m.search.mockResolvedValue(null);
  m.find.mockResolvedValue(null);
});

describe('parseSwap', () => {
  it('keeps only what the question needs', () => {
    expect(request().trip).not.toHaveProperty('notes');
    expect(request()).toMatchObject({ meal: 'lunch', kind: undefined, town: 'Lisbon' });
  });
  it.each([
    [null], [{}], [{ ...BODY, trip: {} }], [{ ...BODY, trip: { arrival: { location: 5 }, departure: 7 } }], [{ ...BODY, town: '' }], [{ ...BODY, time: 'noon' }],
  ])('refuses %j', (body) => expect(parseSwap(body)).toHaveProperty('error'));
  it('works on a trip of one day', () => {
    const { arrival } = BODY.trip;
    expect(parseSwap({ ...BODY, trip: { arrival, departure: arrival } })).not.toHaveProperty('error');
  });
});

describe('swapOptions', () => {
  it('gives pins near the town and ideas, never a place that is in the trip', async () => {
    m.pins.mockResolvedValue([pin('Time Out Market'), pin('Zé da Mouraria'), pin('Far Away', { lat: 38.9 }), pin('O Velho Eurico')]);
    says('Tasca A', 'Zé da Mouraria', 'Cervejaria Ramiro', 'Das Flores');
    const r = await swapOptions(request());
    expect(r.pins.map((p) => p.name)).toEqual(['Zé da Mouraria', 'O Velho Eurico']);
    expect(r.ideas.map((p) => p.name)).toEqual(['Cervejaria Ramiro', 'Das Flores']);
    expect(r.ideas[0]).toMatchObject({ why: 'good soup', price: 9, kind: undefined });
  });

  it('knows a place by a longer or shorter name', async () => {
    m.pins.mockResolvedValue([pin('Pizzeria Spontini')]);
    says('Panzerotti Luini', 'Spontini', 'Piz');
    const r = await swapOptions(request({ name: 'Luini', used: [] }));
    expect(r.pins.map((p) => p.name)).toEqual(['Pizzeria Spontini']);
    expect(r.ideas.map((p) => p.name)).toEqual(['Piz']);
  });

  it('offers only pins close to what is around that moment', async () => {
    says();
    m.pins.mockResolvedValue([pin('Across The River', { lat: 38.68 }), pin('Round The Corner', { lat: 38.721 })]);
    m.search.mockImplementation(async (name: string) => (name === 'Graça' ? { lat: 38.72, lng: -9.13 } : null));
    expect((await swapOptions(request())).pins.map((p) => p.name)).toEqual(['Round The Corner']);
  });

  it('looks less far for a meal than for a sight', async () => {
    says();
    m.pins.mockResolvedValue([pin('Two Kilometres Up', { lat: 38.738 })]);
    m.search.mockResolvedValue({ lat: 38.72, lng: -9.14 });
    expect((await swapOptions(request())).pins).toEqual([]);
    expect((await swapOptions(request({ meal: undefined, kind: 'sight' }))).pins).toHaveLength(1);
  });

  it('leaves out ideas that nobody can find', async () => {
    says('Zzyzx Qwertz Palace', 'Cervejaria Ramiro');
    m.inTown.mockImplementation(async (name: string) => !name.includes('Qwertz'));
    expect((await swapOptions(request())).ideas.map((p) => p.name)).toEqual(['Cervejaria Ramiro']);
  });

  it('leaves out ideas in another part of town, unless too few are left', async () => {
    says('Far One', 'Cervejaria Ramiro', 'Das Flores', 'Far Two');
    m.search.mockResolvedValue({ lat: 38.72, lng: -9.14 });
    m.find.mockImplementation(async (name: string) => ({ lat: name.startsWith('Far') ? 38.76 : 38.721, lng: -9.14 }));
    expect((await swapOptions(request())).ideas.map((p) => p.name)).toEqual(['Cervejaria Ramiro', 'Das Flores']);
    says('Far One', 'Cervejaria Ramiro', 'Far Two');
    expect((await swapOptions(request())).ideas.map((p) => p.name)).toEqual(['Cervejaria Ramiro', 'Far One']);
  });

  it('lets the model choose from the pins when there is a wish', async () => {
    m.pins.mockResolvedValue([pin('Ao 26')]);
    says('Ao 26', 'Jardim das Cerejas');
    const r = await swapOptions(request({ wish: 'vegan' }));
    expect(r.pins).toEqual([]);
    expect(r.ideas[0]).toMatchObject({ name: 'Ao 26', pinId: 'id-Ao 26' });
    const prompt = m.answer.mock.calls[0][0][1].content;
    expect(prompt).toContain('"vegan"');
    expect(prompt).toContain('Ao 26');
  });

  it('still gives the pins when the model fails, and an error when there is nothing', async () => {
    m.answer.mockImplementation(() => { throw new Error('down'); });
    m.pins.mockResolvedValue([pin('Ao 26')]);
    expect((await swapOptions(request())).pins).toHaveLength(1);
    m.pins.mockResolvedValue([]);
    await expect(swapOptions(request())).rejects.toThrow('down');
  });
});

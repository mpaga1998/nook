import { beforeEach, describe, expect, it, vi } from 'vitest';

const { streamCompletion } = vi.hoisted(() => ({ streamCompletion: vi.fn() }));
vi.mock('../../api/lib/llm.js', () => ({ streamCompletion }));
vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { generateItinerary } from '../../api/lib/openai.js';
import type { CommunityPin } from '../../api/lib/communityPins.js';
import { daySection, splitItinerary } from '../../src/features/itinerary/itinerarySections.js';

const INPUT = {
  arrival: { date: '2027-05-01', location: 'Lisbon, Portugal' },
  departure: { date: '2027-05-03', location: 'Lisbon, Portugal' },
};
const stop = (name: string, more = {}) => ({
  type: 'stop', time: '10:00', lead: '', name, town: 'Lisbon', kind: 'sight', why: 'an amazing view', minutes: 60, price: 0, dontMiss: false, ...more,
});
const leave = stop('Oriente', { time: '15:00', lead: 'Depart from', kind: 'hub' });
/** Day 3 is the last one, so it ends at the station. */
const day = (n: number, ...items: object[]) => ({
  day: n, title: `Theme ${n}`, sleepIn: 'Lisbon', warning: '', items: [...(items.length > 0 ? items : [stop(`Place ${n}`)]), ...(n === 3 ? [leave] : [])],
});
const trip = (...days: object[]) => JSON.stringify({ title: 'Lisbon slowly', summary: 'Three days.', days, tips: ['a', 'b', '', 'c', 'd', 'e'] });

/** Each reply answers one call, in small pieces. */
function replies(...texts: string[]) {
  for (const text of texts) {
    streamCompletion.mockImplementationOnce(async function* () {
      for (let i = 0; i < text.length; i += 20) yield text.slice(i, i + 20);
    });
  }
}
const daysIn = (markdown: string) => splitItinerary(markdown).sections.map((s) => s.day);

beforeEach(() => streamCompletion.mockReset());

describe('generateItinerary', () => {
  it('writes each day as soon as it is finished', async () => {
    replies(trip(day(1), day(2), day(3)));
    const pieces: string[] = [];
    const r = await generateItinerary(INPUT, { onToken: (t) => pieces.push(t) });
    expect(pieces).toHaveLength(5);
    expect(pieces.join('')).toBe(r.markdown);
    expect(r.markdown).toMatch(/^# Lisbon slowly \(May 1 – May 3\)\n\nThree days\.\n\n## Day 1 — Saturday, May 1 · Theme 1/);
    expect(daysIn(r.markdown)).toEqual([1, 2, 3, null]);
    expect(r.plan.tips).toEqual(['a', 'b', 'c', 'd']);
    expect(r).toMatchObject({ retriedDays: [], failedDays: [] });
    expect(r.markdown).toContain('a great view');
  });

  it('asks once more for a bad day, and puts it in its place', async () => {
    replies(trip(day(1), day(2, stop('Lost place', { town: '' })), day(3)), JSON.stringify({ days: [day(2, stop('Found place'))] }));
    const r = await generateItinerary(INPUT);
    expect(r.plan.days.map((d) => d.day)).toEqual([1, 2, 3]);
    expect(r.retriedDays).toEqual([2]);
    expect(r.markdown).toContain('Found place');
    const prompt = streamCompletion.mock.calls[1][0][1].content;
    expect(prompt).toContain('WRITE DAY 2 ONLY');
    expect(prompt).toContain('Lost place needs its town');
    expect(prompt).toContain('Place 1');
  });

  it.each([
    ['is wrong again', () => replies(JSON.stringify({ days: [{}] }), JSON.stringify({ days: [{}] }))],
    ['fails', () => { for (let i = 0; i < 2; i++) streamCompletion.mockImplementationOnce(() => { throw new Error('down'); }); }],
  ])('keeps the other days when every try %s', async (_, second) => {
    replies(trip(day(1), day(2, { type: 'nonsense' }), day(3)));
    second();
    const r = await generateItinerary(INPUT);
    expect(r.failedDays).toEqual([2]);
    expect(r.plan.days.map((d) => d.items.length)).toEqual([1, 0, 2]);
    expect(daysIn(r.markdown)).toEqual([1, 2, 3, null]);
    expect(r.markdown).toContain('Tap "New plan for this day"');
  });

  it('asks for the days a cut-off answer is missing', async () => {
    const full = trip(day(1), day(2), day(3));
    replies(full.slice(0, full.indexOf('"Theme 2"')), JSON.stringify({ days: [day(2)] }), JSON.stringify({ days: [day(3)] }));
    const r = await generateItinerary(INPUT);
    expect(r.plan.days.map((d) => d.title)).toEqual(['Theme 1', 'Theme 2', 'Theme 3']);
    expect(r.retriedDays).toEqual([2, 3]);
  });

  it('copes with skipped, repeated and extra days', async () => {
    replies(trip(day(1), day(1), day(3), day(4)), JSON.stringify({ days: [day(2)] }));
    const r = await generateItinerary(INPUT);
    expect(r.plan.days.map((d) => d.title)).toEqual(['Theme 1', 'Theme 2', 'Theme 3']);
  });

  it('stops asking when the whole trip is broken', async () => {
    const long = { ...INPUT, departure: { ...INPUT.departure, date: '2027-05-10' } };
    replies(trip(...Array.from({ length: 10 }, (_, i) => day(i + 1, { type: 'nonsense' }))), ...Array(6).fill('{}'));
    await expect(generateItinerary(long)).rejects.toThrow('could not write this trip');
    expect(streamCompletion).toHaveBeenCalledTimes(7);
  });

  it('sends an impossible day back with what is wrong, and keeps the better version', async () => {
    const early = stop('Museum', { time: '13:00' });
    const train = { type: 'transport', time: '09:00', mode: 'train', from: { name: 'Oriente', town: 'Lisbon' }, to: { name: 'Faro', town: 'Faro' }, minutes: 360, price: 20, note: '' };
    const bad = day(2, train, early, { ...stop('Beach', { town: 'Faro' }), time: '16:00' });
    replies(trip(day(1), { ...bad, sleepIn: 'Faro' }, day(3)), JSON.stringify({ days: [day(2)] }));
    const r = await generateItinerary(INPUT);
    const prompt = streamCompletion.mock.calls[1][0][1].content;
    expect(prompt).toContain('Museum is at 13:00, but the train to Faro only arrives at 15:00');
    expect(prompt).toContain('starts this day in Lisbon');
    expect(prompt).toContain('They end it in Faro');
    expect(prompt).toContain('"name":"Beach"');
    expect(r.plan.days[1].items[0]).toMatchObject({ name: 'Place 2' });
    expect(r).toMatchObject({ retriedDays: [2], unsolved: [] });
  });

  it('moves a late ride to the airport itself, without asking again', async () => {
    const taxi = { type: 'transport', time: '14:00', mode: 'car', from: { name: 'Baixa', town: 'Lisbon' }, to: { name: 'Lisbon Airport', town: 'Lisbon' }, minutes: 30, price: 10, note: '' };
    replies(trip(day(1), day(2), { ...day(3), items: [stop('Place 3'), taxi, { ...leave, name: 'Lisbon Airport' }] }));
    const r = await generateItinerary(INPUT);
    expect(streamCompletion).toHaveBeenCalledTimes(1);
    expect(r.unsolved).toEqual([]);
    const ride = r.plan.days[2].items.find((i) => i.type === 'transport');
    expect(ride?.time).not.toBe('14:00');
  });

  it('tells the traveler what it could not fix', async () => {
    const last = { ...day(3), items: [stop('Place 3'), { ...leave, name: 'Lisbon Airport' }] };
    const again = JSON.stringify({ days: [last] });
    replies(trip(day(1), day(2), last), again, again);
    const r = await generateItinerary(INPUT);
    expect(streamCompletion).toHaveBeenCalledTimes(3);
    expect(r.plan.days[2].warning).toBe("This plan doesn't say how to get to Lisbon Airport. Aim to be there 2 hours before you leave.");
    expect(r.unsolved).toHaveLength(1);
    expect(r.failedDays).toEqual([]);
  });

  it('says which stop the plan left out', async () => {
    replies(trip(day(1), day(2), day(3)));
    const known = new Map([['Lisbon, Portugal', { lat: 38.72, lng: -9.14 }], ['Porto, Portugal', { lat: 41.15, lng: -8.61 }]]);
    const r = await generateItinerary({ ...INPUT, stops: ['Porto, Portugal'] }, { placesContext: { byLocation: [], geocodedCoords: known } });
    expect(r.plan.tips[0]).toBe('This plan leaves out Porto, which you asked for.');
  });

  it('says so when nothing came back', async () => {
    replies('Sorry.');
    await expect(generateItinerary(INPUT)).rejects.toThrow('No content');
  });

  it("keeps one don't-miss, and links nook pins by their exact name", async () => {
    const pins = [{ id: 'pin-1', name: 'Tasca do Chico' }] as CommunityPin[];
    const meal = { type: 'meal', time: '13:00', meal: 'lunch', town: 'Lisbon', pick: { name: 'Other', why: '', price: 9 }, second: { name: 'tasca do chico', why: '', price: 9 } };
    replies(trip(day(1, stop('A', { dontMiss: true }), stop('B', { dontMiss: true })), day(2, stop('C', { dontMiss: true })), day(3, meal)));
    const r = await generateItinerary(INPUT, { communityPinsContext: { pins } });
    expect(r.markdown.match(/Don't-miss/g)).toHaveLength(1);
    expect(r.plan.days[2].items[0]).toMatchObject({ pick: { pinId: undefined }, second: { pinId: 'pin-1' } });
  });

  it('asks again for a place in a launch city that does not exist', async () => {
    vi.stubEnv('MAPBOX_TOKEN', 'token');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"features":[]}')));
    replies(trip(day(1, stop('Zyxwv Palace')), day(2, stop('Torre de Belém')), day(3, stop('Museu do Fado'))), JSON.stringify({ days: [day(1, stop('Castelo de São Jorge'))] }));
    const r = await generateItinerary(INPUT, { placesContext: { byLocation: [], geocodedCoords: new Map([['Lisbon, Portugal', { lat: 38.72, lng: -9.14 }]]) } });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(r.retriedDays).toEqual([1]);
    expect(streamCompletion.mock.calls[1][0][1].content).toContain('"Zyxwv Palace" can\'t be found in Lisbon');
    expect(r.markdown).toContain('Castelo de São Jorge');
    expect(r.unsolved).toEqual([]);
  });

  it('rewrites a single day as its own section', async () => {
    replies(JSON.stringify({ days: [day(2, stop('New place'))] }));
    const r = await generateItinerary(INPUT, { regenerateDay: { day: 2, current: '## Day 2\n- old', otherPlaces: ['Place 1'] } });
    expect(r.markdown).toMatch(/^## Day 2 — Sunday, May 2 · Theme 2\n/);
    expect(daySection(r.markdown, 2)).toContain('New place');
    expect(daysIn(r.markdown)).toEqual([2]);
  });

  it('fails a rewrite that is wrong every time, so the old day stays', async () => {
    replies(...Array(3).fill('{"days":[{}]}'));
    await expect(generateItinerary(INPUT, { regenerateDay: { day: 2, current: 'x', otherPlaces: [] } })).rejects.toThrow('could not write a new day');
  });

  it('repairs a day the traveler changed, without writing it anew', async () => {
    const changed = day(2, stop('Belém', { minutes: 240 }), stop('My own pick', { time: '11:00' }));
    replies(JSON.stringify({ days: [day(2, stop('Belém'), stop('My own pick', { time: '12:00' }))] }));
    const r = await generateItinerary(INPUT, { regenerateDay: { day: 2, current: '', fix: changed, keep: ['My own pick'], otherPlaces: [], startsIn: 'Lisbon', endsIn: 'Lisbon' } });
    expect(streamCompletion).toHaveBeenCalledTimes(1);
    const prompt = streamCompletion.mock.calls[0][0][1].content;
    expect(prompt).toContain('Belém lasts until 14:00');
    expect(prompt).toContain('Keep them in the day, under the same name: My own pick');
    expect(prompt).not.toContain('Make it clearly different');
    expect(r.plan.days[0].items.map((i) => i.type === 'stop' && i.time)).toEqual(['10:00', '12:00']);
  });

  it('asks nothing when the changed day is fine', async () => {
    const r = await generateItinerary(INPUT, { regenerateDay: { day: 2, current: '', fix: day(2), otherPlaces: [] } });
    expect(streamCompletion).not.toHaveBeenCalled();
    expect(r.plan.days).toHaveLength(1);
  });
});

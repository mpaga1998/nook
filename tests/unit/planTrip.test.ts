import { beforeEach, describe, expect, it, vi } from 'vitest';

const { streamCompletion } = vi.hoisted(() => ({ streamCompletion: vi.fn() }));
vi.mock('../../api/lib/llm.js', () => ({ streamCompletion }));
vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { generateItinerary } from '../../api/lib/openai.js';
import type { CommunityPin } from '../../api/lib/communityPins.js';
import { cleanDayReply, splitItinerary } from '../../src/features/itinerary/itinerarySections.js';

const INPUT = {
  arrival: { date: '2027-05-01', location: 'Lisbon, Portugal' },
  departure: { date: '2027-05-03', location: 'Lisbon, Portugal' },
};
const stop = (name: string, more = {}) => ({
  type: 'stop', time: '10:00', lead: '', name, town: 'Lisbon', kind: 'sight', why: 'an amazing view', minutes: 60, price: 0, dontMiss: false, ...more,
});
const day = (n: number, ...items: object[]) => ({ day: n, title: `Theme ${n}`, sleepIn: 'Lisbon', warning: '', items: items.length > 0 ? items : [stop(`Place ${n}`)] });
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
    ['is wrong again', () => replies(JSON.stringify({ days: [{}] }))],
    ['fails', () => streamCompletion.mockImplementationOnce(() => { throw new Error('down'); })],
  ])('keeps the other days when the second try %s', async (_, second) => {
    replies(trip(day(1), day(2, { type: 'nonsense' }), day(3)));
    second();
    const r = await generateItinerary(INPUT);
    expect(r.failedDays).toEqual([2]);
    expect(r.plan.days.map((d) => d.items.length)).toEqual([1, 0, 1]);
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
    replies(trip(...Array.from({ length: 10 }, (_, i) => day(i + 1, { type: 'nonsense' }))), '{}', '{}', '{}');
    await expect(generateItinerary(long)).rejects.toThrow('could not write this trip');
    expect(streamCompletion).toHaveBeenCalledTimes(4);
  });

  it('says so when nothing came back', async () => {
    replies('Sorry.');
    await expect(generateItinerary(INPUT)).rejects.toThrow('No content');
  });

  it("keeps one don't-miss, and links nook pins by their exact name", async () => {
    const pins = [{ id: 'pin-1', name: 'Tasca do Chico' }] as CommunityPin[];
    const meal = { type: 'meal', time: '20:00', meal: 'dinner', town: 'Lisbon', pick: { name: 'Other', why: '', price: 9 }, second: { name: 'tasca do chico', why: '', price: 9 } };
    replies(trip(day(1, stop('A', { dontMiss: true }), stop('B', { dontMiss: true })), day(2, stop('C', { dontMiss: true })), day(3, meal)));
    const r = await generateItinerary(INPUT, { communityPinsContext: { pins } });
    expect(r.markdown.match(/Don't-miss/g)).toHaveLength(1);
    expect(r.plan.days[2].items[0]).toMatchObject({ pick: { pinId: undefined }, second: { pinId: 'pin-1' } });
  });

  it('rewrites a single day as its own section', async () => {
    replies(JSON.stringify({ days: [day(2, stop('New place'))] }));
    const r = await generateItinerary(INPUT, { regenerateDay: { day: 2, current: '## Day 2\n- old', otherPlaces: ['Place 1'] } });
    expect(r.markdown).toMatch(/^## Day 2 — Sunday, May 2 · Theme 2\n/);
    expect(cleanDayReply(r.markdown, 2)).toContain('New place');
    expect(daysIn(r.markdown)).toEqual([2]);
  });

  it('fails a rewrite that is wrong twice, so the old day stays', async () => {
    replies('{"days":[{}]}', '{"days":[{}]}');
    await expect(generateItinerary(INPUT, { regenerateDay: { day: 2, current: 'x', otherPlaces: [] } })).rejects.toThrow('could not write a new day');
  });
});

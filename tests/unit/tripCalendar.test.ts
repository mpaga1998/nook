import { describe, expect, it } from 'vitest';
import type { TripItem, TripPlan } from '../../api/lib/tripPlan';
import { tripCalendar } from '../../src/features/itinerary/tripCalendar';

const plan = (items: TripItem[]): TripPlan => ({
  version: 1, title: 'Lisbon, slowly', summary: '', currency: 'EUR', tips: [],
  days: [{ day: 1, date: '2027-04-30', title: 'x', items }],
});
/** The file with folded lines joined again. */
const lines = (items: TripItem[]) => tripCalendar(plan(items), 'trip1', new Date('2026-12-22T10:00:00Z')).replace(/\r\n /g, '').split('\r\n');
const fields = (items: TripItem[], name: string) => lines(items).filter((l) => l.startsWith(`${name}:`)).map((l) => l.slice(name.length + 1));

describe('tripCalendar', () => {
  it('writes stops, meals and rides, but no hops', () => {
    const items: TripItem[] = [
      { type: 'stop', time: '09:30', lead: 'Arrive at', name: 'Oriente', town: 'Lisbon', kind: 'hub', why: 'Trains; and metro', minutes: 20, price: 0 },
      { type: 'hop', mode: 'metro', minutes: 15 },
      { type: 'meal', time: '12:30', meal: 'lunch', town: 'Lisbon', pick: { name: 'A Provinciana', why: 'Daily plates', price: 9 }, second: { name: 'Zé', why: 'Soup' } },
      { type: 'transport', time: '15:39', mode: 'train', line: 'AP 133', from: { name: 'Oriente', town: 'Lisbon' }, to: { name: 'Campanhã', town: 'Porto' }, minutes: 170, timing: 'estimated' },
    ];
    expect(fields(items, 'SUMMARY')).toEqual(['Arrive at Oriente', 'Lunch at A Provinciana', 'Train AP 133: Oriente to Campanhã']);
    expect(fields(items, 'DTSTART')).toEqual(['20270430T093000', '20270430T123000', '20270430T153900']);
    expect(fields(items, 'DTEND')).toEqual(['20270430T095000', '20270430T133000', '20270430T182900']);
    expect(fields(items, 'DESCRIPTION')).toEqual([
      'Trains\\; and metro\\nFree', 'Daily plates\\nAbout €9\\nOr Zé: Soup', 'Estimated time. Check before you go.',
    ]);
    expect(new Set(fields(items, 'UID')).size).toBe(3);
  });

  it('puts the hours after midnight on the next date, and keeps a real early start', () => {
    const bar = (time: string): TripItem => ({ type: 'stop', time, name: 'Bar', town: 'Lisbon', kind: 'nightlife', why: '', minutes: 60 });
    expect(fields([bar('22:00'), bar('23:30'), bar('00:30'), bar('02:00')], 'DTSTART')).toEqual([
      '20270430T220000', '20270430T233000', '20270501T003000', '20270501T020000',
    ]);
    expect(fields([bar('04:30'), bar('09:00')], 'DTSTART')).toEqual(['20270430T043000', '20270430T090000']);
  });

  it('ends a ride on the clock of the place it reaches, never before it starts', () => {
    const flight = (clockChange: number): TripItem => ({
      type: 'transport', time: '10:00', mode: 'flight', from: { name: 'A', town: 'A' }, to: { name: 'B', town: 'B' }, minutes: 90, timing: 'checked', checkedOn: '2026-12-22', clockChange,
    });
    expect(fields([flight(60)], 'DTEND')).toEqual(['20270430T123000']);
    expect(fields([flight(-120)], 'DTEND')).toEqual(['20270430T100100']);
  });

  it('keeps every line within 75 bytes', () => {
    const file = tripCalendar(plan([{ type: 'stop', time: '09:00', name: 'Miradouro', town: 'Lisbon', kind: 'sight', why: 'Güneş, ışık 🌅 '.repeat(20) }]), 't');
    for (const line of file.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(file.replace(/\r\n /g, '')).toContain('🌅 Güneş\\, ışık');
  });
});

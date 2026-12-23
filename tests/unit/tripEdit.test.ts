import { describe, expect, it } from 'vitest';
import type { HopItem, MealItem, StopItem, TransportItem, TripDay, TripItem, TripPlan } from '../../api/lib/tripPlan';
import type { TripInput } from '../../api/lib/types';
import { canMove, canRemove, canSwap, mergeRepair, moveItem, newTroubles, placesOf, putDay, removeItem, swapItem } from '../../api/lib/tripEdit';

const stop = (time: string, name: string, more: Partial<StopItem> = {}): StopItem => ({ type: 'stop', time, name, town: 'Seville', kind: 'sight', why: '', ...more });
const hop = (minutes: number): HopItem => ({ type: 'hop', mode: 'walk', minutes });
const alcazar = stop('10:00', 'Real Alcázar', { minutes: 120 });
const lunch: MealItem = { type: 'meal', time: '13:30', meal: 'lunch', town: 'Seville', pick: { name: 'Bar Alfalfa', why: 'tapas', price: 12 }, second: { name: 'La Brunilda', why: 'modern', price: 18 } };
const plaza = stop('16:00', 'Plaza de España', { minutes: 60, dontMiss: true });
const bus: TransportItem = { type: 'transport', time: '18:15', mode: 'bus', from: { name: 'Plaza de Armas', town: 'Seville' }, to: { name: 'Lagos bus station', town: 'Lagos' }, minutes: 315, timing: 'checked' };
const day = (items: TripItem[], n = 1): TripDay => ({ day: n, date: `2027-04-1${n}`, title: 'Museums and tapas', sleepIn: 'Lagos', items });
const DAY = day([alcazar, hop(10), lunch, hop(25), plaza, bus]);
const names = (d: TripDay) => d.items.map((i) => (i.type === 'hop' ? i.minutes : i.type === 'meal' ? i.pick.name : i.type === 'stop' ? i.name : i.mode));
const TRIP = { arrival: { location: 'Seville, Spain', date: '2027-04-11' }, departure: { location: 'Lagos, Portugal', date: '2027-04-12' } } as TripInput;
const at = new Map([['Seville', { lat: 37.39, lng: -5.98 }], ['Lagos', { lat: 37.1, lng: -8.67 }]]);
const plan = (d: TripDay): TripPlan => ({ version: 1, title: 'T', summary: '', currency: 'EUR', days: [d, day([stop('10:00', 'Ponta da Piedade', { town: 'Lagos' }), stop('15:00', 'Lagos station', { town: 'Lagos', kind: 'hub' })], 2)], tips: [] });

describe('changing a day', () => {
  it('knows what can be changed', () => {
    expect([alcazar, lunch, bus].map(canMove)).toEqual([true, true, false]);
    expect(canSwap(stop('09:00', 'Airport', { kind: 'hub' }))).toBe(false);
    expect(canRemove(DAY, bus)).toBe(true);
    expect(canRemove(day([hop(5), lunch]), lunch)).toBe(false);
  });

  it('removes an item and keeps the longer way past the gap', () => {
    expect(names(removeItem(DAY, lunch))).toEqual(['Real Alcázar', 25, 'Plaza de España', 'bus']);
    expect(names(removeItem(DAY, plaza))).toEqual(['Real Alcázar', 10, 'Bar Alfalfa', 25, 'bus']);
    expect(names(removeItem(day([alcazar, hop(10), lunch]), lunch))).toEqual(['Real Alcázar']);
  });

  it('moves an item within its place, to another place, and past midnight', () => {
    const later = moveItem(DAY, plaza, '17:30');
    expect(names(later.day)).toEqual(names(DAY));
    expect(later.item.time).toBe('17:30');
    expect(names(moveItem(DAY, plaza, '09:00').day)).toEqual([25, 'Plaza de España', 'Real Alcázar', 10, 'Bar Alfalfa', 25, 'bus']);
    expect(names(moveItem(DAY, alcazar, '01:00').day).at(-1)).toBe('Real Alcázar');
    expect(names(moveItem(day([alcazar, lunch]), lunch, '04:30').day)).toEqual(['Bar Alfalfa', 'Real Alcázar']);
  });

  it('swaps a place, and keeps everything else the same objects', () => {
    const { day: next, item } = swapItem(DAY, lunch, lunch.second!);
    expect(item).toMatchObject({ time: '13:30', pick: { name: 'La Brunilda' }, second: { name: 'Bar Alfalfa' } });
    expect(next.items.filter((i) => !DAY.items.includes(i))).toEqual([item]);
    expect(swapItem(DAY, plaza, { name: 'Triana', why: 'river', pinId: 'p1' }).item).toEqual({ type: 'stop', time: '16:00', town: 'Seville', minutes: 60, kind: 'sight', name: 'Triana', why: 'river', pinId: 'p1', price: undefined });
  });

  it('does not touch a day that has changed since', () => {
    expect(() => removeItem(removeItem(DAY, lunch), lunch)).toThrow('no longer');
  });

  it('lists the places of a trip', () => {
    expect(placesOf(plan(DAY))).toEqual(['Real Alcázar', 'Bar Alfalfa', 'Plaza de España', 'Ponta da Piedade']);
    expect(placesOf(plan(DAY), 1)).toEqual(['Ponta da Piedade']);
  });
});

describe('newTroubles', () => {
  const after = (d: TripDay, before = plan(DAY)) => newTroubles(before, putDay(before, d), 1, TRIP, at);

  it('finds nothing when the change fits', () => {
    expect(after(moveItem(DAY, plaza, '16:30').day)).toEqual([]);
    expect(after(removeItem(DAY, lunch))).toEqual([]);
  });

  it('says what a move runs into', () => {
    expect(after(moveItem(DAY, plaza, '17:30').day)).toEqual(['Plaza de España ends at 18:30, but the bus to Lagos leaves at 18:15.']);
    expect(after(moveItem(DAY, lunch, '11:00').day)).toEqual(['Real Alcázar ends at 12:00, but lunch at Bar Alfalfa starts at 11:00.']);
  });

  it('says when a ride they still need is gone', () => {
    expect(after(removeItem(DAY, bus))).toEqual(["This plan doesn't show how to get from Seville to Lagos. Look that journey up before you go."]);
  });

  it('keeps quiet about what was wrong before', () => {
    const tight = plan(day([alcazar, lunch, stop('17:30', 'Plaza de España', { minutes: 60 }), bus]));
    expect(newTroubles(tight, putDay(tight, removeItem(tight.days[0], lunch)), 1, TRIP, at)).toEqual([]);
  });
});

describe('mergeRepair', () => {
  it('keeps what is the same and says what is new', () => {
    const repaired = day([
      { ...alcazar }, { ...lunch, time: '13:00' }, stop('15:00', 'Casa de Pilatos', { dontMiss: true }),
      { ...plaza, minutes: 45, dontMiss: undefined }, { ...bus, timing: 'estimated' },
    ]);
    const { day: next, changed } = mergeRepair(DAY, repaired);
    expect(next.items[0]).toBe(alcazar);
    expect(next.items[4]).toBe(bus);
    expect(next.items[3]).toEqual({ ...plaza, minutes: 45 });
    expect(changed.map((i) => (i.type === 'hop' ? '' : i.time))).toEqual(['13:00', '15:00']);
    expect(next.items.filter((i) => i.type === 'stop' && i.dontMiss)).toHaveLength(1);
  });
});

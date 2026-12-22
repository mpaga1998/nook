/** A saved trip with one of everything the cards can show. */
import type { TripPlan } from '../../api/lib/tripPlan';

export const PIN_ID = '00000000-0000-4000-8000-00000000a001';

export const PLAN: TripPlan = {
  version: 1, title: 'Berlin to Kraków', summary: 'Courtyards, the canal, then a train east for pierogi.', currency: 'EUR',
  days: [
    {
      day: 1, date: '2027-04-16', title: 'Arrival and Kreuzberg', sleepIn: 'Berlin',
      items: [
        { type: 'stop', time: '10:30', lead: 'Arrive at', name: 'Berlin Brandenburg Airport', town: 'Schönefeld', kind: 'hub', why: 'Airport train to Hauptbahnhof, about 30 min.', price: 4.7 },
        { type: 'hop', mode: 'train', line: 'FEX', minutes: 30 },
        { type: 'meal', time: '13:00', meal: 'lunch', town: 'Berlin', pick: { name: 'Markthalle Neun', why: 'local stalls, open for lunch', price: 12, pinId: PIN_ID }, second: { name: 'Curry 36', why: 'classic currywurst', price: 6 } },
        { type: 'stop', time: '15:00', name: 'Free time by the canal', town: 'Berlin', kind: 'rest', why: 'Take it slowly after the flight.' },
        { type: 'stop', time: '22:00', name: 'SO36', town: 'Berlin', kind: 'nightlife', why: 'Punk club with a long history.', price: 10, minutes: 150 },
      ],
    },
    {
      day: 2, date: '2027-04-17', title: 'Berlin to Kraków', sleepIn: 'Kraków', warning: 'Shops close early on Saturday.',
      items: [
        { type: 'meal', time: '08:30', meal: 'breakfast', town: 'Berlin', pick: { name: 'Father Carpenter', why: 'quiet courtyard, good flat white', price: 9 }, second: { name: 'The Barn', why: 'filter coffee', price: 7 } },
        { type: 'stop', time: '10:00', name: 'Berlin Wall Memorial', town: 'Berlin', kind: 'sight', why: 'The open-air strip shows the wall as it stood.', minutes: 60, price: 0, dontMiss: true, pinId: PIN_ID },
        { type: 'hop', mode: 'tram', line: 'tram M10', minutes: 15 },
        { type: 'transport', time: '12:50', mode: 'train', from: { name: 'Berlin Hauptbahnhof', town: 'Berlin' }, to: { name: 'Kraków Główny', town: 'Kraków' }, minutes: 420, price: 40, timing: 'estimated' },
        { type: 'meal', time: '20:45', meal: 'dinner', town: 'Kraków', pick: { name: 'Milkbar Tomasza', why: 'pierogi, close to the station', price: 8 } },
      ],
    },
    { day: 3, date: '2027-04-18', title: '', items: [] },
  ],
  tips: ['Buy the train ticket a week ahead.', 'Carry some cash in Kraków.'],
};

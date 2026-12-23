/**
 * A trip as a calendar file (iCalendar, RFC 5545), which Apple, Google and
 * Outlook calendars can import. Times carry no time zone on purpose: 09:00 in
 * Tokyo stays 09:00 wherever the traveler's calendar is set.
 */
import type { MealChoice, TransportItem, TripDay, TripItem, TripPlan } from '../../../api/lib/tripPlan';
import { stopDays } from '../../../api/lib/tripRoute';
import { formatPrice, rideName, timetableOf } from '../../../api/lib/tripPlanText';

/** Used when the trip doesn't say how long something takes. */
const DEFAULT_MINUTES = 60;

const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** Lines may be 75 bytes long at most; the rest goes on lines that start with a space. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      out += '\r\n ';
      bytes = 1;
    }
    out += char;
    bytes += size;
  }
  return out;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** "20270502T093000", that many minutes after the day starts. */
function stamp(date: string, minutes: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + minutes * 60_000).toISOString().slice(0, 19).replace(/[-:]/g, '');
}

type TimedItem = Exclude<TripItem, { type: 'hop' }>;

function eventOf(item: TimedItem, currency: string): { title: string; place: string; notes: (string | undefined)[]; minutes?: number; ends?: number } {
  const price = (n?: number) => (n === undefined ? undefined : n === 0 ? 'Free' : `About ${formatPrice(n, currency)}`);
  if (item.type === 'transport') {
    return {
      title: `${rideName(item)}: ${item.from.name} to ${item.to.name}`,
      place: `${item.from.name}, ${item.from.town}`,
      notes: [rideNote(item), item.note, price(item.price)],
      minutes: item.minutes,
      ends: item.clockChange,
    };
  }
  if (item.type === 'meal') {
    const choice = (c: MealChoice) => [c.name, c.why].filter(Boolean).join(': ');
    return {
      title: `${item.meal.charAt(0).toUpperCase()}${item.meal.slice(1)} at ${item.pick.name}`,
      place: `${item.pick.name}, ${item.town}`,
      notes: [item.pick.why, price(item.pick.price), item.second && `Or ${choice(item.second)}`],
    };
  }
  return {
    title: [item.lead, item.name].filter(Boolean).join(' '),
    place: item.kind === 'rest' ? item.town : `${item.name}, ${item.town}`,
    notes: [item.why, price(item.price)],
    minutes: item.minutes,
  };
}

const rideNote = (ride: TransportItem) =>
  ride.timing === 'checked' ? `From the ${timetableOf(ride)}.` : 'Estimated time. Check before you go.';

function dayEvents(day: TripDay, currency: string, uid: string, now: string): string[] {
  let before = 0;
  let late = 0;
  return day.items.filter((i): i is TimedItem => i.type !== 'hop').flatMap((item, n) => {
    const time = minutesOf(item.time);
    // A bar at 00:30 on Friday's list is on Saturday's date.
    if (time < 5 * 60 && before >= 20 * 60) late = 24 * 60;
    before = time + late;
    const { title, place, notes, minutes = DEFAULT_MINUTES, ends = 0 } = eventOf(item, currency);
    const start = time + late;
    return [
      'BEGIN:VEVENT',
      `UID:${uid}-${day.day}-${n}@nook`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(day.date, start)}`,
      // A flight west can land "before" it left, which no calendar accepts.
      `DTEND:${stamp(day.date, start + Math.max(minutes + ends, 1))}`,
      `SUMMARY:${escape(title)}`,
      `LOCATION:${escape(place)}`,
      `DESCRIPTION:${escape(notes.filter(Boolean).join('\n'))}`,
      'END:VEVENT',
    ];
  });
}

/** A stop of a route as one event of whole days, for the calendar's top row. */
function stopEvents(plan: TripPlan, uid: string, now: string): string[] {
  const stops = plan.route?.stops ?? [];
  const whole = (date: string) => date.replace(/-/g, '');
  return stops.flatMap((stop, i) => {
    const { from } = stopDays(stops, i);
    return [
      'BEGIN:VEVENT',
      `UID:${uid}-stop-${i}@nook`,
      `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${whole(plan.days[from - 1].date)}`,
      `DTEND;VALUE=DATE:${whole(plan.days[from - 1 + stop.nights].date)}`,
      `SUMMARY:${escape(stop.town)}`,
      `LOCATION:${escape([stop.town, stop.country].filter(Boolean).join(', '))}`,
      `DESCRIPTION:${escape([stop.intro, stop.picks.map((p) => p.name).join(', ')].filter(Boolean).join('\n'))}`,
      'END:VEVENT',
    ];
  });
}

/** `id` keeps the events the same when the trip is exported again. */
export function tripCalendar(plan: TripPlan, id: string, now = new Date()): string {
  const made = `${now.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//nook//Trip planner//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escape(plan.title)}`,
    ...stopEvents(plan, id, made),
    ...plan.days.flatMap((day) => dayEvents(day, plan.currency, id, made)),
    'END:VCALENDAR',
  ].map((line) => `${fold(line)}\r\n`).join('');
}

export function downloadCalendar(plan: TripPlan, id: string): void {
  const url = URL.createObjectURL(new Blob([tripCalendar(plan, id)], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  // Plain letters only: some systems drop a name with accents altogether.
  const name = plan.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  a.download = `${name.slice(0, 60) || 'trip'}.ics`;
  document.body.append(a);
  a.click();
  a.remove();
  // Safari still reads the file for a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

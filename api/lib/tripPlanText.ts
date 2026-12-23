/**
 * Writes a structured trip as the markdown the app has always shown, saved
 * and shared: one `## Day N` section per day, timed bullets, and
 * `[Name](mapbox:Name|Town)` links that the map and the save button read.
 */
import { stopDays, type RouteRide, type RouteStop } from './tripRoute.js';
import { clockMinutes, type HopItem, type HopMode, type MealChoice, type TransportItem, type TransportMode, type TripDay, type TripItem, type TripPlan } from './tripPlan.js';

const SYMBOLS: Record<string, string> = { EUR: '€', GBP: '£', USD: '$', JPY: '¥', KRW: '₩' };

export function formatPrice(amount: number, currency: string): string {
  const n = amount.toLocaleString('en', Number.isInteger(amount) || amount >= 10 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return SYMBOLS[currency] ? `${SYMBOLS[currency]}${n}` : `${currency} ${n}`;
}

export function formatMinutes(minutes: number): string {
  const total = Math.round(minutes);
  const [h, m] = [Math.floor(total / 60), total % 60];
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "Thursday, April 30" */
export function formatDay(date: string, weekday = true): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC', month: 'long', day: 'numeric', ...(weekday && { weekday: 'long' }),
  });
}

type Costs<T> = Record<'food' | 'transport' | 'activities' | 'total', T>;

/** Per person, from the first choice of each meal. `more` is true where a price is unknown, so the sum is too low. */
export function dayCost(day: TripDay): Costs<number> & { more: Costs<boolean> } {
  const cost = { food: 0, transport: 0, activities: 0 };
  const more = { food: false, transport: false, activities: false };
  for (const i of day.items) {
    if (i.type === 'meal') more.food ||= i.pick.price === undefined;
    if (i.type === 'transport') more.transport ||= i.price === undefined;
    if (i.type === 'stop' && ['sight', 'activity', 'nightlife'].includes(i.kind)) more.activities ||= i.price === undefined;
    if (i.type === 'meal') cost.food += i.pick.price ?? 0;
    if (i.type === 'transport') cost.transport += i.price ?? 0;
    if (i.type === 'stop' && i.kind !== 'stay') cost[i.kind === 'hub' ? 'transport' : 'activities'] += i.price ?? 0;
  }
  return {
    ...cost, total: cost.food + cost.transport + cost.activities,
    more: { ...more, total: more.food || more.transport || more.activities },
  };
}

/** "€22 or more" when a price is missing, and nothing when none is known. */
export function formatCost(amount: number, more: boolean, currency: string, about: string): string | undefined {
  if (more) return amount === 0 ? undefined : `${formatPrice(amount, currency)} or more`;
  return `${amount === 0 ? '' : about}${formatPrice(amount, currency)}`;
}

export const TRANSPORT_NAMES: Record<TransportMode, string> = { train: 'Train', bus: 'Bus', flight: 'Flight', ferry: 'Ferry', car: 'Drive' };
const HOPS: Record<HopMode, string> = {
  walk: 'Walk', metro: 'Metro', tram: 'Tram', bus: 'Bus', train: 'Train', taxi: 'Taxi', boat: 'Boat', bike: 'Bike',
};

/** Characters that would end the link early become harmless. */
function link(name: string, town: string): string {
  const label = name.replace(/[[\]]/g, '');
  const venue = encodeURIComponent(name).replace(/\(/g, '%28').replace(/\)/g, '%29');
  return `[${label}](mapbox:${venue}|${town.replace(/[[\]()|]/g, '')})`;
}

const join = (parts: (string | undefined)[], by: string) => parts.filter(Boolean).join(by);

/** "Tram M10", or "Walk" */
export function hopName({ mode, line }: HopItem): string {
  return line && line.toLowerCase().includes(mode) ? line : join([HOPS[mode], line], ' ');
}

/** "Train EC 43" */
export const rideName = ({ mode, line }: TransportItem) => join([TRANSPORT_NAMES[mode], line], ' ');

/** "11:55", where they arrive */
export function arrivalOf(ride: TransportItem): string | undefined {
  const minutes = clockMinutes(ride);
  if (minutes === undefined) return undefined;
  const at = (Number(ride.time.slice(0, 2)) * 60 + Number(ride.time.slice(3)) + minutes + 24 * 60) % (24 * 60);
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(Math.round(at % 60)).padStart(2, '0')}`;
}

/** "timetable of December 22" */
export const timetableOf = ({ checkedOn }: TransportItem) => (checkedOn ? `timetable of ${formatDay(checkedOn, false)}` : 'timetable checked');

function itemMarkdown(item: TripItem, currency: string): string {
  const price = (n: number | undefined) => (n === undefined ? undefined : n === 0 ? 'free' : `~${formatPrice(n, currency)}`);
  switch (item.type) {
    case 'hop':
      return `- ${hopName(item)}, ${formatMinutes(item.minutes)}`;
    case 'transport':
      return `- **${item.time}** ${rideName(item)} from ${link(item.from.name, item.from.town)} to ${link(item.to.name, item.to.town)}, ${
        join([
          item.minutes === undefined ? undefined : formatMinutes(item.minutes),
          item.timing === 'checked' ? `arrives ${arrivalOf(item)}` : undefined,
          price(item.price),
          item.timing === 'estimated' ? 'estimated time' : timetableOf(item),
        ], ', ')}${item.note ? ` — ${item.note}` : ''}`;
    case 'meal': {
      const choice = (c: MealChoice) => `${link(c.name, item.town)}${
        ((facts) => (facts ? ` (${facts})` : ''))(join([price(c.price), c.why, c.pinId && 'nook pin'], ', '))}`;
      const meal = item.meal[0].toUpperCase() + item.meal.slice(1);
      return `- **${item.time}** ${meal}: ${choice(item.pick)}${item.second ? ` or ${choice(item.second)}` : ''}`;
    }
    case 'stop': {
      const name = item.kind === 'rest' ? item.name : link(item.name, item.town);
      const facts = join([
        item.minutes === undefined ? undefined : formatMinutes(item.minutes),
        item.kind === 'rest' ? undefined : price(item.price),
        item.pinId && 'nook pin',
      ], ', ');
      const after = join([item.why, facts && `(${facts})`], ' ');
      return `- **${item.time}** ${join([item.dontMiss && "🌟 Don't-miss:", item.lead, name].map((p) => p || undefined), ' ')}${after ? ` — ${after}` : ''}`;
    }
  }
}

export function introMarkdown(title: string, summary: string, from: string, to: string): string {
  return `# ${title} (${formatDay(from, false)} – ${formatDay(to, false)})\n${summary ? `\n${summary}\n` : ''}`;
}

const heading = (day: number, date: string, title?: string) => `## Day ${day} — ${formatDay(date)}${title ? ` · ${title}` : ''}`;

export function dayMarkdown(day: TripDay, currency: string): string {
  if (day.items.length === 0) return failedDayMarkdown(day.day, day.date);
  const cost = dayCost(day);
  const cell = (what: keyof Costs<number>) => formatCost(cost[what], cost.more[what], currency, '~') ?? 'unknown';
  return [
    heading(day.day, day.date, day.title),
    '',
    ...(day.warning ? [`> ⚠️ ${day.warning}`, ''] : []),
    ...day.items.map((i) => itemMarkdown(i, currency)),
    '',
    '| Food | Transport | Activities | Day total |',
    '|------|-----------|-----------|-----------|',
    `| ${cell('food')} | ${cell('transport')} | ${cell('activities')} | **${cell('total')}** |`,
    '',
  ].join('\n');
}

/** Stands in for a day the planner couldn't get right, right above the button that writes it again. */
function failedDayMarkdown(day: number, date: string): string {
  return `${heading(day, date)}\n\nThis day didn't come through. Tap "New plan for this day" to try again.\n`;
}

export function tipsMarkdown(tips: string[]): string {
  return `## Smart tips\n\n${tips.map((t) => `- ${t}`).join('\n')}\n`;
}

/** "Flight to Tuxtla, 1 h 40 min, then bus to San Cristóbal, 1 h 30 min" */
export const ridesText = (rides: RouteRide[]) => rides.map((r, i) => {
  const name = TRANSPORT_NAMES[r.mode];
  return `${i === 0 ? name : `then ${name.toLowerCase()}`} to ${r.to}${r.minutes === undefined ? '' : `, ${formatMinutes(r.minutes)}`}`;
}).join(', ');

export const nightsText = (nights: number) => `${nights} ${nights === 1 ? 'night' : 'nights'}`;

/** The heading is what the map reads the stop's number from, see itineraryPlaces.ts. */
function stopMarkdown(plan: TripPlan, stop: RouteStop, index: number): string {
  const { from, to } = stopDays(plan.route!.stops, index);
  const days = plan.days.slice(from - 1, to);
  const price = (n: number | undefined) => (n === undefined ? undefined : n === 0 ? 'free' : `~${formatPrice(n, plan.currency)}`);
  const facts = (...parts: (string | undefined)[]) => ((all) => (all ? ` (${all})` : ''))(join(parts, ', '));
  return [
    `## Stop ${index + 1} — ${stop.town} · ${days[0] ? `${formatDay(days[0].date, false)}, ` : ''}${nightsText(stop.nights)}`,
    '',
    ...(stop.rides.length > 0 ? [`Getting there: ${ridesText(stop.rides)}.${stop.rideNote ? ` ${stop.rideNote}` : ''}`, ''] : []),
    ...(stop.intro ? [stop.intro, ''] : []),
    ...(stop.best ? [`**${stop.best.title}.** ${stop.best.why}`, ''] : []),
    ...stop.picks.map((p) => `- ${link(p.name, p.town)}${p.why && ` — ${p.why}`}${facts(p.when, p.minutes === undefined ? undefined : formatMinutes(p.minutes), price(p.price), p.pinId && 'nook pin')}`),
    '',
    ...(stop.food.length > 0 ? ['Where to eat:', '', ...stop.food.map((f) => `- ${link(f.name, stop.town)}${facts(price(f.price), f.why, f.pinId && 'nook pin')}`), ''] : []),
    ...days.filter((d) => d.items.length > 0).flatMap((d) => [
      `### ${formatDay(d.date)}${d.title ? ` · ${d.title}` : ''}`, '', ...(d.warning ? [`> ⚠️ ${d.warning}`, ''] : []), ...d.items.map((i) => itemMarkdown(i, plan.currency)), '',
    ]),
  ].join('\n');
}

/** The whole trip, or as much of it as there is so far. */
export function planMarkdown(plan: TripPlan): string {
  if (plan.days.length === 0) return '';
  return [
    introMarkdown(plan.title, plan.summary, plan.days[0].date, plan.days[plan.days.length - 1].date),
    ...(plan.route
      ? [
        ...plan.route.stops.map((s, i) => stopMarkdown(plan, s, i)),
        ...(plan.route.book.length > 0 ? [`## Book these first\n\n${plan.route.book.map((t) => `- **${t.what}** ${t.why}`).join('\n')}\n`] : []),
      ]
      : plan.days.map((d) => dayMarkdown(d, plan.currency))),
    ...(plan.tips.length > 0 ? [tipsMarkdown(plan.tips)] : []),
  ].join('\n');
}

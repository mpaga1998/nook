/**
 * Writes a structured trip as the markdown the app has always shown, saved
 * and shared: one `## Day N` section per day, timed bullets, and
 * `[Name](mapbox:Name|Town)` links that the map and the save button read.
 */
import type { HopMode, MealChoice, TransportMode, TripDay, TripItem } from './tripPlan.js';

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

/** Per person, from the first choice of each meal. Unknown prices count as nothing. */
export function dayCost(day: TripDay): { food: number; transport: number; activities: number; total: number } {
  const cost = { food: 0, transport: 0, activities: 0 };
  for (const i of day.items) {
    if (i.type === 'meal') cost.food += i.pick.price ?? 0;
    if (i.type === 'transport') cost.transport += i.price ?? 0;
    if (i.type === 'stop' && i.kind !== 'stay') cost[i.kind === 'hub' ? 'transport' : 'activities'] += i.price ?? 0;
  }
  return { ...cost, total: cost.food + cost.transport + cost.activities };
}

const TRANSPORT: Record<TransportMode, string> = { train: 'Train', bus: 'Bus', flight: 'Flight', ferry: 'Ferry', car: 'Drive' };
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

function itemMarkdown(item: TripItem, currency: string): string {
  const price = (n: number | undefined) => (n === undefined ? undefined : n === 0 ? 'free' : `~${formatPrice(n, currency)}`);
  switch (item.type) {
    case 'hop': {
      const line = item.line && item.line.toLowerCase().includes(item.mode) ? item.line : join([HOPS[item.mode], item.line], ' ');
      return `- ${line}, ${formatMinutes(item.minutes)}`;
    }
    case 'transport':
      return `- **${item.time}** ${TRANSPORT[item.mode]} from ${link(item.from.name, item.from.town)} to ${link(item.to.name, item.to.town)}, ${
        join([
          item.minutes === undefined ? undefined : formatMinutes(item.minutes),
          price(item.price),
          item.timing === 'estimated' ? 'estimated time' : 'timetable checked',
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
  const cost = dayCost(day);
  const cells = [cost.food, cost.transport, cost.activities].map((n) => (n === 0 ? formatPrice(0, currency) : `~${formatPrice(n, currency)}`));
  return [
    heading(day.day, day.date, day.title),
    '',
    ...(day.warning ? [`> ⚠️ ${day.warning}`, ''] : []),
    ...day.items.map((i) => itemMarkdown(i, currency)),
    '',
    '| Food | Transport | Activities | Day total |',
    '|------|-----------|-----------|-----------|',
    `| ${cells.join(' | ')} | **~${formatPrice(cost.total, currency)}** |`,
    '',
  ].join('\n');
}

/** Stands in for a day the planner couldn't get right, right above the button that writes it again. */
export function failedDayMarkdown(day: number, date: string): string {
  return `${heading(day, date)}\n\nThis day didn't come through. Tap "New plan for this day" to try again.\n`;
}

export function tipsMarkdown(tips: string[]): string {
  return `## Smart tips\n\n${tips.map((t) => `- ${t}`).join('\n')}\n`;
}

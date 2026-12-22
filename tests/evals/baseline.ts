/**
 * Planner baseline dump.
 *
 * Runs a few hard trips through the same steps as api/itinerary.ts (places,
 * nook pins, weather, practical and budget context, then the model) and writes
 * each itinerary to a folder, so a person can check it for real-world mistakes:
 * wrong train times, places in the wrong city, days that zigzag. The rubric in
 * rubric.ts checks format only; this is the raw material for checking facts.
 *
 * Usage: npm run eval:baseline -- [--out <folder>] [--id <prefix>]
 * Costs one model call per trip. Reads pins; writes nothing to the database
 * except the shared geocode cache, exactly as a normal request does.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openaiModel } from '../../api/lib/models.js';
import type { TripInput } from '../../api/lib/types.js';

export const BASELINE_TRIPS: Array<{ id: string; input: TripInput }> = [
  {
    id: 'berlin-krakow',
    input: {
      arrival: { date: '2027-04-16', location: 'Berlin, Germany', time: 'morning' },
      departure: { date: '2027-04-21', location: 'Krakow, Poland', time: 'afternoon' },
      budget: 'budget', travelPace: 'moderate', tripType: 'solo_wanderer',
      interests: ['History', 'Food', 'Nightlife'],
    },
  },
  {
    id: 'lisbon-seville-porto',
    input: {
      arrival: { date: '2027-05-03', location: 'Lisbon, Portugal', time: 'morning' },
      departure: { date: '2027-05-12', location: 'Porto, Portugal', time: 'afternoon' },
      stops: ['Lagos, Portugal', 'Seville, Spain'],
      budget: 'budget', travelPace: 'moderate', interests: ['Food', 'Beach', 'Views'],
    },
  },
  {
    id: 'milan-como-day-trip',
    input: {
      arrival: { date: '2027-04-23', location: 'Milan, Italy', time: 'afternoon' },
      departure: { date: '2027-04-26', location: 'Milan, Italy', time: 'night' },
      desiredAttractions: ['Lake Como', 'Bergamo'],
      budget: 'mid-range', travelPace: 'moderate', interests: ['Food', 'Nature'],
    },
  },
  {
    id: 'split-islands-dubrovnik',
    input: {
      arrival: { date: '2027-04-10', location: 'Split, Croatia', time: 'afternoon' },
      departure: { date: '2027-04-16', location: 'Dubrovnik, Croatia', time: 'morning' },
      stops: ['Hvar, Croatia', 'Korčula, Croatia'],
      budget: 'budget', travelPace: 'moderate', interests: ['Beach', 'Nature'],
    },
  },
  {
    id: 'hanoi-hoian-saigon',
    input: {
      arrival: { date: '2027-02-04', location: 'Hanoi, Vietnam', time: 'morning' },
      departure: { date: '2027-02-12', location: 'Ho Chi Minh City, Vietnam', time: 'afternoon' },
      stops: ['Hoi An, Vietnam'],
      budget: 'budget', travelPace: 'moderate', interests: ['Food', 'History'],
    },
  },
  {
    id: 'sofia-weekend',
    input: {
      arrival: { date: '2027-03-19', location: 'Sofia, Bulgaria', time: 'night' },
      departure: { date: '2027-03-22', location: 'Sofia, Bulgaria', time: 'morning' },
      desiredAttractions: ['Rila Monastery'],
      budget: 'budget', travelPace: 'moderate',
    },
  },
];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function main(): Promise<void> {
  // The planner reads MAPBOX_TOKEN when its modules load, hence the late imports.
  process.env.MAPBOX_TOKEN ||= process.env.VITE_MAPBOX_TOKEN;
  const { generateItinerary } = await import('../../api/lib/openai.js');
  const { buildTravelContext } = await import('../../api/lib/travelContext.js');
  const { fetchPlacesContext } = await import('../../api/lib/placesContext.js');
  const { fetchCommunityPins } = await import('../../api/lib/communityPins.js');
  const { fetchWeatherContext } = await import('../../api/lib/weatherContext.js');
  const { buildPracticalContext } = await import('../../api/lib/practicalContext.js');
  const { buildBudgetContext } = await import('../../api/lib/budgetContext.js');

  const out = arg('--out') ?? 'eval-baseline';
  const only = arg('--id');
  mkdirSync(out, { recursive: true });

  for (const { id, input } of BASELINE_TRIPS) {
    if (only && !id.startsWith(only)) continue;
    const start = Date.now();
    const travelContext = buildTravelContext(
      input.arrival.location, input.arrival.date, input.departure.date,
      [input.arrival.location, ...(input.stops ?? []), input.departure.location],
    );
    const placesContext = await fetchPlacesContext(input.arrival.location, input.departure.location, input.stops);
    const communityPinsContext = await fetchCommunityPins(placesContext.geocodedCoords, input.interests);
    const at = placesContext.geocodedCoords.get(input.arrival.location);
    const weatherContext = at
      ? await fetchWeatherContext(input.arrival.location, at.lat, at.lng, input.arrival.date)
      : undefined;
    const contextMs = Date.now() - start;
    let firstTokenMs = 0;
    let markdown = '';
    let error: string | undefined;
    try {
      markdown = await generateItinerary(input, {
        travelContext, placesContext, communityPinsContext, weatherContext,
        practicalContext: buildPracticalContext(travelContext.countryIso2, travelContext.countryName),
        budgetContext: buildBudgetContext(
          travelContext.countryIso2, travelContext.countryName, input.budget, travelContext.currency,
        ),
        onToken: () => { firstTokenMs ||= Date.now() - start; },
      });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    const meta = {
      id, input, model: openaiModel(), error,
      contextMs, firstTokenMs, totalMs: Date.now() - start,
      geocoded: Object.fromEntries(placesContext.geocodedCoords),
      places: placesContext.byLocation, pins: communityPinsContext.pins.map((p) => p.name),
    };
    writeFileSync(join(out, `${id}.json`), JSON.stringify(meta, null, 2));
    writeFileSync(join(out, `${id}.md`), markdown);
    console.log(`${error ? 'FAILED' : 'ok'} ${id} ${(meta.totalMs / 1000).toFixed(1)}s ${markdown.length} chars ${error ?? ''}`);
  }
}

await main();

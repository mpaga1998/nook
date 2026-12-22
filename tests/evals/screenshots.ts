/**
 * Screenshot import eval.
 *
 * Sends sample screenshots through the same steps as POST /api/social/extract
 * with an image (moderation, vision read, place extraction, geocoding) against
 * the real OpenAI and Mapbox APIs, then checks the names and the coordinates.
 *
 * Usage:
 *   npm run eval:screenshots                 # all cases
 *   npm run eval:screenshots -- --id ig-      # cases whose id starts with "ig-"
 *   npm run eval:screenshots -- --repeat 5    # each case 5 times, to catch flaky answers
 *
 * Requires OPENAI_API_KEY and MAPBOX_TOKEN in .env. The images are made-up
 * posts, already resized the way the app does it (1600 px JPEG). The shared
 * geocode cache is switched off, so a run never reads or writes the database.
 */

import 'dotenv/config';
import { readFileSync } from 'node:fs';

// Before importing api/lib: without a Supabase URL the geocode cache can't connect,
// so it logs a warning and every lookup goes to Mapbox.
delete process.env.VITE_SUPABASE_URL;

interface ExpectedPlace {
  /** Matches the candidate's name (accents removed, lower case). */
  name: RegExp;
  lat: number;
  lng: number;
}

interface ScreenshotCase {
  id: string;
  app: string;
  author?: string;
  places: ExpectedPlace[];
  /** Also named in the post, so fine to offer, but not required. */
  optional?: RegExp;
}

/** A pin further than this from the real place counts as wrong. */
const MAX_DISTANCE_M = 600;

const CASES: ScreenshotCase[] = [
  {
    id: 'ig-lisbon-list', app: 'instagram', author: 'wander.with.ines',
    places: [
      { name: /pasteis de belem/, lat: 38.6975, lng: -9.2032 },
      { name: /senhora do monte/, lat: 38.719, lng: -9.1326 },
      { name: /time out market/, lat: 38.707, lng: -9.1459 },
    ],
  },
  {
    id: 'ig-vienna-tag', app: 'instagram', author: 'coffeeandcities',
    places: [{ name: /cafe central/, lat: 48.2104, lng: 16.3655 }],
  },
  {
    id: 'story-milan-sticker', app: 'instagram', author: 'giulia.mangia',
    places: [{ name: /bar basso/, lat: 45.4768, lng: 9.2175 }],
  },
  {
    id: 'tiktok-porto-overlay', app: 'tiktok', author: 'portowithana',
    places: [
      { name: /livraria lello/, lat: 41.1469, lng: -8.6148 },
      { name: /palacio de cristal/, lat: 41.148, lng: -8.6256 },
      { name: /cafe santiago/, lat: 41.1456, lng: -8.6065 },
    ],
  },
  {
    id: 'ig-italian-dark', app: 'instagram', author: 'romamangiona',
    optional: /^trastevere$/,
    places: [
      { name: /roscioli/, lat: 41.894, lng: 12.4741 },
      { name: /da enzo/, lat: 41.8882, lng: 12.4777 },
      { name: /da danilo/, lat: 41.8957, lng: 12.5023 },
    ],
  },
  {
    id: 'ig-cdmx-carousel', app: 'instagram', author: 'la.vida.lenta',
    places: [
      { name: /contramar/, lat: 19.42, lng: -99.1672 },
      { name: /pujol/, lat: 19.4326, lng: -99.1948 },
      { name: /vilsito/, lat: 19.3885, lng: -99.156 },
      { name: /rosetta/, lat: 19.4187, lng: -99.16 },
      { name: /orinoco/, lat: 19.4182, lng: -99.1592 },
      { name: /frida kahlo/, lat: 19.3551, lng: -99.1625 },
      { name: /chapultepec/, lat: 19.4204, lng: -99.1819 },
    ],
  },
  {
    id: 'maps-tokyo', app: 'other',
    places: [{ name: /fuglen/, lat: 35.6665, lng: 139.6925 }],
  },
  { id: 'ig-no-place', app: 'instagram', author: 'mochi.the.cat', places: [] },
];

function plain(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

async function main() {
  for (const key of ['OPENAI_API_KEY', 'MAPBOX_TOKEN']) {
    if (!process.env[key]) {
      console.error(`${key} is not set. Add it to .env.`);
      process.exit(1);
    }
  }
  const { isValidImageDataUrl, readScreenshot } = await import('../../api/lib/screenshotRead.js');
  const { moderateImage, moderateText } = await import('../../api/lib/moderation.js');
  const { extractAndGeocodeSocialPlaces } = await import('../../api/lib/extractPlaces.js');

  const args = process.argv.slice(2);
  const prefix = args.includes('--id') ? args[args.indexOf('--id') + 1] : '';
  const cases = CASES.filter((c) => c.id.startsWith(prefix));

  const repeat = args.includes('--repeat') ? Number(args[args.indexOf('--repeat') + 1]) || 1 : 1;

  const runCase = async (c: ScreenshotCase) => {
    const lines: string[] = [];
    let ok = true;
    const check = (pass: boolean, label: string) => {
      ok &&= pass;
      lines.push(`  ${pass ? 'PASS' : 'FAIL'}  ${label}`);
    };
    try {
      const started = Date.now();
      const file = new URL(`./screenshots/${c.id}.jpg`, import.meta.url);
      const image = `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;
      check(isValidImageDataUrl(image), 'accepted as an image');
      check(!(await moderateImage(image)).flagged, 'image passes moderation');
      const reading = await readScreenshot(image);
      const readMs = Date.now() - started;
      check(!(await moderateText(reading.text)).flagged, 'text passes moderation');
      const found = await extractAndGeocodeSocialPlaces(reading.text);
      lines.push(`  read ${readMs} ms, total ${Date.now() - started} ms`);
      lines.push(`  text: ${JSON.stringify(reading.text)}`);
      lines.push(`  found: ${JSON.stringify(found.map((f) => [f.name, f.city, f.type, f.confidence, f.lat, f.lng]))}`);
      check(reading.app === c.app, `app is ${c.app} (got ${reading.app})`);
      check(reading.author === c.author, `author is ${c.author} (got ${reading.author})`);
      const extra = found.filter(
        (f) => !c.optional?.test(plain(f.name)) && !c.places.some((want) => want.name.test(plain(f.name))),
      );
      if (c.places.length > 0) check(extra.length === 0, `nothing extra (got ${extra.map((f) => f.name).join(', ') || 'none'})`);
      if (c.places.length === 0) check(found.length === 0, `no places (got ${found.length})`);
      for (const want of c.places) {
        const hit = found.find((f) => want.name.test(plain(f.name)));
        const off = hit ? metres(want.lat, want.lng, hit.lat, hit.lng) : null;
        check(
          off !== null && off <= MAX_DISTANCE_M,
          `${want.name.source}: ${off === null ? 'missing' : `${off} m from the real place`}`,
        );
      }
    } catch (err) {
      check(false, `threw: ${err instanceof Error ? err.message : String(err)}`);
    }
    return { id: c.id, ok, lines };
  };

  // One round at a time: Mapbox allows 10 searches a second.
  const results: Awaited<ReturnType<typeof runCase>>[] = [];
  for (let round = 0; round < repeat; round++) {
    results.push(...(await Promise.all(cases.map(runCase))));
  }

  for (const r of results) {
    console.log(`\n${r.ok ? 'PASS' : 'FAIL'} ${r.id}`);
    console.log(r.lines.join('\n'));
  }
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} screenshots passed`);
  process.exit(passed === results.length ? 0 : 1);
}

void main();

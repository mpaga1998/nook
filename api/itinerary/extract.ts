import { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from '../lib/requireAuth.js';
import { validateBodySize } from '../lib/validateBodySize.js';
import { extractPlacesOnly, extractAndPersistPlaces } from '../lib/extractPlaces.js';
import { applyCors } from '../lib/cors.js';
import { enforceRateLimit, EXTRACT_RATE_LIMIT } from '../lib/rateLimit.js';
import { initSupabase } from '../lib/supabaseServer.js';
import { createLogger } from '../lib/log.js';
import { geocodeCity } from '../lib/geocodeCity.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applyCors(req, res, { methods: 'GET,OPTIONS,POST' });
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ success: false, error: 'Method not allowed' }); return; }

  const user = await requireAuth(req, res);
  if (!user) return;

  if (!validateBodySize(req, res)) return;

  if (!(await enforceRateLimit(user.id, res, EXTRACT_RATE_LIMIT))) return;

  try {
    const { markdown, arrivalLocation, itineraryId } = req.body as {
      markdown?: string;
      arrivalLocation?: string;
      itineraryId?: string;
    };

    if (!markdown || typeof markdown !== 'string' || !markdown.trim()) {
      res.status(400).json({ success: false, error: 'markdown is required' });
      return;
    }
    if (!arrivalLocation || typeof arrivalLocation !== 'string') {
      res.status(400).json({ success: false, error: 'arrivalLocation is required' });
      return;
    }

    // Geocode the arrival location to get a proximity bias for Mapbox geocoding.
    const coords = await geocodeCity(arrivalLocation);
    // Fall back to a central world bias when geocoding fails.
    const biasLat = coords?.lat ?? 20;
    const biasLng = coords?.lng ?? 0;

    // Persisting writes with the service role, so check the caller owns the
    // itinerary first. Without this any signed-in user could add places to
    // anyone else's trip by passing its id.
    if (itineraryId !== undefined && itineraryId !== null) {
      if (typeof itineraryId !== 'string') {
        res.status(400).json({ success: false, error: 'itineraryId must be a string' });
        return;
      }
      const { data: owned, error: ownErr } = await initSupabase()
        .from('itineraries')
        .select('id')
        .eq('id', itineraryId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (ownErr || !owned) {
        res.status(404).json({ success: false, error: 'Itinerary not found' });
        return;
      }
    }

    let places;
    if (itineraryId && typeof itineraryId === 'string') {
      places = await extractAndPersistPlaces(itineraryId, markdown, biasLat, biasLng);
    } else {
      places = await extractPlacesOnly(markdown, biasLat, biasLng);
    }

    res.status(200).json({ success: true, places });
  } catch (err) {
    createLogger(req).error({ err }, 'EXTRACT endpoint: unhandled error');
    res.status(500).json({ success: false, error: 'Failed to extract places' });
  }
}

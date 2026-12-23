import { useEffect, useState } from 'react';
import mapboxgl, { type Map as MapboxMap } from 'mapbox-gl';
import { geocodeCity, tripCountries } from '../../lib/venueGeocoding';
import type { RouteStop } from '../../../api/lib/tripRoute';
import { MapCanvas } from '../map/MapCanvas';
import { ROUTE_COLORS } from '../map/mapTheme';

type Spot = { lat: number; lng: number; n: number };
const KEY = 'nook_route_geo_v1:';

/** Where the stops are. Kept for this visit only: Mapbox allows only temporary use of its results. */
async function findStops(stops: RouteStop[]): Promise<Spot[]> {
  const names = stops.map((s) => [s.town, s.country].filter(Boolean).join(', '));
  const key = KEY + names.join('|');
  try {
    const known = sessionStorage.getItem(key);
    if (known) return JSON.parse(known) as Spot[];
  } catch { /* look them up again */ }
  const countries = await tripCountries([names[0], names[names.length - 1]]);
  let complete = true;
  const found = await Promise.all(names.map((name) => geocodeCity(name, countries).catch(() => { complete = false; return undefined; })));
  const spots = found.flatMap((at, i) => (at ? [{ lat: at.lat, lng: at.lng, n: i + 1 }] : []));
  if (complete) {
    try { sessionStorage.setItem(key, JSON.stringify(spots)); } catch { /* storage full or disabled */ }
  }
  return spots;
}

function draw(map: MapboxMap, spots: Spot[]) {
  if (map.getSource('route')) return;
  map.addSource('route', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: spots.map((s) => [s.lng, s.lat]) } },
        ...spots.map((s) => ({ type: 'Feature' as const, properties: { n: String(s.n) }, geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] } })),
      ],
    },
  });
  map.addLayer({ id: 'route-line', type: 'line', source: 'route', slot: 'top', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': ROUTE_COLORS.line, 'line-width': 2.5, 'line-dasharray': [2, 1.5] } });
  map.addLayer({ id: 'route-dots', type: 'circle', source: 'route', slot: 'top', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': ROUTE_COLORS.line, 'circle-radius': 12, 'circle-stroke-width': 2, 'circle-stroke-color': ROUTE_COLORS.text } });
  map.addLayer({
    id: 'route-numbers', type: 'symbol', source: 'route', slot: 'top', filter: ['==', ['geometry-type'], 'Point'],
    layout: { 'text-field': ['get', 'n'], 'text-size': 12, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-allow-overlap': true, 'text-ignore-placement': true },
    paint: { 'text-color': ROUTE_COLORS.text },
  });
  const bounds = new mapboxgl.LngLatBounds();
  spots.forEach((s) => bounds.extend([s.lng, s.lat]));
  map.fitBounds(bounds, { padding: 36, maxZoom: 9, duration: 0, pitch: 0 });
}

/** The route at a glance on a phone. A tap opens the big map. */
export function RouteMap({ stops, onOpen }: { stops: RouteStop[]; onOpen: () => void }) {
  const [spots, setSpots] = useState<Spot[]>([]);
  const [map, setMap] = useState<MapboxMap | null>(null);
  useEffect(() => {
    let cancelled = false;
    findStops(stops).then((found) => { if (!cancelled) setSpots(found); }).catch(() => {});
    return () => { cancelled = true; };
  }, [stops]);
  useEffect(() => {
    if (!map || spots.length === 0) return;
    const install = () => draw(map, spots);
    if (map.isStyleLoaded()) install();
    else map.once('load', install);
    return () => { map.off('load', install); };
  }, [map, spots]);

  // One dot says less than the name of the town.
  if (spots.length < 2) return null;
  return (
    <div className="relative h-[190px] rounded-2xl overflow-hidden border border-sand-200">
      <MapCanvas onMapReady={setMap} terrain={false} fog={false} />
      {/* Covers the map, so that a swipe scrolls the page, but not Mapbox's credits. */}
      <button type="button" onClick={onOpen} aria-label="Open the map" className="absolute inset-x-0 top-0 bottom-8 !p-0 border-none bg-transparent cursor-pointer" />
    </div>
  );
}

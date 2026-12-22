/**
 * Mapbox puts a few towns that share their island's name in the middle of the
 * island, up to 25 km from the town. Checked against the API on 2026-12-22.
 * No imports and no server code: the trip map in the browser uses it too.
 */

interface Point {
  lat: number;
  lng: number;
}

const MOVED: { from: Point; to: Point }[] = [
  { from: { lat: 43.151, lng: 16.657 }, to: { lat: 43.172, lng: 16.443 } }, // Hvar
  { from: { lat: 42.935, lng: 16.853 }, to: { lat: 42.962, lng: 17.136 } }, // Korčula
  { from: { lat: 36.815, lng: 27.11 }, to: { lat: 36.893, lng: 27.288 } }, // Kos
];

/** The town itself when Mapbox answered with the middle of its island, else the same point. */
export function townCentre(point: Point): Point {
  const hit = MOVED.find(
    ({ from }) => Math.abs(from.lat - point.lat) < 0.002 && Math.abs(from.lng - point.lng) < 0.002,
  );
  return hit ? { ...hit.to } : point;
}

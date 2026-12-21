import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapboxMap } from "mapbox-gl";
import type { Pin, PinCategory } from "../../pins/pinTypes";
import { listPins, type PinBounds, type PinFilters } from "../../pins/pinApi";
import { isSavedByMany, type MapType } from "../mapConstants";

/**
 * Owns the pin list + all the filter knobs. `filteredPins` is derived so no
 * component downstream has to reimplement the rules.
 *
 * Step 3.1: viewport-bounded fetching.
 *   - When a map instance is provided, pins are fetched only for the visible
 *     bbox plus a 20% buffer. Re-fetches on moveend with a 400ms debounce.
 *   - When mapType === "bookmarked", bounds are ignored so every bookmarked
 *     pin (regardless of position) is included.
 *   - Results are capped at 500; `limitReached` signals a "zoom in" nudge.
 */

const VIEWPORT_BUFFER = 0.2; // fraction of visible span to pad on each edge
const DEBOUNCE_MS = 400;

function getBoundsWithBuffer(map: MapboxMap, buffer = VIEWPORT_BUFFER): PinBounds | null {
  const b = map.getBounds();
  if (!b) return null;
  const west = b.getWest();
  const east = b.getEast();
  const south = b.getSouth();
  const north = b.getNorth();
  const dLat = (north - south) * buffer;
  const dLng = (east - west) * buffer;
  // Clamp to valid coordinate ranges so Supabase's .gte/.lte comparisons
  // don't silently return 0 rows when the buffer pushes past ±180 or ±90.
  return {
    west:  Math.max(west  - dLng, -180),
    east:  Math.min(east  + dLng,  180),
    south: Math.max(south - dLat,  -90),
    north: Math.min(north + dLat,   90),
  };
}

/** Below this zoom we skip bbox-filtering and fetch all pins globally. */
const UNBOUNDED_ZOOM_THRESHOLD = 8;

/** Get bbox-with-buffer, or undefined when the view is too wide to benefit. */
function getBoundsForZoom(map: MapboxMap): PinBounds | undefined {
  if (map.getZoom() < UNBOUNDED_ZOOM_THRESHOLD) return undefined;
  return getBoundsWithBuffer(map) ?? undefined;
}

/** What the last finished fetch covered, so a pan inside it needs no refetch. */
type Coverage = {
  /** undefined = the whole world (wide zoom, no bbox filter). */
  bounds: PinBounds | undefined;
  /** The result hit the row limit, so it may be missing pins: always refetch. */
  capped: boolean;
  /** When it was loaded: older than COVERAGE_TTL_MS counts as stale. */
  at: number;
};

/** After this long a pan refetches anyway, so new pins from others show up. */
const COVERAGE_TTL_MS = 5 * 60 * 1000;

/** True when pins already loaded for `have` include everything in `want`. */
export function coversView(have: Coverage | null, want: PinBounds | undefined, now = Date.now()): boolean {
  if (!have || have.capped || now - have.at > COVERAGE_TTL_MS) return false;
  if (!have.bounds) return true; // the whole world is loaded
  if (!want) return false;
  return (
    want.west >= have.bounds.west &&
    want.east <= have.bounds.east &&
    want.south >= have.bounds.south &&
    want.north <= have.bounds.north
  );
}

export function useMapPins(map: MapboxMap | null) {
  const [pins, setPins] = useState<Pin[]>([]);
  const [loading, setLoading] = useState(true);
  const [limitReached, setLimitReached] = useState(false);

  const [mapType, setMapType] = useState<MapType>("travelers");
  const [activeCategory, setActiveCategory] = useState<PinCategory | "all">("all");
  // "Saved by travelers": only pins other people have saved to My Map.
  const [savedOnly, setSavedOnly] = useState(false);

  // Refs so the moveend/debounce closures always read the latest filter values
  // without needing to re-register listeners on every state change.
  const mapTypeRef = useRef(mapType);
  useEffect(() => { mapTypeRef.current = mapType; }, [mapType]);

  const activeCategoryRef = useRef(activeCategory);
  useEffect(() => { activeCategoryRef.current = activeCategory; }, [activeCategory]);

  // Monotonic counter so older overlapping fetches (e.g. mount-time + map-ready
  // races, rapid pan/filter changes) can't overwrite newer state. Each call
  // bumps the counter; the result is dropped if a newer call has started.
  const reqIdRef = useRef(0);
  // What the pins in state cover. Reset by every reload; filter changes call
  // reload directly, so a stale coverage never hides a different filter.
  const coverageRef = useRef<Coverage | null>(null);
  // Synced with pins[] state so reload() can read the previous count without
  // capturing stale closure values (the ref is updated every render below).
  const pinsRef = useRef<Pin[]>([]);
  useEffect(() => { pinsRef.current = pins; }, [pins]);

  const reload = useCallback(async (bounds?: PinBounds) => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const mt = mapTypeRef.current;
      const cat = activeCategoryRef.current;

      const filters: PinFilters = { bounds };
      // Push category and creatorType to the SQL query to reduce data transfer.
      // Age ranges are intentionally excluded here — there is no created_by_age
      // column in the database; age is derived from profiles.dob in the mapping
      // layer. Age filtering remains in the client-side useMemo below.
      if (cat !== "all") filters.category = cat;
      if (mt === "travelers") filters.creatorType = "traveler";
      else if (mt === "hostels") filters.creatorType = "hostel";

      const { pins: data, limitReached: lr } = await listPins(filters);
      // Stale response — a newer reload() has been dispatched. Drop silently
      // so the newer one's setPins is the last writer.
      if (reqId !== reqIdRef.current) return;

      // Defensive: if a bounded reload returns 0 results but we previously had
      // pins, the bbox is likely bad (clamped antimeridian, edge case, etc.).
      // Preserve the previous state rather than blanking the map. This trades
      // a briefly stale view for resilience against a spurious empty response.
      // A legitimately-empty viewport at high zoom is allowed through when
      // pinsRef.current is already empty (fresh mount or genuine empty area).
      if (data.length === 0 && pinsRef.current.length > 0 && bounds) {
        console.warn(
          "[useMapPins] reload returned 0 pins for bbox", bounds,
          "— preserving previous", pinsRef.current.length, "pins"
        );
        return;
      }

      setPins(data);
      setLimitReached(lr);
      coverageRef.current = { bounds, capped: lr, at: Date.now() };
    } finally {
      // Only clear loading if we're still the latest request.
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, []);

  // Re-fetch when mapType, activeCategory, or map instance changes.
  // activeCategory is listed so the effect re-runs when the category chip
  // changes; by the time reload() executes, activeCategoryRef has been synced
  // (React runs effects in declaration order within the same render).
  useEffect(() => {
    // My Map mode: data comes from useSavedPlaces in MapView, not from pins.
    if (mapType === "my_map") {
      coverageRef.current = null;
      setPins([]);
      setLimitReached(false);
      setLoading(false);
      return;
    }
    if (!map) return;
    reload(getBoundsForZoom(map));
  }, [reload, mapType, activeCategory, map]);

  // Debounced moveend listener — only active when map is available and not in
  // bookmarked mode (bookmarked pins must always be fully visible).
  useEffect(() => {
    if (!map) return;

    let timer: ReturnType<typeof setTimeout> | null = null;

    // Mapbox sets `originalEvent` only on user-initiated moves. Programmatic
    // moves (e.g. easeTo from PinLayer when opening a popup) leave it undefined
    // — we skip those because a popup-recentering pan never brings new pins
    // into view, and a refetch there just churns the marker layer + popup.
    const onMoveEnd = (e: { originalEvent?: Event }) => {
      if (mapTypeRef.current === "my_map") return;
      if (!e.originalEvent) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        // Panning or zooming inside the area we already loaded (always the
        // case after a world-wide load that wasn't capped) needs no request.
        const visible = map.getZoom() < UNBOUNDED_ZOOM_THRESHOLD ? undefined : getBoundsWithBuffer(map, 0) ?? undefined;
        if (coversView(coverageRef.current, visible)) return;
        reload(getBoundsForZoom(map));
      }, DEBOUNCE_MS);
    };

    map.on("moveend", onMoveEnd);
    return () => {
      map.off("moveend", onMoveEnd);
      if (timer) clearTimeout(timer);
    };
  }, [map, reload]);

  /** Update one pin in place (e.g. after a like) without refetching the viewport. */
  const updatePin = useCallback((id: string, update: (pin: Pin) => Pin) => {
    setPins((prev) => prev.map((p) => (p.id === id ? update(p) : p)));
  }, []);

  /** Drop one pin locally (e.g. after deleting it). */
  const removePin = useCallback((id: string) => {
    setPins((prev) => prev.filter((p) => p.id !== id));
  }, []);

  // Category and creator type are filtered server-side in listPins; the
  // "saved by travelers" toggle is applied here on bookmark_count.
  const filteredPins = useMemo(() => {
    return savedOnly ? pins.filter(isSavedByMany) : pins;
  }, [pins, savedOnly]);

  return {
    pins,
    filteredPins,
    loading,
    limitReached,
    reload,
    updatePin,
    removePin,

    // filter state
    mapType,
    setMapType,
    activeCategory,
    setActiveCategory,
    savedOnly,
    setSavedOnly,
  };
}


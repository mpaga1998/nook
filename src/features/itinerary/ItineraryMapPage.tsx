import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapboxMap, GeoJSONSource, MapLayerMouseEvent } from "mapbox-gl";
import mapboxgl from "mapbox-gl";
import { ArrowLeft, MapPin, Star } from "@phosphor-icons/react";
import { toast } from "sonner";

import { supabase } from "../../lib/supabaseClient";
import { useSession } from "../../lib/session";
import { promptSignIn } from "../../lib/guest";
import { geocodeVenueDetailed } from "../../lib/venueGeocoding";
import { getMapsUrl } from "../../lib/mapsUtils";
import { errorMessage } from "../../lib/errors";
import { MapCanvas } from "../map/MapCanvas";
import { dayColor } from "../map/mapTheme";
import { addSavedPlace, listSavedPlaces } from "../savedPlaces/savedPlacesApi";
import { distanceKm, parseTripPlaces, tripDays, type TripPlace } from "./itineraryPlaces";
import { useNavigate } from "react-router";

/**
 * /trip/:id — one saved itinerary on a map, coloured by day, with
 * "Add all to My Map" (content review item 5).
 *
 * Venues come from the itinerary's own mapbox: links (itineraryPlaces.ts) and
 * are geocoded in the browser, biased to each link's city. Results are cached
 * in localStorage per itinerary, so a trip is geocoded once per device.
 * Works for the owner and, for public itineraries, for anyone with the link.
 */

type Itinerary = {
  id: string;
  title: string;
  markdown_content: string;
  arrival_location: string | null;
  start_date: string | null;
  end_date: string | null;
};

type Located = TripPlace & { lat: number; lng: number };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A geocoder hit further than this from the link's city is treated as a miss. */
const MAX_KM_FROM_CITY = 60;
const GEOCODE_CONCURRENCY = 4;
const CACHE_PREFIX = "nook_trip_geo_v1:";

const SRC = "trip-places";
const L_DOTS = "trip-places-dots";
const L_NUMS = "trip-places-nums";

type GeoCache = { sig: string; points: Record<string, { lat: number; lng: number } | null> };

function readCache(id: string, sig: string): GeoCache["points"] | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + id);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GeoCache;
    return parsed.sig === sig ? parsed.points : null;
  } catch {
    return null;
  }
}

function writeCache(id: string, sig: string, points: GeoCache["points"]) {
  try {
    localStorage.setItem(CACHE_PREFIX + id, JSON.stringify({ sig, points }));
  } catch {
    /* storage full or disabled: geocode again next time */
  }
}

async function mapWithLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

async function geocodePlaces(places: TripPlace[]): Promise<GeoCache["points"]> {
  const cities = [...new Set(places.map((p) => p.city).filter(Boolean))];
  const centers = new Map<string, { lat: number; lng: number }>();
  await mapWithLimit(cities, GEOCODE_CONCURRENCY, async (city) => {
    const r = await geocodeVenueDetailed(city);
    if (r) centers.set(city, { lat: r.lat, lng: r.lng });
  });

  const points: GeoCache["points"] = {};
  await mapWithLimit(places, GEOCODE_CONCURRENCY, async (p) => {
    const center = centers.get(p.city);
    const r = await geocodeVenueDetailed(p.venue, p.city, center);
    const ok = r && (!center || distanceKm(center, r) <= MAX_KM_FROM_CITY);
    points[p.key] = ok ? { lat: r.lat, lng: r.lng } : null;
  });
  return points;
}

function formatDay(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
}

function dayLabel(day: number): string {
  return day === 0 ? "Before day 1" : `Day ${day}`;
}

export function ItineraryMapPage({ itineraryId, onBack }: { itineraryId: string; onBack: () => void }) {
  const navigate = useNavigate();
  const { session } = useSession();
  const [itinerary, setItinerary] = useState<Itinerary | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [located, setLocated] = useState<Located[]>([]);
  const [missed, setMissed] = useState<TripPlace[]>([]);
  const [geocoding, setGeocoding] = useState(false);
  const [activeDay, setActiveDay] = useState<number | "all">("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [map, setMap] = useState<MapboxMap | null>(null);
  const [layersReady, setLayersReady] = useState(false);

  // ── Load the itinerary (RLS: own, or public) ─────────────────────────────
  useEffect(() => {
    let cancelled = false;
    if (!UUID_RE.test(itineraryId)) {
      setStatus("missing");
      return;
    }
    setStatus("loading");
    supabase
      .from("itineraries")
      .select("id, title, markdown_content, arrival_location, start_date, end_date")
      .eq("id", itineraryId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) setStatus("error");
        else if (!data) setStatus("missing");
        else {
          setItinerary(data);
          setStatus("ready");
        }
      });
    return () => { cancelled = true; };
  }, [itineraryId, session?.user.id]);

  const places = useMemo(
    () => (itinerary ? parseTripPlaces(itinerary.markdown_content) : []),
    [itinerary]
  );

  // ── Geocode (cached per itinerary) ───────────────────────────────────────
  useEffect(() => {
    if (!itinerary || places.length === 0) return;
    let cancelled = false;
    const sig = `${itinerary.markdown_content.length}:${places.length}`;
    const apply = (points: GeoCache["points"]) => {
      const ok: Located[] = [];
      const miss: TripPlace[] = [];
      for (const p of places) {
        const pt = points[p.key];
        if (pt) ok.push({ ...p, ...pt });
        else miss.push(p);
      }
      setLocated(ok);
      setMissed(miss);
    };
    const cached = readCache(itinerary.id, sig);
    if (cached) {
      apply(cached);
      return;
    }
    setGeocoding(true);
    geocodePlaces(places)
      .then((points) => {
        if (cancelled) return;
        writeCache(itinerary.id, sig, points);
        apply(points);
      })
      .finally(() => { if (!cancelled) setGeocoding(false); });
    return () => { cancelled = true; };
  }, [itinerary, places]);

  const days = useMemo(() => tripDays(located), [located]);
  const visible = useMemo(
    () => (activeDay === "all" ? located : located.filter((p) => p.day === activeDay)),
    [located, activeDay]
  );
  const selected = located.find((p) => p.key === selectedKey) ?? null;

  // ── Map layers ───────────────────────────────────────────────────────────
  const selectRef = useRef(setSelectedKey);
  useEffect(() => {
    if (!map) return;
    const install = () => {
      if (map.getSource(SRC)) return;
      map.addSource(SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: L_DOTS,
        type: "circle",
        source: SRC,
        slot: "top",
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": ["case", ["get", "selected"], 14, 11],
          "circle-stroke-width": 2.5,
          "circle-stroke-color": "white",
        },
      });
      map.addLayer({
        id: L_NUMS,
        type: "symbol",
        source: SRC,
        slot: "top",
        layout: {
          "text-field": ["get", "num"],
          "text-size": 11,
          "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: { "text-color": "white" },
      });
      const onClick = (e: MapLayerMouseEvent) => {
        const key = e.features?.[0]?.properties?.key as string | undefined;
        if (key) selectRef.current(key);
      };
      map.on("click", L_DOTS, onClick);
      map.on("mouseenter", L_DOTS, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", L_DOTS, () => { map.getCanvas().style.cursor = ""; });
      setLayersReady(true);
    };
    if (map.isStyleLoaded()) install();
    else map.once("load", install);
  }, [map]);

  // Numbers count within each day, in itinerary order.
  const numbered = useMemo(() => {
    const perDay = new Map<number, number>();
    return located.map((p) => {
      const n = (perDay.get(p.day) ?? 0) + 1;
      perDay.set(p.day, n);
      return { ...p, num: n };
    });
  }, [located]);

  useEffect(() => {
    if (!map || !layersReady) return;
    const src = map.getSource(SRC) as GeoJSONSource | undefined;
    const shown = numbered.filter((p) => activeDay === "all" || p.day === activeDay);
    src?.setData({
      type: "FeatureCollection",
      features: shown.map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
        properties: {
          key: p.key,
          num: String(p.num),
          color: dayColor(p.day),
          selected: p.key === selectedKey,
        },
      })),
    });
  }, [map, layersReady, numbered, activeDay, selectedKey]);

  // Fit the visible places whenever the set changes (not on selection).
  useEffect(() => {
    if (!map || visible.length === 0) return;
    if (visible.length === 1) {
      map.flyTo({ center: [visible[0].lng, visible[0].lat], zoom: 14, duration: 700 });
      return;
    }
    const b = new mapboxgl.LngLatBounds();
    visible.forEach((p) => b.extend([p.lng, p.lat]));
    map.fitBounds(b, { padding: 60, maxZoom: 15, duration: 700, pitch: 0 });
  }, [map, visible]);

  const focus = useCallback((p: Located) => {
    setSelectedKey(p.key);
    map?.flyTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 14), duration: 600 });
  }, [map]);

  // ── Add all to My Map ────────────────────────────────────────────────────
  async function addAllToMyMap() {
    if (!session) {
      promptSignIn("add these places to My Map", (path) => navigate(path));
      return;
    }
    if (!itinerary || located.length === 0) return;
    setAdding(true);
    try {
      const existing = await listSavedPlaces();
      const have = new Set(existing.map((s) => s.title.trim().toLowerCase()));
      const todo = located.filter((p) => !have.has(p.label.trim().toLowerCase()));
      for (const p of todo) {
        await addSavedPlace({
          title: p.label,
          lat: p.lat,
          lng: p.lng,
          city: p.city || undefined,
          note: `${dayLabel(p.day)} of "${itinerary.title}"`,
          source: "itinerary",
        });
      }
      if (todo.length === 0) toast.success("All these places are already on My Map");
      else toast.success(`⭐ Added ${todo.length} place${todo.length === 1 ? "" : "s"} to My Map`);
    } catch (e) {
      toast.error(errorMessage(e, "Could not add the places to My Map"));
    } finally {
      setAdding(false);
    }
  }

  // ── Render ───────────────────────────────────────────────────────────────
  if (status === "missing" || status === "error") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center text-dusk bg-lace">
        <p className="m-0 text-base">
          {status === "missing"
            ? "This trip doesn't exist or isn't public."
            : "This trip could not be loaded. Check your connection and try again."}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-full bg-brand-700 text-white font-semibold border-none cursor-pointer"
        >
          Back
        </button>
      </div>
    );
  }

  const dateRange = itinerary
    ? [formatDay(itinerary.start_date), formatDay(itinerary.end_date)].filter(Boolean).join(" – ")
    : "";

  return (
    <div className="flex flex-col h-screen bg-lace text-dusk">
      <header className="flex items-center gap-3 px-4 py-3 bg-white border-b border-black/[0.06] shrink-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-9 h-9 rounded-full border-none bg-dusk/10 hover:bg-dusk/15 flex items-center justify-center cursor-pointer shrink-0"
        >
          <ArrowLeft size={18} className="text-dusk" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="m-0 text-base font-bold truncate">{itinerary?.title ?? "Loading trip…"}</h1>
          {(dateRange || itinerary?.arrival_location) && (
            <p className="m-0 text-xs text-muted truncate">
              {[itinerary?.arrival_location, dateRange].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={addAllToMyMap}
          disabled={adding || located.length === 0}
          className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-brand-700 text-white text-[13px] font-semibold border-none cursor-pointer disabled:opacity-50 disabled:cursor-default shrink-0"
        >
          <Star size={16} weight="fill" />
          {adding ? "Adding…" : "Add all to My Map"}
        </button>
      </header>

      {days.length > 1 && (
        <nav aria-label="Filter by day" className="flex gap-2 px-4 py-2 overflow-x-auto bg-white border-b border-black/[0.06] shrink-0">
          <DayChip label="All days" active={activeDay === "all"} onClick={() => setActiveDay("all")} />
          {days.map((d) => (
            <DayChip
              key={d}
              label={dayLabel(d)}
              color={dayColor(d)}
              active={activeDay === d}
              onClick={() => setActiveDay(d)}
            />
          ))}
        </nav>
      )}

      <div className="relative flex-1 min-h-0">
        <MapCanvas onMapReady={setMap} terrain={false} />
        {(status === "loading" || geocoding) && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-white/95 shadow text-[13px]" role="status">
            {status === "loading" ? "Loading trip…" : "Finding the places on the map…"}
          </div>
        )}
        {status === "ready" && !geocoding && places.length === 0 && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-white/95 shadow text-[13px]" role="status">
            This trip has no linked places to show.
          </div>
        )}
        {selected && (
          <div className="absolute left-3 right-3 bottom-3 max-w-md mx-auto bg-white rounded-2xl shadow-[0_8px_24px_rgba(0,0,0,0.16)] p-3.5">
            <div className="flex items-start gap-2">
              <span
                className="mt-1 w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: dayColor(selected.day) }}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[15px] font-bold">{selected.label}</p>
                <p className="m-0 text-xs text-muted">{dayLabel(selected.day)}{selected.city ? ` · ${selected.city}` : ""}</p>
                {selected.context && <p className="m-0 mt-1.5 text-[13px] leading-snug">{selected.context}</p>}
              </div>
              <button
                type="button"
                onClick={() => setSelectedKey(null)}
                aria-label="Close"
                className="w-7 h-7 rounded-full border-none bg-transparent text-dusk/60 cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>
            <a
              href={getMapsUrl(selected.lat, selected.lng, selected.label)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2.5 inline-flex items-center gap-1 text-[13px] font-semibold text-brand-700"
            >
              <MapPin size={14} /> Open in Maps ↗
            </a>
          </div>
        )}
      </div>

      {located.length > 0 && (
        <section aria-label="Places" className="max-h-[32vh] overflow-y-auto bg-white border-t border-black/[0.06] shrink-0">
          <ol className="m-0 p-0 list-none">
            {numbered
              .filter((p) => activeDay === "all" || p.day === activeDay)
              .map((p) => (
                <li key={p.key}>
                  <button
                    type="button"
                    onClick={() => focus(p)}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-none cursor-pointer ${p.key === selectedKey ? "bg-brand/10" : "bg-white hover:bg-brand/[0.05]"}`}
                  >
                    <span
                      className="w-6 h-6 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: dayColor(p.day) }}
                    >
                      {p.num}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold truncate">{p.label}</span>
                      <span className="block text-xs text-muted">{dayLabel(p.day)}</span>
                    </span>
                  </button>
                </li>
              ))}
          </ol>
          {missed.length > 0 && !geocoding && (
            <p className="m-0 px-4 py-2 text-xs text-muted">
              Not on the map ({missed.length}): {missed.map((m) => m.label).join(", ")}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function DayChip({
  label,
  active,
  color,
  onClick,
}: {
  label: string;
  active: boolean;
  color?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer border ${active ? "bg-dusk text-white border-dusk" : "bg-white text-dusk border-dusk/20"}`}
    >
      {color && <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />}
      {label}
    </button>
  );
}

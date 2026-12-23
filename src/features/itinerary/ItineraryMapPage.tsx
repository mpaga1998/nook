import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconButton, PageHeader } from "../../components/ui";
import type { Map as MapboxMap, GeoJSONSource, MapLayerMouseEvent } from "mapbox-gl";
import mapboxgl from "mapbox-gl";
import { CalendarPlus, ListBullets, MapTrifold, NavigationArrow, ShareNetwork, Star, WifiSlash, X } from "@phosphor-icons/react";
import { toast } from "sonner";

import { useSession } from "../../lib/session";
import { promptSignIn } from "../../lib/guest";
import { findVenue, geocodeCity, tripCountries } from "../../lib/venueGeocoding";
import { getMapsUrl } from "../../lib/mapsUtils";
import { errorMessage } from "../../lib/errors";
import { MapCanvas } from "../map/MapCanvas";
import { dayColor } from "../map/mapTheme";
import { addSavedPlace, listSavedPlaces } from "../savedPlaces/savedPlacesApi";
import { parseTripPlaces, tripDays, type TripPlace } from "./itineraryPlaces";
import { useNavigate, useSearchParams } from "react-router";
import { useConfirm } from "../../components/dialogContext";
import { track } from "../../lib/analytics";
import { shareLink } from "../../lib/shareLink";
import { tripPath, tripShareUrl } from "../../lib/navigation";
import { setItineraryPublic } from "../profile/publicProfileApi";
import { ItineraryPreview } from "./ItineraryPreview";
import { TripDayPage, TripTips } from "./TripPlanView";
import { RouteView } from "./RouteView";
import { RouteMap } from "./RouteMap";
import { readSpot, spotParams, type RouteSpot } from "./routeSpot";
import { useStopPlanning } from "./useStopPlanning";
import { PlannerBadge } from "./PlannerStatus";
import { hasTips } from "./tripHighlight";
import { downloadCalendar } from "./tripCalendar";
import type { TripPlan } from "../../../api/lib/tripPlan";
import { planMarkdown } from "../../../api/lib/tripPlanText";
import { getPinPoints } from "../pins/pinApi";
import { useAddToMyMap } from "./useAddToMyMap";
import { copyTrip, loadTrip, saveTripPlan, tripInput, type Trip } from "./tripApi";
import { RateDay } from "./RateDay";
import { TripEditSheet } from "./TripEditSheet";
import { useTripEditor } from "./useTripEditor";
import { keepOffline } from "./offlineTrips";

/**
 * /trip/:id — one saved itinerary: the plan (days fold open) and the map,
 * coloured by day, with "Add all to My Map" (content review item 5).
 * Owners can make the trip public and share a link with a preview (/t/:id);
 * other travelers can save a copy. The plan text is kept for offline reading.
 *
 * Trips saved with a plan show one day of cards at a time; older ones show
 * their text. Venues come from the itinerary's own mapbox: links
 * (itineraryPlaces.ts). nook pins have their own coordinates; the rest are
 * looked up in the browser near each link's city. Results are kept in
 * sessionStorage, because Mapbox allows only temporary use of them.
 * Works for the owner and, for public itineraries, for anyone with the link.
 */

type Located = TripPlace & { lat: number; lng: number };

const WIDE_QUERY = "(min-width: 1024px)";

/** True on lg+ screens, where the plan and the map sit side by side. */
function useWide(): boolean {
  const [wide, setWide] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.(WIDE_QUERY).matches === true,
  );
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE_QUERY);
    if (!mq) return;
    const onChange = () => setWide(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return wide;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GEOCODE_CONCURRENCY = 4;
const CACHE_PREFIX = "nook_trip_geo_v3:";

const SRC = "trip-places";
const L_DOTS = "trip-places-dots";
const L_NUMS = "trip-places-nums";

type Points = Record<string, { lat: number; lng: number } | null>;

/** The places of this trip that were looked up before. After a change, only the new ones are missing. */
function readCache(id: string): Points {
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + id);
    if (!raw) return {};
    return JSON.parse(raw) as Points;
  } catch {
    return {};
  }
}

function writeCache(id: string, points: Points) {
  try {
    sessionStorage.setItem(CACHE_PREFIX + id, JSON.stringify(points));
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

/** Which places in a plan are nook pins, by the same key parseTripPlaces uses. */
function pinIdsOf(plan: TripPlan | null | undefined): Map<string, string> {
  const ids = new Map<string, string>();
  for (const p of plan?.route?.stops.flatMap((s) => [...s.picks, ...s.food]) ?? []) if (p.pinId) ids.set(p.name.trim().toLowerCase(), p.pinId);
  for (const item of plan?.days.flatMap((d) => d.items) ?? []) {
    const places = item.type === "stop" ? [item] : item.type === "meal" ? [item.pick, ...(item.second ? [item.second] : [])] : [];
    for (const p of places) if (p.pinId) ids.set(p.name.trim().toLowerCase(), p.pinId);
  }
  return ids;
}

/** The trip's day today, while it is under way; otherwise its first day. */
function firstDayToShow(plan: TripPlan): number {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return (plan.days.find((d) => d.date === today) ?? plan.days[0]).day;
}

async function geocodePlaces(trip: Trip, places: TripPlace[]): Promise<{ points: Points; complete: boolean }> {
  let complete = true;
  const lookUp = async <T,>(find: () => Promise<T | undefined>): Promise<T | undefined> => {
    try {
      return await find();
    } catch {
      complete = false; // Mapbox was busy or unreachable: not the same as "no such place"
      return undefined;
    }
  };

  // A pin that was deleted since, or can't be read now, is looked up by name like the rest.
  const pinIds = pinIdsOf(trip.trip_plan);
  const pins = (await lookUp(() => getPinPoints([...new Set(pinIds.values())]))) ?? new Map();
  const points: Points = {};
  for (const p of places) {
    const pin = pins.get(pinIds.get(p.key) ?? "");
    if (pin) points[p.key] = pin;
  }
  const rest = places.filter((p) => !points[p.key]);

  const countries = await tripCountries([trip.arrival_location, trip.departure_location]);
  const cities = [...new Set(rest.map((p) => p.city).filter(Boolean))];
  const centers = new Map<string, { lat: number; lng: number }>();
  await mapWithLimit(cities, GEOCODE_CONCURRENCY, async (city) => {
    const center = await lookUp(() => geocodeCity(city, countries));
    if (center) centers.set(city, center);
  });

  await mapWithLimit(rest, GEOCODE_CONCURRENCY, async (p) => {
    const center = centers.get(p.city);
    // Without its city, a venue could land anywhere in the world.
    points[p.key] = (center && (await lookUp(() => findVenue(p.venue, center)))) ?? null;
  });
  return { points, complete };
}

function formatDay(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
}

/** Places of a route belong to a stop, others to a day. */
function dayLabel(day: number, isRoute = false): string {
  if (isRoute) return `Stop ${day}`;
  return day === 0 ? "Before day 1" : `Day ${day}`;
}

export function ItineraryMapPage({ itineraryId, onBack }: { itineraryId: string; onBack: () => void }) {
  const navigate = useNavigate();
  const { session } = useSession();
  const confirm = useConfirm();
  const [itinerary, setItinerary] = useState<Trip | null>(null);
  const [offline, setOffline] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [tab, setTab] = useState<"plan" | "map">("plan");
  const [busy, setBusy] = useState<"share" | "public" | "copy" | null>(null);
  const [located, setLocated] = useState<Located[]>([]);
  const [missed, setMissed] = useState<TripPlace[]>([]);
  const [geocoding, setGeocoding] = useState(false);
  const [chosenDay, setActiveDay] = useState<number | "all">("all");
  const [params, setParams] = useSearchParams();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // Which day of cards is open. Null until the traveler picks one.
  const [planTab, setPlanTab] = useState<number | "tips" | null>(null);
  const star = useAddToMyMap();
  const planPanel = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const [map, setMap] = useState<MapboxMap | null>(null);
  const [layersReady, setLayersReady] = useState(false);
  const wide = useWide();
  const showPlan = wide || tab === "plan";
  const showMap = wide || tab === "map";

  // The map only exists while its panel is shown; forget it when it goes.
  useEffect(() => {
    if (showMap) return;
    setMap(null);
    setLayersReady(false);
    setSelectedKey(null);
  }, [showMap]);

  // ── Load the itinerary (RLS: own, or public) ─────────────────────────────
  useEffect(() => {
    let cancelled = false;
    if (!UUID_RE.test(itineraryId)) {
      setStatus("missing");
      return;
    }
    setStatus("loading");
    loadTrip(itineraryId).then((result) => {
      if (cancelled) return;
      if (result.status === "ready") {
        setItinerary(result.trip);
        setOffline(result.offline);
      }
      setStatus(result.status);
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
    const apply = (points: Points) => {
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
    const known = readCache(itinerary.id);
    const unknown = places.filter((p) => !(p.key in known));
    if (unknown.length === 0) {
      apply(known);
      return;
    }
    setGeocoding(true);
    geocodePlaces(itinerary, unknown)
      .then(({ points, complete }) => {
        if (cancelled) return;
        const all = { ...known, ...points };
        if (complete) writeCache(itinerary.id, all);
        apply(all);
      })
      .finally(() => { if (!cancelled) setGeocoding(false); });
    return () => { cancelled = true; };
  }, [itinerary, places]);

  const days = useMemo(() => tripDays(located), [located]);
  // A route shows the stop that is open, and the address holds it, so that the
  // phone's back button goes back one step.
  const route = itinerary?.trip_plan?.route;
  const spot = readSpot(params, route?.stops.length ?? 0);
  const activeDay = !route ? chosenDay : spot.stop !== null && days.includes(spot.stop + 1) ? spot.stop + 1 : "all";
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

  const plan = itinerary?.trip_plan ?? null;
  const openTab = planTab ?? (plan ? firstDayToShow(plan) : null);
  const openDay = plan?.days.find((d) => d.day === openTab);

  const openSpot = (next: RouteSpot) => {
    setSelectedKey(null);
    setParams(spotParams(next));
  };
  useEffect(() => { planPanel.current?.scrollTo?.({ top: 0 }); }, [spot.stop, spot.days]);

  /** The plan and the map follow each other's day. */
  const pickDay = (next: number | "all" | "tips") => {
    if (route) {
      openSpot({ stop: typeof next === "number" ? next - 1 : null, days: false });
      return;
    }
    if (next !== "all") {
      setPlanTab(next);
      planPanel.current?.scrollTo({ top: 0 });
    }
    if (next !== "tips") setActiveDay(next === "all" || days.includes(next) ? next : "all");
  };

  const showTab = (next: "plan" | "map") => setTab(next);

  const isOwner = Boolean(session && itinerary && itinerary.user_id === session.user.id);

  // ── Change the plan ──────────────────────────────────────────────────────
  const input = useMemo(() => (itinerary?.trip_plan ? tripInput(itinerary, itinerary.trip_plan) : null), [itinerary]);
  /** What the database has, to go back to when saving fails. */
  const stored = useRef<Trip | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef<Trip | null>(null);
  const changePlan = (next: TripPlan) => {
    if (!itinerary) return;
    const from = latest.current?.id === itinerary.id ? latest.current : itinerary;
    if (stored.current?.id !== itinerary.id) stored.current = from;
    const updated: Trip = { ...from, is_public: itinerary.is_public, trip_plan: next, markdown_content: planMarkdown(next) };
    latest.current = updated;
    setItinerary(updated);
    // One after the other, so that the last change is the one that stays.
    saving.current = saving.current.then(async () => {
      // A later change holds this one too.
      if (latest.current !== updated) return;
      try {
        await saveTripPlan(updated.id, next);
        stored.current = updated;
        keepOffline([updated]);
      } catch (e) {
        if (latest.current !== updated) return;
        const { trip_plan, markdown_content } = stored.current ?? updated;
        latest.current = null;
        setItinerary((now) => (now?.id === updated.id ? { ...now, trip_plan, markdown_content } : now));
        toast.error(errorMessage(e, "Could not save this change, so your trip is as it was"));
      }
    });
  };
  const editor = useTripEditor(plan, input, changePlan, itineraryId, itineraryId);

  const planning = useStopPlanning({ trip: itinerary, apply: changePlan, editor, spot, openSpot });

  // ── Share, public switch, save a copy ────────────────────────────────────
  async function setPublic(next: boolean): Promise<boolean> {
    if (!itinerary) return false;
    setBusy("public");
    try {
      await setItineraryPublic(itinerary.id, next);
      // The plan may have changed while this was on its way.
      setItinerary((now) => now && { ...now, is_public: next });
      keepOffline([{ ...(latest.current?.id === itinerary.id ? latest.current : itinerary), is_public: next }]);
      toast.success(next ? "Trip is public: anyone with the link can read it" : "Trip is private again");
      return true;
    } catch (e) {
      toast.error(errorMessage(e, "Could not change who can see this trip"));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function shareTrip() {
    if (!itinerary) return;
    if (!itinerary.is_public) {
      if (!isOwner) return;
      const ok = await confirm({
        title: "Make this trip public to share it?",
        message: "Anyone with the link can read the plan, and it shows on your profile. You can make it private again at any time.",
        confirmLabel: "Make public and share",
        cancelLabel: "Keep private",
      });
      if (!ok || !(await setPublic(true))) return;
    }
    setBusy("share");
    try {
      const method = await shareLink({
        url: tripShareUrl(itinerary.id),
        title: itinerary.title,
        text: `${itinerary.title} on nook`,
      });
      if (method) track("trip_shared", { method, owner: isOwner });
    } finally {
      setBusy(null);
    }
  }

  async function saveCopy() {
    if (!itinerary) return;
    if (!session) {
      promptSignIn("save a copy of this trip", (path) => navigate(path));
      return;
    }
    setBusy("copy");
    try {
      const id = await copyTrip(itinerary);
      track("trip_copied");
      toast.success("Saved to your trips. Change it as you like.");
      navigate(tripPath(id));
    } catch (e) {
      toast.error(errorMessage(e, "Could not save a copy"));
    } finally {
      setBusy(null);
    }
  }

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
          note: `${dayLabel(p.day, Boolean(route))} of "${itinerary.title}"`,
          source: "itinerary",
        });
      }
      if (todo.length === 0) toast.success("All these places are already on My Map");
      else toast.success(`Added ${todo.length} place${todo.length === 1 ? "" : "s"} to My Map`);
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
    <div className="flex flex-col h-[100dvh] bg-lace text-dusk">
      <PageHeader
        onBack={onBack}
        sticky={false}
        className="shrink-0 !text-dusk"
        title={itinerary?.title ?? "Loading trip…"}
        subtitle={
          dateRange || itinerary?.arrival_location
            ? [itinerary?.arrival_location, dateRange].filter(Boolean).join(" · ")
            : undefined
        }
        right={
          <>
            {(itinerary?.is_public || isOwner) && !offline && (
              <IconButton label="Share trip" onClick={shareTrip} disabled={busy !== null}>
                <ShareNetwork size={20} />
              </IconButton>
            )}
            <button
              type="button"
              onClick={addAllToMyMap}
              disabled={adding || located.length === 0}
              title="Add all to My Map"
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-full bg-brand-700 hover:bg-brand-800 text-white text-[13px] font-semibold border-none cursor-pointer disabled:opacity-50 disabled:cursor-default shrink-0"
            >
              <Star size={18} weight="fill" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{adding ? "Adding…" : "Add all to My Map"}</span>
              <span className="sm:hidden" aria-hidden="true">{adding ? "…" : "Save all"}</span>
            </button>
          </>
        }
      />

      {!wide && (
        <div className="px-4 pt-1 pb-3 bg-lace shrink-0">
          <div role="tablist" aria-label="Trip view" className="flex p-1 rounded-full bg-sand-100">
            {(["plan", "map"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                id={`trip-tab-${t}`}
                aria-selected={tab === t}
                aria-controls={`trip-panel-${t}`}
                onClick={() => showTab(t)}
                className={`flex-1 !min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full text-sm font-semibold border-none cursor-pointer transition-colors ${
                  tab === t ? "bg-white text-ink shadow-card" : "bg-transparent text-muted hover:text-ink"
                }`}
              >
                {t === "plan" ? <><ListBullets size={18} aria-hidden="true" /> Plan</> : <><MapTrifold size={18} aria-hidden="true" /> Map</>}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
      {showPlan && (
        <div
          ref={planPanel}
          id="trip-panel-plan"
          {...(wide ? { "aria-label": "Plan" } : { role: "tabpanel", "aria-labelledby": "trip-tab-plan" })}
          className="flex-1 min-h-0 overflow-y-auto bg-surface lg:flex-none lg:w-[480px] lg:border-r lg:border-sand-200"
        >
          {plan && !route && (
            <nav aria-label="Days" className="sticky top-0 z-10 flex gap-2 px-4 py-2 overflow-x-auto bg-surface border-b border-sand-200">
              {plan.days.map((d) => (
                <DayChip key={d.day} label={dayLabel(d.day)} active={openTab === d.day} onClick={() => pickDay(d.day)} />
              ))}
              {hasTips(plan) && <DayChip label="Tips" active={openTab === "tips"} onClick={() => pickDay("tips")} />}
            </nav>
          )}
          <div className="max-w-2xl mx-auto px-4 py-4">
            {itinerary && !plan && <TripFacts days={tripLength(itinerary)} places={located.length} geocoding={geocoding} pace={itinerary.travel_pace} />}
            {offline && (
              <p role="status" className="m-0 mb-3 px-3 py-2 rounded-xl bg-sand-100 border border-sand-200 text-[13px] text-ink">
                <WifiSlash size={14} className="inline align-[-2px] mr-1" aria-hidden="true" />You're offline. This is the copy saved on this device.
              </p>
            )}
            {status === "loading" && <p role="status" className="m-0 text-sm text-muted">Loading trip…</p>}
            {itinerary && !plan && <ItineraryPreview markdown={itinerary.markdown_content} isStreaming={false} />}
            {plan && route && itinerary && (
              <RouteView
                plan={plan}
                spot={spot}
                onSpot={openSpot}
                map={!wide && !offline && <RouteMap stops={route.stops} onOpen={() => showTab("map")} />}
                planning={isOwner && !offline ? planning : undefined}
                editor={isOwner && !offline ? editor : undefined}
                afterDay={(day) => isOwner && !offline && <RateDay tripId={itinerary.id} day={day} />}
              />
            )}
            {plan?.planner && !route && <PlannerBadge planner={plan.planner} className="mb-3" />}
            {plan && !route && openDay && <TripDayPage plan={plan} day={openDay} editor={isOwner && !offline ? editor.forDay(openDay) : undefined} {...star} />}
            {itinerary && plan && !route && openDay && isOwner && !offline && <RateDay tripId={itinerary.id} day={openDay} />}
            {plan && !route && openTab === "tips" && <TripTips plan={plan} />}

            {plan && itinerary && (
              <button
                type="button"
                onClick={() => downloadCalendar(plan, itinerary.id)}
                className="w-full mt-4 px-4 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full border border-sand-200 bg-white text-ink text-sm font-semibold cursor-pointer hover:bg-sand-50"
              >
                <CalendarPlus size={18} aria-hidden="true" />Add trip to your calendar
              </button>
            )}

            {itinerary && !offline && (
              <div className="flex flex-col gap-2 border-t border-sand-200 mt-4 pt-4 pb-6">
                {isOwner ? (
                  <label className="flex items-start gap-3 px-3 py-3 rounded-xl bg-sand-50 border border-black/[0.06] cursor-pointer">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={itinerary.is_public}
                      disabled={busy === "public"}
                      onChange={(e) => setPublic(e.target.checked)}
                      className="mt-0.5 w-5 h-5 cursor-pointer accent-brand-700"
                    />
                    <span className="flex-1 text-[13px]">
                      <span className="font-semibold block">
                        {itinerary.is_public ? "Public: anyone with the link can read it" : "Private: only you can see it"}
                      </span>
                      <span className="text-xs text-muted block mt-0.5">
                        Public trips show on your profile and can be copied by other travelers.
                      </span>
                    </span>
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={saveCopy}
                    disabled={busy !== null}
                    className="w-full px-4 py-3 min-h-[52px] rounded-full bg-brand-700 hover:bg-brand-800 text-white font-semibold text-sm border-none cursor-pointer disabled:opacity-60"
                  >
                    {busy === "copy" ? "Saving…" : "Save a copy to my trips"}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {showMap && (
      <div className="flex-1 min-h-0 flex flex-col">
      {days.length > 1 && (
        <nav aria-label={route ? "Filter by stop" : "Filter by day"} className="flex gap-2 px-4 py-2 overflow-x-auto bg-surface border-b border-sand-200 shrink-0">
          <DayChip label={route ? "All stops" : "All days"} active={activeDay === "all"} onClick={() => pickDay("all")} />
          {days.map((d) => (
            <DayChip
              key={d}
              label={route ? `${d}. ${route.stops[d - 1]?.town}` : dayLabel(d)}
              color={dayColor(d)}
              active={activeDay === d}
              onClick={() => pickDay(d)}
            />
          ))}
        </nav>
      )}

      <div
        id="trip-panel-map"
        {...(wide ? { "aria-label": "Map" } : { role: "tabpanel", "aria-labelledby": "trip-tab-map" })}
        className="relative flex-1 min-h-0"
      >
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
                <p className="m-0 text-xs text-muted">{dayLabel(selected.day, Boolean(route))}{selected.city ? ` · ${selected.city}` : ""}</p>
                {selected.context && <p className="m-0 mt-1.5 text-[13px] leading-snug">{selected.context}</p>}
              </div>
              <button
                type="button"
                onClick={() => setSelectedKey(null)}
                aria-label="Close"
                className="w-9 h-9 !p-0 !min-h-0 inline-flex items-center justify-center rounded-full border-none bg-transparent hover:bg-dusk/[0.08] text-dusk/70 cursor-pointer shrink-0"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <a
              href={getMapsUrl(selected.lat, selected.lng, selected.label)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2.5 inline-flex items-center gap-1 text-[13px] font-semibold text-brand-700"
            >
              <NavigationArrow size={14} aria-hidden="true" /> Open in Maps
            </a>
          </div>
        )}
      </div>

      {located.length > 0 && (
        <section aria-label="Places" className="max-h-[32vh] overflow-y-auto bg-surface border-t border-sand-200 shrink-0">
          <ol className="m-0 p-0 list-none">
            {numbered
              .filter((p) => activeDay === "all" || p.day === activeDay)
              .map((p) => (
                <li key={p.key}>
                  <button
                    type="button"
                    onClick={() => focus(p)}
                    className={`w-full !justify-start flex items-center gap-3 px-4 py-2.5 text-left border-none rounded-none cursor-pointer ${p.key === selectedKey ? "bg-brand/10" : "bg-surface hover:bg-brand/[0.05]"}`}
                  >
                    <span
                      className="w-6 h-6 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: dayColor(p.day) }}
                    >
                      {p.num}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold truncate">{p.label}</span>
                      <span className="block text-xs text-muted">{dayLabel(p.day, Boolean(route))}</span>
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
      )}
      </div>
      {plan && input && <TripEditSheet editor={editor} plan={plan} trip={input} />}
    </div>
  );
}

/** Days are counted from the dates; fall back to the plan's "Day N" headings. */
function tripLength(t: Trip): number | null {
  if (t.start_date && t.end_date) {
    const ms = Date.parse(t.end_date) - Date.parse(t.start_date);
    if (Number.isFinite(ms) && ms >= 0) return Math.round(ms / 86_400_000) + 1;
  }
  const n = (t.markdown_content.match(/^#{1,3}\s*Day\s+\d+/gim) ?? []).length;
  return n || null;
}

/** Small facts row at the top of the plan: length, places on the map, pace. */
function TripFacts({ days, places, geocoding, pace }: { days: number | null; places: number; geocoding: boolean; pace?: string | null }) {
  const facts = [
    days ? `${days} day${days === 1 ? "" : "s"}` : null,
    geocoding ? "Finding places…" : places ? `${places} place${places === 1 ? "" : "s"} on the map` : null,
    pace ? `${pace[0].toUpperCase()}${pace.slice(1)} pace` : null,
  ].filter(Boolean) as string[];
  if (facts.length === 0) return null;
  return (
    <ul className="m-0 mb-4 p-0 list-none flex flex-wrap gap-2" aria-label="Trip facts">
      {facts.map((f) => (
        <li key={f} className="px-3 py-1.5 rounded-full bg-brand-50 text-brand-800 text-[13px] font-semibold">
          {f}
        </li>
      ))}
    </ul>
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

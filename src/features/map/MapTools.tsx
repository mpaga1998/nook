import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapboxMap } from "mapbox-gl";
import { toast } from "sonner";
import type { Pin } from "../pins/pinTypes";
import { CategoryIcon } from "../../components/ui";
import { Crosshair, ListBullets, MapTrifold, Star, X } from "@phosphor-icons/react";
import { searchPlaces, type PlaceResult } from "../../lib/mapbox";
import { imgListThumb } from "../../lib/imageTransforms";
import { matchPins, pinsInView } from "./pinSearch";

/**
 * Map browsing tools (road to 5/5, batch 4): search the map, jump to where
 * you are, and list what's in view. Each tool is a small overlay on the map.
 */

const SEARCH_DEBOUNCE_MS = 300;

// --- Search -----------------------------------------------------------------

export function MapSearch({
  map,
  pins,
  onSelectPin,
}: {
  map: MapboxMap | null;
  pins: Pin[];
  onSelectPin: (pin: Pin) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [places, setPlaces] = useState<PlaceResult[]>([]);
  const boxRef = useRef<HTMLDivElement | null>(null);

  const pinMatches = useMemo(() => matchPins(pins, query), [pins, query]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setPlaces([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const c = map?.getCenter();
      const found = await searchPlaces(q, c ? { lng: c.lng, lat: c.lat } : undefined);
      if (!cancelled) setPlaces(found);
    }, SEARCH_DEBOUNCE_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, map]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function close() {
    setOpen(false);
    setQuery("");
    setPlaces([]);
  }

  function goToPlace(p: PlaceResult) {
    map?.flyTo({ center: [p.lng, p.lat], zoom: 13, essential: true });
    close();
  }

  function goToPin(pin: Pin) {
    onSelectPin(pin);
    close();
  }

  const hasResults = pinMatches.length > 0 || places.length > 0;

  return (
    <div ref={boxRef} className="absolute top-3 left-3 right-16 sm:right-auto sm:w-[340px] z-20">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (pinMatches[0]) goToPin(pinMatches[0]);
          else if (places[0]) goToPlace(places[0]);
        }}
      >
        <input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => { if (e.key === "Escape") close(); }}
          placeholder="Search places or pins"
          aria-label="Search places or pins on the map"
          className="w-full box-border px-3.5 py-2.5 rounded-full border border-black/[0.12] bg-white/95 shadow-[0_6px_18px_rgba(0,0,0,0.12)] text-sm text-ink outline-none focus:border-brand"
        />
      </form>
      {open && hasResults && (
        <ul
          role="listbox"
          aria-label="Search results"
          className="m-0 mt-1.5 p-1 list-none rounded-xl bg-white shadow-[0_10px_30px_rgba(0,0,0,0.16)] border border-black/[0.06] max-h-[50vh] overflow-y-auto"
        >
          {pinMatches.map((pin) => (
            <li key={`pin-${pin.id}`} role="option" aria-selected={false}>
              <button
                type="button"
                onClick={() => goToPin(pin)}
                className="w-full text-left px-3 py-2 rounded-lg border-none bg-transparent hover:bg-brand/10 cursor-pointer text-sm text-ink"
              >
                <CategoryIcon category={pin.category} size={16} className="inline mr-1.5 align-[-3px] text-brand-700" />
                <span className="font-semibold">{pin.title}</span>
                <span className="ml-1.5 text-xs text-sand-500">pin</span>
              </button>
            </li>
          ))}
          {places.map((p) => (
            <li key={`place-${p.id}`} role="option" aria-selected={false}>
              <button
                type="button"
                onClick={() => goToPlace(p)}
                className="w-full text-left px-3 py-2 rounded-lg border-none bg-transparent hover:bg-brand/10 cursor-pointer text-sm text-ink truncate"
              >
                <MapTrifold size={16} className="inline mr-1.5 align-[-3px] text-muted" aria-hidden="true" />
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- Near me ------------------------------------------------------------------

export function NearMeButton({ map }: { map: MapboxMap | null }) {
  const [busy, setBusy] = useState(false);

  function locate() {
    if (!map) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("Your browser can't share your location.");
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false);
        map.flyTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 14, essential: true });
      },
      (err) => {
        setBusy(false);
        toast.error(
          err.code === err.PERMISSION_DENIED
            ? "Location is blocked. Allow it in your browser settings to use Near me."
            : "Couldn't find your location. Try again in a moment."
        );
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 }
    );
  }

  return (
    <button
      type="button"
      onClick={locate}
      disabled={busy}
      aria-label="Near me"
      title="Near me"
      className="absolute right-4 bottom-[8.5rem] z-10 w-11 h-11 !p-0 rounded-full text-ink bg-white shadow-[0_2px_8px_rgba(0,0,0,0.22)] border border-black/[0.08] flex items-center justify-center hover:bg-sand-50 active:scale-95 transition-transform cursor-pointer disabled:cursor-wait"
    >
      <Crosshair size={22} aria-hidden="true" className={busy ? "animate-pulse" : ""} />
    </button>
  );
}

// --- List of pins in view -------------------------------------------------------

function useMapBounds(map: MapboxMap | null) {
  const [bounds, setBounds] = useState<{ west: number; south: number; east: number; north: number } | null>(null);
  useEffect(() => {
    if (!map) return;
    const update = () => {
      const b = map.getBounds();
      if (b) setBounds({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    };
    update();
    map.on("moveend", update);
    return () => { map.off("moveend", update); };
  }, [map]);
  return bounds;
}

export function PinListPanel({
  map,
  pins,
  isMobile,
  onSelectPin,
}: {
  map: MapboxMap | null;
  pins: Pin[];
  isMobile: boolean;
  onSelectPin: (pin: Pin) => void;
}) {
  // Wide screens (lg+) start with the list docked open beside the map.
  const [open, setOpen] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(min-width: 1024px)").matches === true,
  );
  const bounds = useMapBounds(map);
  const visible = useMemo(() => pinsInView(pins, bounds), [pins, bounds]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="List of pins in view"
        className="absolute right-4 bottom-[11.5rem] z-10 h-11 px-3.5 rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.22)] border border-black/[0.08] flex items-center gap-1.5 text-[13px] font-semibold text-ink hover:bg-sand-50 cursor-pointer"
      >
        <ListBullets size={18} aria-hidden="true" /> List {visible.length}
      </button>

      {open && (
        <section
          aria-label="Pins in view"
          className={
            isMobile
              ? "absolute inset-x-0 bottom-0 z-30 max-h-[55vh] flex flex-col rounded-t-2xl bg-white shadow-[0_-8px_30px_rgba(0,0,0,0.18)]"
              : "absolute top-16 left-3 bottom-3 z-30 w-[340px] flex flex-col rounded-2xl bg-white shadow-[0_10px_30px_rgba(0,0,0,0.18)]"
          }
        >
          <header className="flex items-center justify-between px-4 pt-3 pb-2 border-b border-black/[0.06]">
            <h2 className="m-0 text-sm font-bold text-ink">
              {visible.length === 0 ? "No pins in view" : `${visible.length} ${visible.length === 1 ? "pin" : "pins"} in view`}
            </h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close list"
              className="border-none bg-transparent cursor-pointer w-11 h-11 !p-0 rounded-full flex items-center justify-center text-ink hover:bg-dusk/[0.08]"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </header>
          {visible.length === 0 ? (
            <p className="m-0 px-4 py-4 text-sm text-sand-600">Zoom out or move the map to see pins here.</p>
          ) : (
            <ul className="m-0 p-1.5 list-none overflow-y-auto">
              {visible.map((pin) => (
                <li key={pin.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPin(pin);
                      if (isMobile) setOpen(false);
                    }}
                    className="w-full flex gap-3 items-center text-left p-2 rounded-xl border-none bg-transparent hover:bg-brand/10 cursor-pointer"
                  >
                    {pin.imageUrls && pin.imageUrls[0] ? (
                      <img src={imgListThumb(pin.imageUrls[0])} alt="" loading="lazy" className="w-12 h-12 rounded-lg object-cover shrink-0" />
                    ) : (
                      <span aria-hidden="true" className="w-12 h-12 rounded-lg bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
                        <CategoryIcon category={pin.category} size={22} />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block font-semibold text-sm text-ink truncate">{pin.title}</span>
                      <span className="block text-xs text-sand-600 truncate">
                        {pin.description || "No description"}
                      </span>
                      {pin.bookmarkCount > 0 && (
                        <span className="flex items-center gap-1 text-xs font-semibold text-brand-700"><Star size={12} weight="fill" aria-hidden="true" />Saved by {pin.bookmarkCount}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

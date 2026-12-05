// Dev/preview-only page for checking the map's look without signing in.
// Mounted at /dev/map-lab by main.tsx, and only when the build is a local dev
// build or a Vercel preview (never in production). It renders the real
// MapCanvas + PinLayer with fixed sample pins around Lisbon, so screenshots
// of the map style and pin mark are repeatable.

import { PIN_CATEGORIES } from "../pins/categories";
import { useEffect, useMemo, useState } from "react";
import type { Map as MapboxMap } from "mapbox-gl";
import { MapCanvas } from "../map/MapCanvas";
import { PinLayer } from "../map/PinLayer";
import { PIN_INTERACTIVE_LAYERS } from "../map/pinLayerIds";
import type { Pin, PinCategory } from "../pins/pinTypes";

const CATS: PinCategory[] = PIN_CATEGORIES.map((c) => c.value);

// Deterministic pseudo-random so every screenshot shows the same pins.
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function samplePins(): Pin[] {
  const r = rng(42);
  const pins: Pin[] = [];
  // A spread of single pins across central Lisbon, plus a tight group in
  // Bairro Alto so a cluster shows at city zoom.
  for (let i = 0; i < 60; i++) {
    const grouped = i < 18;
    const lng = grouped ? -9.1445 + (r() - 0.5) * 0.004 : -9.18 + r() * 0.09;
    const lat = grouped ? 38.7125 + (r() - 0.5) * 0.003 : 38.695 + r() * 0.06;
    pins.push({
      id: `lab-${i}`,
      title: `Sample pin ${i + 1}`,
      description: "A sample pin for the map lab.",
      category: CATS[i % CATS.length],
      lat,
      lng,
      createdByLabel: i % 7 === 0 ? "Hostel" : "Traveler",
      createdByType: i % 7 === 0 ? "hostel" : "traveler",
      createdById: "lab",
      createdByAge: null,
      createdByHandle: null,
      likesCount: 0,
      dislikesCount: 0,
      bookmarkCount: 0,
      reportCount: 0,
      commentCount: 0,
      tips: [],
      imageUrls: [],
      createdAt: new Date(0).toISOString(),
    } as Pin);
  }
  return pins;
}

const noop = () => {};

export function MapLab() {
  const [map, setMap] = useState<MapboxMap | null>(null);
  const [selected, setSelected] = useState<Pin | null>(null);
  const [myMap, setMyMap] = useState(
    () => new URLSearchParams(window.location.search).get("mode") === "mymap",
  );
  const pins = useMemo(() => samplePins(), []);
  const visited = useMemo(() => new Set(pins.filter((_, i) => i % 3 === 0).map((p) => p.id)), [pins]);

  // Expose the map for automated checks (zoom sweeps for the flicker test).
  useEffect(() => {
    if (map) (window as unknown as { __labMap?: MapboxMap }).__labMap = map;
  }, [map]);

  return (
    <div style={{ position: "fixed", inset: 0, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: 8, padding: 8, alignItems: "center", fontSize: 14 }}>
        <strong>Map lab</strong>
        <button type="button" onClick={() => setMyMap(false)} disabled={!myMap}>Community pins</button>
        <button type="button" onClick={() => setMyMap(true)} disabled={myMap}>My Map pins</button>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <MapCanvas
          initialCenter={{ lng: -9.142, lat: 38.716 }}
          onMapReady={setMap}
          interactiveLayers={PIN_INTERACTIVE_LAYERS}
        />
        <PinLayer
          map={map}
          pins={pins}
          selectedPin={selected}
          onSelect={setSelected}
          onCloseSelection={() => setSelected(null)}
          currentUserId={null}
          onReact={noop}
          onShowTips={noop}
          onShowImages={noop}
          onRequestDelete={noop}
          isMyMapMode={myMap}
          visitedSavedIds={myMap ? visited : undefined}
        />
      </div>
    </div>
  );
}

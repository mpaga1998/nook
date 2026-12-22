import { useEffect, useRef } from "react";
import type { Map as MapboxMap, GeoJSONSource, MapLayerMouseEvent, ExpressionSpecification } from "mapbox-gl";
import Supercluster from "supercluster";
import type { Pin } from "../pins/pinTypes";
import { MOBILE_BREAKPOINT } from "./mapConstants";
import { PinPopup, type ListPicker, type PublicState } from "./PinPopup";
import { PinSheet } from "./PinSheet";
import { CLUSTER_COLORS } from "./mapTheme";
import { addPinImages, pinCategoryKey, pinImageId, type PinTone } from "./pinMark";
import { L_CLUSTERS, L_CLUSTER_COUNT, L_CLUSTER_HALO, L_UNCLUSTERED } from "./pinLayerIds";

// Two plain (non-clustering) GeoJSON sources — populated by Supercluster running in JS.
const SRC_CLUSTERS = "pins-clusters-src";
const SRC_POINTS = "pins-points-src";


/** Properties stored on each input point feature for the Supercluster index. */
type PinProps = {
  pinId: string;
  /** Image id of the pin mark (tone × category), see pinMark.ts. */
  markId: string;
};

export type PinLayerProps = {
  map: MapboxMap | null;
  pins: Pin[];
  selectedPin: Pin | null;
  onSelect: (pin: Pin) => void;
  onCloseSelection: () => void;

  currentUserId: string | null;
  onReact: (pin: Pin, kind: "like" | "dislike") => void | Promise<void>;
  onShowTips: (tips: string[]) => void;
  onShowImages: (urls: string[]) => void;
  onRequestDelete: (pin: Pin) => void;
  /** Own pins only: open the edit form. */
  onRequestEdit?: (pin: Pin) => void;

  /** When true, all pins are My Map saved places — suppresses community UI. */
  isMyMapMode?: boolean;
  /** IDs of saved places that are marked visited (for distinct marker color). */
  visitedSavedIds?: Set<string>;
  /** Community pin IDs the user has already saved to My Map (drives ★ state). */
  savedPinIds?: Set<string>;
  /** Fires when user saves a community pin to My Map. */
  onSaveToMyMap?: (pin: Pin) => void | Promise<void>;
  /**
   * Open a public profile. The popup is a separate React root (outside the
   * router), so navigation comes in as a callback.
   */
  onOpenProfile?: (handle: string) => void;
  /** Batch 10: trip-list picker for a pin, when it is (or is saved as) a My Map place. */
  listPickerFor?: (pin: Pin) => ListPicker | undefined;
  /** My Map: whether the place can be made public, or already is. */
  publicStateFor?: (pin: Pin) => PublicState | undefined;
};

/**
 * Supercluster-based pin rendering — replaces the HTML-marker and cluster:true
 * approaches that both suffered from Mapbox's async cluster-recompute gap.
 *
 * Architecture:
 *   scRef holds a Supercluster index loaded with all pins. updateClusters()
 *   runs synchronously: getClusters() → split into cluster vs point features →
 *   setData on two plain GeoJSON sources → Mapbox re-renders instantly.
 *   Called on integer-zoom crossings, moveend, and whenever pins change.
 *   No HTML markers, no reconciliation loop, no flicker.
 */
export function PinLayer({
  map,
  pins,
  selectedPin,
  onSelect,
  onCloseSelection,
  currentUserId,
  onReact,
  onShowTips,
  onShowImages,
  onRequestDelete,
  onRequestEdit,
  isMyMapMode = false,
  visitedSavedIds,
  savedPinIds,
  onSaveToMyMap,
  onOpenProfile,
  listPickerFor,
  publicStateFor,
}: PinLayerProps) {
  const listPickerForRef = useRef(listPickerFor);
  useEffect(() => { listPickerForRef.current = listPickerFor; }, [listPickerFor]);
  const onOpenProfileRef = useRef(onOpenProfile);
  useEffect(() => { onOpenProfileRef.current = onOpenProfile; }, [onOpenProfile]);
  const openProfile = (handle: string) => onOpenProfileRef.current?.(handle);
  // Refs kept fresh so the once-registered map listeners resolve latest values.
  const pinsRef = useRef<Pin[]>(pins);
  const onSelectRef = useRef(onSelect);
  useEffect(() => { pinsRef.current = pins; }, [pins]);
  useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);

  const isMyMapModeRef = useRef(isMyMapMode);
  const visitedSavedIdsRef = useRef(visitedSavedIds ?? new Set<string>());
  useEffect(() => { isMyMapModeRef.current = isMyMapMode; }, [isMyMapMode]);
  useEffect(() => { visitedSavedIdsRef.current = visitedSavedIds ?? new Set(); }, [visitedSavedIds]);

  // Supercluster index — rebuilt whenever pins change.
  const scRef = useRef<Supercluster<PinProps>>(
    new Supercluster<PinProps>({ radius: 50, maxZoom: 14 })
  );
  // Tracks last integer zoom so we only re-cluster on zoom-level changes.
  const lastZoomRef = useRef<number>(-1);
  // Signature of the pins loaded into the index, and of what each GL source
  // currently holds. Used to skip no-op reloads: every setData() makes Mapbox
  // re-tile the source and re-place its symbols, which shows as a flicker,
  // and the pin fetch hands us a new (often identical) array after every pan.
  const inputSigRef = useRef<string>("");
  const sourceSigRef = useRef<{ clusters: string; points: string }>({ clusters: "", points: "" });
  // Callable ref so the data-sync effect can trigger an update after rebuilding
  // the index, without depending on the install effect's closure.
  const updateClustersRef = useRef<(() => void) | null>(null);
  // Stash listeners for cleanup.
  const renderListenerRef = useRef<(() => void) | null>(null);
  // Stash the unclustered-click handler for cleanup.
  const unclusteredClickRef = useRef<((e: MapLayerMouseEvent) => void) | null>(null);

  // --- Install sources + GL layers once map style is ready. ---------------
  useEffect(() => {
    if (!map) return;

    let destroyed = false;

    const updateClusters = () => {
      if (!map.getSource(SRC_CLUSTERS)) return;
      const zoom = Math.floor(map.getZoom());
      lastZoomRef.current = zoom;

      // World bbox — Mapbox handles viewport culling on the GL side.
      // getClusters() is synchronous: no async gap, no flicker.
      const all = scRef.current.getClusters([-180, -85, 180, 85], zoom);
      const isCluster = (f: (typeof all)[number]) =>
        (f.properties as { cluster?: boolean } | null)?.cluster === true;
      const clusterFeats = all.filter(isCluster);
      const pointFeats = all.filter((f) => !isCluster(f));

      // Only push data that actually changed (see sourceSigRef).
      const clusterSig = featuresSignature(clusterFeats);
      const pointSig = featuresSignature(pointFeats);
      if (clusterSig !== sourceSigRef.current.clusters) {
        (map.getSource(SRC_CLUSTERS) as GeoJSONSource).setData({
          type: "FeatureCollection",
          features: clusterFeats as GeoJSON.Feature[],
        });
        sourceSigRef.current.clusters = clusterSig;
      }
      if (pointSig !== sourceSigRef.current.points) {
        (map.getSource(SRC_POINTS) as GeoJSONSource).setData({
          type: "FeatureCollection",
          features: pointFeats as GeoJSON.Feature[],
        });
        sourceSigRef.current.points = pointSig;
      }
    };

    updateClustersRef.current = updateClusters;

    const install = () => {
      if (destroyed || map.getSource(SRC_CLUSTERS)) return;

      // Load all current pins into the index before adding sources.
      const input = pinsToInput(pinsRef.current, isMyMapModeRef.current, visitedSavedIdsRef.current);
      scRef.current.load(input);
      inputSigRef.current = featuresSignature(input);
      sourceSigRef.current = { clusters: "", points: "" };

      map.addSource(SRC_CLUSTERS, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addSource(SRC_POINTS, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      // ── Cluster layers ──────────────────────────────────────────────
      // Soft halo behind each bubble, then the bubble, then the count.
      const clusterRadius: ExpressionSpecification = [
        "step", ["get", "point_count"],
        17, 10, 21, 50, 26,
      ];
      map.addLayer({
        id: L_CLUSTER_HALO,
        type: "circle",
        source: SRC_CLUSTERS,
        slot: "top",
        paint: {
          "circle-color": [
            "step", ["get", "point_count"],
            CLUSTER_COLORS.small, 10,
            CLUSTER_COLORS.medium, 50,
            CLUSTER_COLORS.large,
          ],
          "circle-opacity": 0.22,
          "circle-radius": ["+", clusterRadius, 7],
        },
      });

      map.addLayer({
        id: L_CLUSTERS,
        type: "circle",
        source: SRC_CLUSTERS,
        slot: "top",
        paint: {
          "circle-color": [
            "step", ["get", "point_count"],
            CLUSTER_COLORS.small, 10,
            CLUSTER_COLORS.medium, 50,
            CLUSTER_COLORS.large,
          ],
          "circle-radius": clusterRadius,
          "circle-stroke-width": 2.5,
          "circle-stroke-color": CLUSTER_COLORS.outline,
        },
      });

      map.addLayer({
        id: L_CLUSTER_COUNT,
        type: "symbol",
        source: SRC_CLUSTERS,
        slot: "top",
        layout: {
          "text-field": ["to-string", ["get", "point_count_abbreviated"]],
          "text-size": 13,
          "text-font": ["DIN Pro Bold", "Arial Unicode MS Bold"],
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: { "text-color": CLUSTER_COLORS.text },
      });

      // ── Individual pins: the nook pin mark ──────────────────────────
      // Mapbox GL renders text with SDF glyphs, which can't show colour
      // emoji, so each tone × category mark is pre-drawn to a canvas and
      // registered as an image (pinMark.ts); the layer picks one by id.
      addPinImages(map);
      map.addLayer({
        id: L_UNCLUSTERED,
        type: "symbol",
        source: SRC_POINTS,
        slot: "top",
        layout: {
          "icon-image": ["get", "markId"],
          "icon-anchor": "bottom",
          "icon-allow-overlap": true,
          // Basemap labels give way to pins rather than drawing over them.
          "icon-ignore-placement": false,
          "icon-pitch-alignment": "viewport",
        },
      });

      // ── Cluster click → zoom in (synchronous expansion zoom) ────────────
      const onClusterClick = (e: MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        if (!feat?.properties) return;
        const clusterId = feat.properties.cluster_id as number | undefined;
        if (clusterId == null) return;
        const coords = (feat.geometry as GeoJSON.Point).coordinates as [number, number];
        try {
          const expansionZoom = scRef.current.getClusterExpansionZoom(clusterId);
          map.easeTo({ center: coords, zoom: expansionZoom, duration: 400 });
        } catch { /* stale cluster_id — safe to ignore */ }
      };
      map.on("click", L_CLUSTERS, onClusterClick);

      map.on("mouseenter", L_CLUSTERS, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", L_CLUSTERS, () => { map.getCanvas().style.cursor = ""; });

      // ── Unclustered pin click → select ──────────────────────────────
      const onUnclusteredClick = (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (!f?.properties) return;
        const pinId = f.properties.pinId as string | undefined;
        if (!pinId) return;
        const pin = pinsRef.current.find((p) => p.id === pinId);
        if (pin) onSelectRef.current(pin);
      };
      map.on("click", L_UNCLUSTERED, onUnclusteredClick);
      map.on("mouseenter", L_UNCLUSTERED, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", L_UNCLUSTERED, () => { map.getCanvas().style.cursor = ""; });
      unclusteredClickRef.current = onUnclusteredClick;

      // ── Re-cluster on any rendered-frame zoom change ────────────────────
      // Using the "render" event (fires every frame) instead of "zoom" /
      // "zoomend" is more reliable: Mapbox doesn't guarantee that "zoom"
      // fires during programmatic animations on all platforms, and "zoomend"
      // can be missed when a new animation starts before the previous one
      // settles. With the integer-zoom guard, setData is only called at zoom
      // crossings (≈14 times per full zoom-level sweep) — cheap enough.
      // No moveend re-cluster: clusters cover the whole world, so a pan
      // alone never changes them (it used to re-push identical data on every
      // pan, which re-tiled the sources and made the pins flicker).
      const onRender = () => {
        const iz = Math.floor(map.getZoom());
        if (iz !== lastZoomRef.current) updateClusters();
      };
      map.on("render", onRender);
      renderListenerRef.current = onRender;

      // Initial population.
      updateClusters();
    };

    if (map.isStyleLoaded()) install();
    else map.once("load", install);

    return () => {
      destroyed = true;
      try {
        const onClick = unclusteredClickRef.current;
        if (onClick) {
          map.off("click", L_UNCLUSTERED, onClick);
        }
        const onRender = renderListenerRef.current;
        if (onRender) map.off("render", onRender);
        if (map.getLayer(L_UNCLUSTERED)) map.removeLayer(L_UNCLUSTERED);
        if (map.getLayer(L_CLUSTER_COUNT)) map.removeLayer(L_CLUSTER_COUNT);
        if (map.getLayer(L_CLUSTERS)) map.removeLayer(L_CLUSTERS);
        if (map.getLayer(L_CLUSTER_HALO)) map.removeLayer(L_CLUSTER_HALO);
        if (map.getSource(SRC_POINTS)) map.removeSource(SRC_POINTS);
        if (map.getSource(SRC_CLUSTERS)) map.removeSource(SRC_CLUSTERS);
      } catch { /* style/map already gone */ }
    };
  }, [map]);

  // --- Data sync: rebuild Supercluster index and refresh whenever pins change.
  // Reset lastZoomRef so the render-event guard treats the next frame as a
  // zoom change and forces setData even if the integer zoom didn't move.
  // Without this, a pin fetch that completes while the map is idle would load
  // new data into the Supercluster index but never push it to the GL sources.
  useEffect(() => {
    if (!map) return;
    // Read the props directly: this effect can run before the ref-sync
    // effects above in the same commit, so the refs may still be stale.
    const input = pinsToInput(pins, isMyMapMode, visitedSavedIds ?? new Set());
    const sig = featuresSignature(input);
    // The pin fetch re-runs after every pan and usually returns the same
    // pins in a new array; rebuilding then would only cause a flicker.
    if (sig === inputSigRef.current) return;
    inputSigRef.current = sig;
    scRef.current.load(input);
    lastZoomRef.current = -1; // force render-loop to call updateClusters()
    updateClustersRef.current?.();
  }, [map, pins, isMyMapMode, visitedSavedIds]);

  // --- Camera: bring the selected pin into the part of the map the sheet
  // leaves free. On phones the sheet covers the bottom ~70%, so the pin goes
  // to ~20% from the top; on wider screens the panel sits on the right, so
  // the pin moves left of centre. Done with `offset` (one-off), not
  // `padding`, which would stay on the camera for every later move.
  useEffect(() => {
    if (!map || !selectedPin) return;
    const canvas = map.getCanvas();
    const h = canvas.clientHeight || window.innerHeight;
    const isMobile = window.innerWidth < MOBILE_BREAKPOINT;
    map.easeTo({
      center: [selectedPin.lng, selectedPin.lat],
      duration: 400,
      offset: isMobile ? [0, Math.round(h * 0.2 - h / 2)] : [-200, 0],
    });
    // Only when another pin is opened, not when the same pin's data refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selectedPin?.id]);

  if (!selectedPin) return null;
  const pin = selectedPin;
  return (
    <PinSheet key={pin.id} label={pin.title} onClose={onCloseSelection}>
      <PinPopup
        pin={pin}
        currentUserId={currentUserId}
        onReact={(kind) => onReact(pin, kind)}
        onShowTips={onShowTips}
        onShowImages={onShowImages}
        onRequestDelete={() => onRequestDelete(pin)}
        onRequestEdit={onRequestEdit ? () => onRequestEdit(pin) : undefined}
        isMyMapPin={isMyMapMode}
        isSavedOnMyMap={savedPinIds?.has(pin.id)}
        onSaveToMyMap={onSaveToMyMap ? () => onSaveToMyMap(pin) : undefined}
        onOpenProfile={openProfile}
        listPicker={listPickerFor?.(pin)}
        publicState={publicStateFor?.(pin)}
      />
    </PinSheet>
  );
}

/**
 * Cheap identity of a feature list: pin/cluster ids, mark, count and position.
 * Two lists with the same signature render identically.
 */
function featuresSignature(features: GeoJSON.Feature[]): string {
  const parts = features.map((f) => {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const [x, y] = (f.geometry as GeoJSON.Point).coordinates;
    return p.cluster
      ? `c${p.cluster_id}:${p.point_count}:${x.toFixed(6)},${y.toFixed(6)}`
      : `${p.pinId}:${p.markId}:${x.toFixed(6)},${y.toFixed(6)}`;
  });
  parts.sort();
  return parts.join("|");
}

/** Build the input feature array for Supercluster.load(). */
function pinsToInput(
  pins: Pin[],
  isMyMapMode: boolean,
  visitedSavedIds: Set<string>
): GeoJSON.Feature<GeoJSON.Point, PinProps>[] {
  return pins.map((p) => {
    const tone: PinTone = isMyMapMode
      ? visitedSavedIds.has(p.id) ? "myMapVisited" : "myMap"
      : p.createdByType === "hostel" ? "hostel" : "traveler";
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      properties: {
        pinId: p.id,
        markId: pinImageId(tone, pinCategoryKey(p.category)),
      },
    };
  });
}

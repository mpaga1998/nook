import { useEffect, useRef } from "react";
import mapboxgl, { Map as MapboxMap, LngLat } from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { DEFAULT_CENTER, DEFAULT_ZOOM } from "./mapConstants";
import { BASEMAP_CONFIG, BASEMAP_IMPORT_ID, MAP_FOG, MAP_STYLE_URL } from "./mapTheme";
import { mapQuality, PITCH_BY_QUALITY } from "./mapQuality";

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN as string;

const TERRAIN_EXAGGERATION = 1.3;
/** Below this zoom the map is a globe and the camera is levelled (pitch 0). */
const GLOBE_LEVEL_ZOOM = 4;
/** At or above this zoom an auto-levelled camera gets its pitch back. */
const GLOBE_RESTORE_ZOOM = 6;

export type MapCanvasProps = {
  initialCenter?: { lng: number; lat: number } | null;
  onMapReady: (map: MapboxMap) => void;
  onMapClick?: (lngLat: LngLat) => void;
  styleUrl?: string;
  terrain?: boolean;
  fog?: boolean;
  /**
   * Layer ids whose rendered features should swallow an empty-map click.
   * Used so clicks on cluster bubbles don't trigger the draft flow.
   */
  interactiveLayers?: string[];
};

export function MapCanvas({
  initialCenter,
  onMapReady,
  onMapClick,
  styleUrl = MAP_STYLE_URL,
  terrain = true,
  fog = true,
  interactiveLayers,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapboxMap | null>(null);

  const clickHandlerRef = useRef(onMapClick);
  useEffect(() => { clickHandlerRef.current = onMapClick; }, [onMapClick]);
  const interactiveLayersRef = useRef(interactiveLayers);
  useEffect(() => { interactiveLayersRef.current = interactiveLayers; }, [interactiveLayers]);

  useEffect(() => {
    if (mapRef.current) return;
    if (!containerRef.current) return;
    if (!mapboxgl.accessToken) {
      console.error("Missing VITE_MAPBOX_TOKEN in .env");
      return;
    }

    const center = initialCenter || DEFAULT_CENTER;
    // Speed C: phones get the lite map (no terrain or 3D buildings, less tilt).
    const lite = mapQuality() === "lite";
    const defaultPitch = PITCH_BY_QUALITY[lite ? "lite" : "full"];
    const useTerrain = terrain && !lite;

    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: styleUrl,
      // B4: nook colours for the Standard basemap, applied before the first
      // frame. Ignored by non-Standard styles passed via styleUrl.
      ...(styleUrl === MAP_STYLE_URL
        ? { config: { [BASEMAP_IMPORT_ID]: lite ? { ...BASEMAP_CONFIG, show3dObjects: false } : BASEMAP_CONFIG } }
        : {}),
      center: [center.lng, center.lat],
      zoom: DEFAULT_ZOOM,
      pitch: defaultPitch,
    });

    // Disable Mapbox's built-in doubleClickZoom so we own the full flow.
    // We re-implement zoom in onDblClick (toward cursor, same UX).
    // This removes ALL timing ambiguity: Mapbox's internal handler used to
    // race with our onDblClick timer and sometimes win.
    map.doubleClickZoom.disable();

    let pendingClick: ReturnType<typeof setTimeout> | null = null;
    let lastDblClickTime = -1000;

    const onClick = (e: mapboxgl.MapMouseEvent) => {
      // Belt-and-suspenders: if a dblclick fired recently, bail out here too.
      if (Date.now() - lastDblClickTime < 600) return;

      // Interactive-layer escape hatch — clicks on pins/clusters don't open draft.
      const layers = interactiveLayersRef.current;
      if (layers && layers.length) {
        const present = layers.filter((l) => map.getLayer(l));
        if (present.length) {
          const hits = map.queryRenderedFeatures(e.point, { layers: present });
          if (hits.length) return;
        }
      }
      if (pendingClick) clearTimeout(pendingClick);
      pendingClick = setTimeout(() => {
        pendingClick = null;
        // Re-check after the 400ms wait — dblclick might have arrived during it.
        if (Date.now() - lastDblClickTime < 600) return;
        clickHandlerRef.current?.(e.lngLat);
      }, 400);
    };

    const onDblClick = (e: mapboxgl.MapMouseEvent) => {
      lastDblClickTime = Date.now();
      // Cancel any pending single-click handler.
      if (pendingClick) { clearTimeout(pendingClick); pendingClick = null; }
      // Replicate doubleClickZoom: zoom +1 toward cursor.
      map.easeTo({ center: e.lngLat, zoom: map.getZoom() + 1, duration: 300 });
    };

    map.on("click", onClick);
    map.on("dblclick", onDblClick);

    // Keep the zoomed-out globe centred. With the default 30° pitch the
    // camera looks at the centre point at an angle, so at world zoom the
    // globe sits well below the middle of the screen. When a zoom settles
    // at globe scale we level the camera; when it settles back at street
    // scale we restore the pitch the user had (30° unless they changed it).
    let preferredPitch = defaultPitch;
    let autoLevelled = false;
    const onPitchEnd = () => {
      if (map.getZoom() >= GLOBE_LEVEL_ZOOM && !autoLevelled) preferredPitch = map.getPitch();
    };
    const onZoomEnd = () => {
      const z = map.getZoom();
      if (z < GLOBE_LEVEL_ZOOM && map.getPitch() > 0.5) {
        autoLevelled = true;
        map.easeTo({ pitch: 0, duration: 350 });
      } else if (z >= GLOBE_RESTORE_ZOOM && autoLevelled) {
        autoLevelled = false;
        map.easeTo({ pitch: preferredPitch, duration: 350 });
      }
    };
    map.on("pitchend", onPitchEnd);
    map.on("zoomend", onZoomEnd);

    map.on("load", () => {
      // Mapbox Standard ships its own terrain (on between zoom 6 and ~14);
      // the lite map turns it off as well as ours.
      if (lite) map.setTerrain(null);
      if (useTerrain) {
        if (!map.getSource("mapbox-dem")) {
          map.addSource("mapbox-dem", {
            type: "raster-dem",
            url: "mapbox://mapbox.mapbox-terrain-dem-v1",
            tileSize: 512,
            maxzoom: 14,
          });
        }
        map.setTerrain({ source: "mapbox-dem", exaggeration: TERRAIN_EXAGGERATION });
      }
      if (fog) {
        map.setFog(MAP_FOG);
      }
    });

    // Mapbox only listens for window resizes. When the container changes
    // size on its own (filter bar wrapping, mobile URL bar, fonts loading)
    // the canvas keeps its old size and the picture is drawn off-centre.
    const container = containerRef.current;
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(container);

    mapRef.current = map;
    onMapReady(map);

    return () => {
      resizeObserver.disconnect();
      if (pendingClick) clearTimeout(pendingClick);
      map.off("pitchend", onPitchEnd);
      map.off("zoomend", onZoomEnd);
      map.off("click", onClick);
      map.off("dblclick", onDblClick);
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Use w-full/h-full (not absolute/inset) so Mapbox resolves a real size from
  // the parent's flex track immediately — `absolute inset-0` on a grid/flex
  // child can compute to 0×0 at mount time on mobile, giving you a black canvas.
  return <div ref={containerRef} className="w-full h-full" />;
}

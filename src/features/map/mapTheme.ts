// B4: nook's map identity, built in code from the design tokens.
//
// The base map is Mapbox Standard, recoloured through its config properties
// (https://docs.mapbox.com/map-styles/standard/api/). Nothing here depends on
// a Studio style owned by a particular Mapbox account, so the look ships with
// the repo and works with any access token.
//
// Colours come from src/theme/palette.json, the same file Tailwind reads, so
// a palette change restyles the UI and the map together.

import palette from "../../theme/palette.json";

export const MAP_STYLE_URL = "mapbox://styles/mapbox/standard";

/** The Standard style's import id, used with map.setConfigProperty(). */
export const BASEMAP_IMPORT_ID = "basemap";

const m = palette.map;

/**
 * Config for the Standard basemap. Passed as the Map's `config` option so the
 * first frame already renders in nook colours (no restyle flash after load).
 */
export const BASEMAP_CONFIG: Record<string, string | number | boolean> = {
  theme: "default",
  lightPreset: "day",
  // DM Sans is not a Mapbox-hosted font; Manrope is the closest geometric
  // sans the Standard style offers. Uploading DM Sans to the Mapbox account
  // would let us switch this to "DM Sans".
  font: "Manrope",

  colorLand: m.land,
  colorWater: m.water,
  colorGreenspace: m.greenspace,
  colorBuildings: m.buildings,
  colorCommercial: m.commercial,
  colorEducation: m.education,
  colorMedical: m.medical,
  colorIndustrial: m.industrial,

  colorRoads: m.roads,
  colorTrunks: m.trunks,
  colorMotorways: m.motorways,

  colorPlaceLabels: palette.ink,
  colorRoadLabels: palette.map.roadLabels,
  colorAdminBoundaries: palette.dusk["300"],

  // Keep places discoverable but quiet: fewer POI labels, one brand colour
  // instead of Mapbox's rainbow of category colours, so nook's own pins lead.
  showPointOfInterestLabels: true,
  densityPointOfInterestLabels: 2,
  colorModePointOfInterestLabels: "single",
  colorPointOfInterestLabels: palette.pacific.DEFAULT,
  showTransitLabels: true,
  showPedestrianRoads: true,
  show3dObjects: true,
};

/** Atmosphere tuned to the palette (replaces the old pale-blue fog). */
export const MAP_FOG = {
  color: m.fog,
  "high-color": m.skyHigh,
  "space-color": m.skySpace,
  "horizon-blend": 0.04,
  "star-intensity": 0,
};

/** Pin colours by who made the pin. */
export const PIN_COLORS = {
  traveler: palette.brand.DEFAULT,
  hostel: palette.dusk.DEFAULT,
  myMap: palette.peach.DEFAULT,
  myMapVisited: palette.map.visitedPin,
  outline: palette.surface,
} as const;

/** Cluster bubble fills by size (small → large). */
export const CLUSTER_COLORS = {
  small: palette.brand["400"],
  medium: palette.brand["600"],
  large: palette.dusk.DEFAULT,
  outline: palette.surface,
  text: palette.surface,
} as const;

/**
 * One colour per itinerary day on the trip map (/trip/:id). Days past the
 * end of the list wrap around.
 */
export const DAY_COLORS: readonly string[] = [
  palette.brand["700"],
  palette.peach["700"],
  palette.dusk.DEFAULT,
  palette.pacific.DEFAULT,
  palette.peach.DEFAULT,
  palette.brand["900"],
  palette.dusk["300"],
];

export function dayColor(day: number): string {
  return DAY_COLORS[(Math.max(day, 1) - 1) % DAY_COLORS.length];
}

/** The line and the numbered dots of a trip planned by stops. */
export const ROUTE_COLORS = { line: palette.dusk.DEFAULT, text: palette.surface } as const;

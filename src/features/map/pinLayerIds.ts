/** Mapbox layer ids used by PinLayer. */
export const L_CLUSTERS = "pins-clusters";
export const L_CLUSTER_COUNT = "pins-cluster-count";
export const L_CLUSTER_HALO = "pins-clusters-halo";
// Native GL symbol layer for unclustered individual pins (the nook pin mark).
// NOTE: if you add a PinCategory, add its emoji to PIN_CATEGORY_EMOJI in
// pinMark.ts AND the categoryEmoji helper in mapConstants.ts.
export const L_UNCLUSTERED = "pins-points";

/** All layer ids that should swallow a map click (not trigger the draft flow). */
export const PIN_INTERACTIVE_LAYERS = [
  L_CLUSTER_HALO,
  L_CLUSTERS,
  L_CLUSTER_COUNT,
  L_UNCLUSTERED,
];

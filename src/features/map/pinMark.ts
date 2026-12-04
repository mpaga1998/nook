// B4: nook's custom pin mark.
//
// The pin body is the teardrop-and-needle mark from the nook logo (the same
// paths as the compass icon on InitialPage), filled with a tone that says who
// made the pin, with a white disc in the head that carries the category
// emoji. Each tone × category combination is drawn once to a canvas and
// registered as a Mapbox image, so the GL symbol layer just picks one by id.

import type { Map as MapboxMap } from "mapbox-gl";
import { PIN_COLORS } from "./mapTheme";

// nook logo mark, viewBox 0 0 400 500 (tip at the bottom centre).
const LOGO_PATHS = [
  "M199.85374,18.44993c-70.54955,0-130.90053,45.58634-153.14949,108.75948l150.35546,59.97013c23.43068-8.13731,46.86151-16.27463,70.29219-24.41178,20.44568-9.60174,40.39949-.2709,43.88289,10.97053,3.14734,10.15551-5.70655,26.52126-23.88896,32.91252-72.86679,23.89503-145.73374,47.7899-218.60053,71.68492,47.15138,94.80723,131.10844,203.21433,131.10844,203.21433,7.56488-9.0164,162.61081-211.47605,162.61081-300.78184S289.45205,20.33983,199.85374,18.44993Z",
  "M39.48382,155.73892c-1.27642,8.16344-1.94837,16.52095-1.94837,25.02931,0,15.72444,4.82824,34.97006,12.81564,56.05271,15.95023-5.6882,31.43659-11.3282,43.99828-16.07262l-54.86555-65.0094Z",
];

export type PinTone = keyof Omit<typeof PIN_COLORS, "outline">;

export const PIN_TONES: PinTone[] = ["traveler", "hostel", "myMap", "myMapVisited"];

// Keep in sync with PinCategory in pins/pinTypes.ts.
export const PIN_CATEGORY_EMOJI: Record<string, string> = {
  food: "🍽️",
  nightlife: "🍻",
  sight: "📸",
  shop: "🛍️",
  beach: "🏖️",
  other: "📍",
};

/** Category key used in the image id; unknown categories fall back to "other". */
export function pinCategoryKey(category: string): string {
  return category in PIN_CATEGORY_EMOJI ? category : "other";
}

export function pinImageId(tone: PinTone, categoryKey: string): string {
  return `nook-pin-${tone}-${categoryKey}`;
}

/** On-screen size of the mark in CSS pixels. */
const MARK_W = 34;
const MARK_H = 42;
/** Room around the mark for the outline and soft shadow. */
const PAD = 4;
const PIXEL_RATIO = 2;

// Geometry of the head, in logo (viewBox) units.
const HEAD_CX = 206;
const HEAD_CY = 178;
const BADGE_R = 110;

function drawPin(tone: PinTone, emoji: string): ImageData | null {
  const w = (MARK_W + PAD * 2) * PIXEL_RATIO;
  const h = (MARK_H + PAD * 2) * PIXEL_RATIO;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Map logo units → canvas pixels. The logo's ink spans ~x 37..362 and
  // y 18..500; fit that box into MARK_W × MARK_H.
  const scale = Math.min(
    (MARK_W * PIXEL_RATIO) / 330,
    (MARK_H * PIXEL_RATIO) / 485,
  );
  const ox = (w - 330 * scale) / 2 - 35 * scale;
  const oy = PAD * PIXEL_RATIO - 16 * scale;

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  const paths = LOGO_PATHS.map((d) => new Path2D(d));

  // Soft drop shadow + white outline, then the coloured body on top.
  ctx.shadowColor = "rgba(48, 77, 109, 0.35)";
  ctx.shadowBlur = 3 * PIXEL_RATIO; // shadow units are device px, not logo units
  ctx.shadowOffsetY = 1.5 * PIXEL_RATIO;
  ctx.lineJoin = "round";
  ctx.strokeStyle = PIN_COLORS.outline;
  ctx.lineWidth = (2.4 * PIXEL_RATIO * 2) / scale;
  ctx.fillStyle = PIN_COLORS.outline;
  for (const p of paths) {
    ctx.stroke(p);
    ctx.fill(p);
  }
  ctx.shadowColor = "transparent";

  ctx.fillStyle = PIN_COLORS[tone];
  for (const p of paths) ctx.fill(p);

  // White badge in the head.
  ctx.beginPath();
  ctx.arc(HEAD_CX, HEAD_CY, BADGE_R, 0, Math.PI * 2);
  ctx.fillStyle = PIN_COLORS.outline;
  ctx.fill();
  ctx.restore();

  // Emoji, drawn in device pixels so it stays crisp.
  const cx = ox + HEAD_CX * scale;
  const cy = oy + HEAD_CY * scale;
  const emojiPx = Math.round(BADGE_R * scale * 1.25);
  ctx.font = `${emojiPx}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, cx, cy + emojiPx * 0.06);

  return ctx.getImageData(0, 0, w, h);
}

/**
 * Register every tone × category pin image on the map (idempotent).
 * Call before adding a layer that references them.
 */
export function addPinImages(map: MapboxMap) {
  for (const tone of PIN_TONES) {
    for (const [cat, emoji] of Object.entries(PIN_CATEGORY_EMOJI)) {
      const id = pinImageId(tone, cat);
      if (map.hasImage(id)) continue;
      const img = drawPin(tone, emoji);
      if (img) map.addImage(id, img, { pixelRatio: PIXEL_RATIO });
    }
  }
}

/** The pin mark as a data URL, for previews and tests. */
export function pinMarkDataUrl(tone: PinTone, category: string): string {
  const img = drawPin(tone, PIN_CATEGORY_EMOJI[pinCategoryKey(category)]);
  if (!img) return "";
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  c.getContext("2d")?.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

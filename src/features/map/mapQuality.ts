// Speed C: a lighter map on phones and low-end devices.
//
// The full map draws 3D terrain, 3D buildings and a 30° tilted camera. On a
// phone GPU that is what makes panning stutter and drains the battery, and a
// tilted camera also loads more tiles towards the horizon. The lite map keeps
// the same style and colours but skips terrain and 3D buildings and uses a
// gentler tilt.
//
// Override for testing or screenshots: `?map=lite` or `?map=full` in the URL
// (remembered on this device), `?map=auto` clears the override.

export type MapQuality = "full" | "lite";

const STORAGE_KEY = "nook_map_quality";

type NavigatorHints = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
};

function readOverride(): MapQuality | null {
  if (typeof window === "undefined") return null;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("map");
    if (fromUrl === "auto") {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    if (fromUrl === "lite" || fromUrl === "full") {
      window.localStorage.setItem(STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "lite" || stored === "full" ? stored : null;
  } catch {
    return null;
  }
}

/** Which map to draw on this device. Read once per map mount. */
export function mapQuality(): MapQuality {
  const override = readOverride();
  if (override) return override;
  if (typeof window === "undefined") return "full";

  const nav = navigator as NavigatorHints;
  if (nav.connection?.saveData) return "lite";
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4) return "lite";
  // Touch-first and phone/tablet sized: treat as a phone.
  const phoneLike = window.matchMedia?.("(pointer: coarse) and (max-width: 1023px)").matches === true;
  return phoneLike ? "lite" : "full";
}

/** Camera tilt per quality. */
export const PITCH_BY_QUALITY: Record<MapQuality, number> = { full: 30, lite: 15 };

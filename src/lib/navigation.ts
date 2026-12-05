import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router";

/**
 * Router state for /map: where to centre the map when it opens. `locate`
 * (home's "Open map" button) flies to the user's position when the browser
 * shares it; otherwise the map stays on its default city.
 */
export type MapRouteState = {
  center: { lng: number; lat: number } | null;
  locate?: boolean;
};

/** Page for one saved itinerary: the plan and its map. */
export function tripPath(itineraryId: string): string {
  return `/trip/${encodeURIComponent(itineraryId)}`;
}

/**
 * The one "back" action for page headers: go back in history when the user
 * got here from inside the app, otherwise (deep link, new tab) go home.
 */
export function useGoBack(): () => void {
  const navigate = useNavigate();
  const location = useLocation();
  return useCallback(() => {
    // React Router gives the first entry of a session the key "default".
    if (location.key !== "default") navigate(-1);
    else navigate("/", { replace: true });
  }, [navigate, location.key]);
}

/** Public profile URL for a handle. */
export function profilePath(handle: string): string {
  return `/u/${encodeURIComponent(handle)}`;
}

/** The map, opened on one pin (what a shared pin link lands on). */
export function pinMapPath(pinId: string): string {
  return `/map?pin=${encodeURIComponent(pinId)}`;
}

/** Shareable link for a pin; /p/:id serves a link preview, then opens the map. */
export function pinShareUrl(pinId: string, origin: string = window.location.origin): string {
  return `${origin}/p/${encodeURIComponent(pinId)}`;
}

/** Shareable link for a public trip; /t/:id serves a link preview, then opens the trip. */
export function tripShareUrl(itineraryId: string, origin: string = window.location.origin): string {
  return `${origin}/t/${encodeURIComponent(itineraryId)}`;
}

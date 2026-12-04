import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router";

/** Router state for /map: where to centre the map when it opens. */
export type MapRouteState = { center: { lng: number; lat: number } | null };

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

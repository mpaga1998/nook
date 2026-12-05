const TOUR_KEY = "nook_tour_done";

/** True until the person finishes or skips the tour (or the old welcome card). */
export function shouldShowTour(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(TOUR_KEY) !== "1" && localStorage.getItem("nook_welcome_dismissed") !== "1";
  } catch {
    return false;
  }
}

export function markTourDone() {
  try {
    localStorage.setItem(TOUR_KEY, "1");
  } catch {
    /* private mode: the tour shows again next time, which is harmless */
  }
}


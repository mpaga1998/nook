import { readPlan, type TripPlan } from '../../../api/lib/tripPlan';

/**
 * Offline copies of trips. Every trip the traveler saves, opens or sees in
 * their list is kept in localStorage, so the plan text can be read with no
 * signal (the PWA shell already loads offline). Map tiles still need a
 * connection; the plan text does not.
 */

export interface OfflineTrip {
  id: string;
  user_id: string | null;
  title: string;
  markdown_content: string;
  /** Missing for trips saved as text only. */
  trip_plan?: TripPlan | null;
  arrival_location: string | null;
  departure_location: string | null;
  start_date: string | null;
  end_date: string | null;
  is_public: boolean;
  /** When this copy was stored (ms). */
  savedAt: number;
}

const KEY = 'nook_offline_trips_v1';
/** Newest trips win; a trip is ~10–30 KB, so this stays well under 1 MB. */
export const MAX_OFFLINE_TRIPS = 30;

function readAll(): OfflineTrip[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as OfflineTrip[]).filter((t) => t && typeof t.id === 'string') : [];
  } catch {
    return [];
  }
}

function writeAll(trips: OfflineTrip[]): void {
  let list = trips.slice(0, MAX_OFFLINE_TRIPS);
  // On a full storage quota, drop the oldest copies until it fits.
  while (list.length > 0) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      return;
    } catch {
      list = list.slice(0, -1);
    }
  }
}

type TripLike = Omit<OfflineTrip, 'savedAt' | 'user_id' | 'departure_location' | 'is_public' | 'trip_plan'> &
  Partial<Pick<OfflineTrip, 'user_id' | 'departure_location' | 'is_public'>> & { trip_plan?: unknown };

/** Store or refresh offline copies; the given trips become the newest. */
export function keepOffline(trips: TripLike[], now: number = Date.now()): void {
  if (trips.length === 0) return;
  const fresh: OfflineTrip[] = trips.map((t) => ({
    id: t.id,
    user_id: t.user_id ?? null,
    title: t.title,
    markdown_content: t.markdown_content,
    trip_plan: readPlan(t.trip_plan),
    arrival_location: t.arrival_location ?? null,
    departure_location: t.departure_location ?? null,
    start_date: t.start_date ?? null,
    end_date: t.end_date ?? null,
    is_public: t.is_public ?? false,
    savedAt: now,
  }));
  const ids = new Set(fresh.map((t) => t.id));
  writeAll([...fresh, ...readAll().filter((t) => !ids.has(t.id))]);
}

export function getOfflineTrip(id: string): OfflineTrip | null {
  return readAll().find((t) => t.id === id) ?? null;
}

/** Offline copies of one traveler's own trips, newest first. */
export function listOfflineTrips(userId?: string | null): OfflineTrip[] {
  const all = readAll();
  return userId ? all.filter((t) => t.user_id === userId) : all;
}

export function dropOffline(id: string): void {
  writeAll(readAll().filter((t) => t.id !== id));
}

/** True when the browser says it has no network. */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

import type { TripPlan } from '../../../api/lib/tripPlan';
import { loadTrip } from './tripApi';

const LOOK_EVERY_MS = 4000;
/** The server stops after 5 minutes, so by then its work is there or never comes. */
const LOOK_FOR_MS = 5.5 * 60 * 1000;

/** After the connection dropped: the trip as the server saves it, once it is `done`. Null when it never is. */
export async function findSavedPlan(id: string, done: (plan: TripPlan) => boolean, stillWanted: () => boolean): Promise<{ title: string; plan: TripPlan } | null> {
  const until = Date.now() + LOOK_FOR_MS;
  while (stillWanted() && Date.now() < until) {
    const found = await loadTrip(id);
    const plan = found.status === 'ready' && !found.offline ? found.trip.trip_plan : null;
    if (found.status === 'ready' && plan && done(plan)) return { title: found.trip.title, plan };
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
  }
  return null;
}

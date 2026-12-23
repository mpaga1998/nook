import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { fillDays, type TripDay, type TripPlan } from '../../../api/lib/tripPlan';
import { stopDays } from '../../../api/lib/tripRoute';
import { track } from '../../lib/analytics';
import { errorMessage } from '../../lib/errors';
import { ConnectionLost, planStopDays } from './itineraryApi';
import type { StopPlanning } from './RouteView';
import type { RouteSpot } from './routeSpot';
import { findSavedPlan } from './findSavedPlan';
import type { Trip } from './tripApi';
import type { TripEditor } from './useTripEditor';

interface Page {
  trip: Trip | null;
  apply: (plan: TripPlan) => void;
  editor: TripEditor;
  spot: RouteSpot;
  openSpot: (spot: RouteSpot) => void;
}

/** "Plan these days" on the trip page: turns one stop of a saved route into days. */
export function useStopPlanning(page: Page): StopPlanning {
  const [busy, setBusy] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ stop: number; error: string } | null>(null);
  // The answer takes a while, and the traveler reads and changes things meanwhile.
  const now = useRef(page);
  now.current = page;
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  const plan = async (stop: number) => {
    const { trip } = now.current;
    const route = trip?.trip_plan?.route;
    if (!trip || !route || busy !== null) return;
    const isHere = () => !gone.current && now.current.trip?.id === trip.id;
    const { from, to } = stopDays(route.stops, stop);
    const { town } = route.stops[stop];
    const daysIn = (p: TripPlan): TripDay[] => p.days.slice(from - 1, to).filter((d) => d.items.length > 0);
    setBusy(stop);
    setFailed(null);
    try {
      let days: TripDay[];
      try {
        days = await planStopDays(trip.id, stop);
      } catch (err) {
        if (!(err instanceof ConnectionLost)) throw err;
        const found = await findSavedPlan(trip.id, (p) => daysIn(p).length > 0, isHere);
        if (!isHere()) return;
        if (!found) throw new Error('The connection dropped and these days could not be planned. Try again.');
        days = daysIn(found.plan);
      }
      if (!isHere()) return;
      const current = now.current.trip?.trip_plan;
      if (!current) return;
      if (!days.some((d) => d.items.length > 0)) throw new Error('These days could not be planned. Try again.');
      // Undoing an older change would take the new days away again.
      now.current.editor.forget(from);
      now.current.apply(fillDays(current, days));
      track('trip_stop_planned', { days: to - from + 1 });
      if (now.current.spot.stop === stop) now.current.openSpot({ stop, days: true });
      else toast.success(`Your days in ${town} are ready`);
    } catch (err) {
      if (!isHere()) return;
      const error = errorMessage(err, 'These days could not be planned. Try again.');
      setFailed({ stop, error });
      if (now.current.spot.stop !== stop) toast.error(`${town}: ${error}`);
    } finally {
      setBusy(null);
    }
  };

  return { plan: (stop) => void plan(stop), busy, error: failed && failed.stop === page.spot.stop ? failed.error : null };
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ItineraryInput } from '../types';
import { ConnectionLost, planTrip } from '../itineraryApi';
import { loadTrip, saveTripPlan } from '../tripApi';
import { track } from '../../../lib/analytics';
import { daySection, venueNames } from '../itinerarySections';
import { withDay, type TripDay, type TripPlan } from '../../../../api/lib/tripPlan';
import { planMarkdown } from '../../../../api/lib/tripPlanText';

export type DraftStep = 'form' | 'loading' | 'streaming' | 'result';

/** Sent when a trip was saved after its planner was closed. */
export const TRIP_SAVED_EVENT = 'nook:trip-saved';

const LOOK_EVERY_MS = 4000;
/** The server stops after 5 minutes, so by then the trip is there or never comes. */
const LOOK_FOR_MS = 5.5 * 60 * 1000;

export interface ItineraryDraft {
  step: DraftStep;
  /** The trip so far, or null before its first piece. */
  plan: TripPlan | null;
  /** The trip in the traveler's trips. Null before it's done, or when it couldn't be saved. */
  saved: { id: string; title: string } | null;
  renamed: (title: string) => void;
  /** The connection dropped, and we are looking for the trip the server still writes. */
  waiting: boolean;
  /** The same trip as text. */
  markdown: string;
  error: string | null;
  /** The trip input that produced the current trip — used by the save flow. */
  lastInput: ItineraryInput | null;
  generate: (input: ItineraryInput) => Promise<void>;
  /** Day currently being rewritten, or null. */
  regeneratingDay: number | null;
  /** Rewrite one day in place. Resolves false (and keeps the old day) on failure. */
  regenerateDay: (day: number, request?: string) => Promise<boolean>;
  /** The traveler changed the trip themselves. */
  changePlan: (plan: TripPlan) => void;
  /** Error from the last day rewrite, shown near the itinerary. */
  dayError: string | null;
  reset: () => void;
}

export function useItineraryDraft(): ItineraryDraft {
  const [step, setStep] = useState<DraftStep>('form');
  const [plan, setPlanState] = useState<TripPlan | null>(null);
  const markdown = useMemo(() => (plan ? planMarkdown(plan) : ''), [plan]);
  const [error, setError] = useState<string | null>(null);
  const [lastInput, setLastInput] = useState<ItineraryInput | null>(null);
  const [regeneratingDay, setRegeneratingDay] = useState<number | null>(null);
  const [dayError, setDayError] = useState<string | null>(null);
  // The latest trip, readable from async callbacks without stale closures.
  const planRef = useRef<TripPlan | null>(null);
  const setPlan = (next: TripPlan | null) => {
    planRef.current = next;
    setPlanState(next);
  };
  const [saved, setSavedState] = useState<ItineraryDraft['saved']>(null);
  const savedRef = useRef<ItineraryDraft['saved']>(null);
  const setSaved = (next: ItineraryDraft['saved']) => {
    savedRef.current = next;
    setSavedState(next);
  };
  const [waiting, setWaiting] = useState(false);
  // Which trip is on screen. An older one that is still being written stays off it.
  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);
  /** The plan as the database has it, and the writes to it, one after the other. */
  const stored = useRef<TripPlan | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());

  /** Show a changed trip, and change the saved one with it. */
  const changePlan = (next: TripPlan) => {
    setPlan(next);
    const id = savedRef.current?.id;
    if (!id) return;
    saving.current = saving.current.then(async () => {
      // A later change holds this one too.
      if (savedRef.current?.id === id && planRef.current !== next) return;
      try {
        await saveTripPlan(id, next);
        stored.current = next;
        void loadTrip(id); // keeps the copy for offline
      } catch {
        if (planRef.current !== next) return;
        setPlan(stored.current);
        toast.error('Could not save this change, so your trip is as it was');
      }
    });
  };

  /** The trip as the server saved it, after the connection dropped. */
  const findTrip = async (id: string, isCurrent: () => boolean) => {
    const until = Date.now() + LOOK_FOR_MS;
    while (isCurrent() && Date.now() < until) {
      const found = await loadTrip(id);
      if (found.status === 'ready' && found.trip.trip_plan) return { title: found.trip.title, plan: found.trip.trip_plan };
      await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
    }
    return null;
  };

  const generate = async (input: ItineraryInput) => {
    const mine = ++run.current;
    const isCurrent = () => run.current === mine;
    const tripId = crypto.randomUUID();
    setError(null);
    setWaiting(false);
    setSaved(null);
    setStep('loading');
    setPlan(null);
    setDayError(null);
    setLastInput(input);

    console.log('📤 Sending itinerary request:', {
      arrival: `${input.arrival.location} on ${input.arrival.date} at ${input.arrival.time ?? 'unspecified'}`,
      departure: `${input.departure.location} on ${input.departure.date} at ${input.departure.time ?? 'unspecified'}`,
      stops: input.stops,
      attractions: input.desiredAttractions,
      travelPace: input.travelPace,
      budget: input.budget,
      interests: input.interests,
      notes: input.notes,
    });

    try {
      let kept: ItineraryDraft['saved'] = null;
      await planTrip(input, (event) => {
        if (event.type === 'saved') kept = { id: event.id, title: event.title };
        if (!isCurrent()) return;
        const soFar = planRef.current;
        if (event.type === 'start') {
          const { title, summary, currency, planner } = event;
          setPlan({ version: 1, planner, title, summary, currency, days: [], tips: [] });
          setStep('streaming');
        } else if (event.type === 'day' && soFar) {
          setPlan({ ...soFar, days: [...soFar.days, event.day] });
        } else if (event.type === 'tips' && soFar) {
          setPlan({ ...soFar, tips: event.tips });
        }
      }, undefined, tripId).catch(async (err) => {
        if (!(err instanceof ConnectionLost) || !isCurrent()) throw err;
        setWaiting(true);
        const found = await findTrip(tripId, isCurrent);
        if (!isCurrent()) return;
        setWaiting(false);
        if (!found) throw new Error('The connection dropped and your trip could not be finished. Try again.');
        setPlan(found.plan);
        kept = { id: tripId, title: found.title };
      });
      if (!isCurrent()) {
        if (kept) window.dispatchEvent(new Event(TRIP_SAVED_EVENT));
        return;
      }
      if (!planRef.current?.days.length) throw new Error('The planner did not send a trip. Try again.');
      stored.current = planRef.current;
      setSaved(kept);
      if (kept) {
        track('itinerary_saved');
        void loadTrip((kept as { id: string }).id); // keeps a copy for offline
      }
      setStep('result');
      const nights = Math.max(
        0,
        Math.round(
          (new Date(input.departure.date).getTime() - new Date(input.arrival.date).getTime()) /
            86_400_000,
        ),
      );
      // Include tripType so we can see which sub-audience (solo/hostel-hop/etc.)
      // is actually using nook. Falls back to 'unspecified' when the user
      // skipped the field — that data is itself useful (tells us how many
      // users bypass the wedge picker).
      track('itinerary_generated', {
        days: nights + 1,
        tripType: input.tripType ?? 'unspecified',
        planner: planRef.current.planner ?? 'unknown',
      });
    } catch (err) {
      if (!isCurrent()) return;
      setWaiting(false);
      setError(err instanceof Error ? err.message : 'An error occurred');
      setStep('form');
    }
  };

  const regenerateDay = async (day: number, request?: string): Promise<boolean> => {
    const original = planRef.current;
    if (!original || !lastInput || regeneratingDay !== null) return false;
    const text = planMarkdown(original);
    const current = daySection(text, day);
    if (!current) return false;
    setDayError(null);
    setRegeneratingDay(day);
    try {
      let fresh: TripDay | undefined;
      await planTrip(
        lastInput,
        (event) => { if (event.type === 'day' && event.day.day === day) fresh = event.day; },
        {
          day, current, otherPlaces: venueNames(text, day), request,
          startsIn: original.days[day - 2]?.sleepIn, endsIn: original.days[day - 1]?.sleepIn,
          planner: original.planner,
        },
      );
      if (!fresh) throw new Error('The planner did not send a new day. Try again.');
      changePlan(withDay(original, fresh));
      track('itinerary_day_regenerated', { day, withRequest: Boolean(request) });
      return true;
    } catch (err) {
      setDayError(err instanceof Error ? err.message : 'Could not rewrite that day.');
      return false;
    } finally {
      setRegeneratingDay(null);
    }
  };

  const reset = () => {
    run.current++;
    setWaiting(false);
    setSaved(null);
    setStep('form');
    setPlan(null);
    setError(null);
    setDayError(null);
    setLastInput(null);
  };

  const renamed = (title: string) => { if (savedRef.current) setSaved({ ...savedRef.current, title }); };

  return { step, plan, saved, renamed, waiting, markdown, error, lastInput, generate, regeneratingDay, regenerateDay, changePlan, dayError, reset };
}

import { useMemo, useRef, useState } from 'react';
import type { ItineraryInput } from '../types';
import { planTrip } from '../itineraryApi';
import { track } from '../../../lib/analytics';
import { daySection, venueNames } from '../itinerarySections';
import { withDay, type TripDay, type TripPlan } from '../../../../api/lib/tripPlan';
import { planMarkdown } from '../../../../api/lib/tripPlanText';

export type DraftStep = 'form' | 'loading' | 'streaming' | 'result';

export interface ItineraryDraft {
  step: DraftStep;
  /** The trip so far, or null before its first piece. */
  plan: TripPlan | null;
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

  const generate = async (input: ItineraryInput) => {
    setError(null);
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
      await planTrip(input, (event) => {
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
      });
      if (!planRef.current?.days.length) throw new Error('The planner did not send a trip. Try again.');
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
      setPlan(withDay(original, fresh));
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
    setStep('form');
    setPlan(null);
    setError(null);
    setDayError(null);
    setLastInput(null);
  };

  return { step, plan, markdown, error, lastInput, generate, regeneratingDay, regenerateDay, changePlan: setPlan, dayError, reset };
}

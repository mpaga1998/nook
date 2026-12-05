import { useRef, useState } from 'react';
import type { ItineraryInput } from '../types';
import { generateItinerary } from '../itineraryApi';
import { track } from '../../../lib/analytics';
import { cleanDayReply, daySection, replaceDay, venueNames } from '../itinerarySections';

export type DraftStep = 'form' | 'loading' | 'streaming' | 'result';

export interface ItineraryDraft {
  step: DraftStep;
  markdown: string;
  error: string | null;
  /** The trip input that produced the current markdown — used by the save flow. */
  lastInput: ItineraryInput | null;
  generate: (input: ItineraryInput) => Promise<void>;
  /** Day currently being rewritten, or null. */
  regeneratingDay: number | null;
  /** Rewrite one day in place. Resolves false (and keeps the old day) on failure. */
  regenerateDay: (day: number, request?: string) => Promise<boolean>;
  /** Error from the last day rewrite, shown near the itinerary. */
  dayError: string | null;
  reset: () => void;
}

export function useItineraryDraft(): ItineraryDraft {
  const [step, setStep] = useState<DraftStep>('form');
  const [markdown, setMarkdown] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastInput, setLastInput] = useState<ItineraryInput | null>(null);
  const [regeneratingDay, setRegeneratingDay] = useState<number | null>(null);
  const [dayError, setDayError] = useState<string | null>(null);
  // The latest markdown, readable from async callbacks without stale closures.
  const markdownRef = useRef('');
  const setMd = (md: string) => {
    markdownRef.current = md;
    setMarkdown(md);
  };

  const generate = async (input: ItineraryInput) => {
    setError(null);
    setStep('loading');
    setMd('');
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
      const result = await generateItinerary(input, (_delta, accumulated) => {
        setMd(accumulated);
        setStep((prev) => (prev === 'loading' ? 'streaming' : prev));
      });
      // Belt + suspenders: ensure we end on the final text.
      setMd(result);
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
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
      setStep('form');
    }
  };

  const regenerateDay = async (day: number, request?: string): Promise<boolean> => {
    if (!lastInput || regeneratingDay !== null) return false;
    const original = markdownRef.current;
    const current = daySection(original, day);
    if (!current) return false;
    setDayError(null);
    setRegeneratingDay(day);
    try {
      const reply = await generateItinerary(
        lastInput,
        (_delta, accumulated) => {
          const partial = cleanDayReply(accumulated, day);
          if (partial) setMd(replaceDay(original, day, partial));
        },
        { day, current, otherPlaces: venueNames(original, day), request },
      );
      const finalDay = cleanDayReply(reply, day);
      if (!finalDay) throw new Error('The planner did not send a new day. Try again.');
      setMd(replaceDay(original, day, finalDay));
      track('itinerary_day_regenerated', { day, withRequest: Boolean(request) });
      return true;
    } catch (err) {
      setMd(original);
      setDayError(err instanceof Error ? err.message : 'Could not rewrite that day.');
      return false;
    } finally {
      setRegeneratingDay(null);
    }
  };

  const reset = () => {
    setStep('form');
    setMd('');
    setError(null);
    setDayError(null);
    setLastInput(null);
  };

  return { step, markdown, error, lastInput, generate, regeneratingDay, regenerateDay, dayError, reset };
}

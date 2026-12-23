import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { TripDay } from '../../../api/lib/tripPlan';
import { errorMessage } from '../../lib/errors';
import { track } from '../../lib/analytics';
import { loadRatings, rateDay, RATINGS, type DayRating } from './tripFeedback';

/** The date on the traveler's own clock, as YYYY-MM-DD. */
function today(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/** "How was this day?", once it is over. */
export function RateDay({ tripId, day }: { tripId: string; day: TripDay }) {
  const over = day.date < today() && day.items.length > 0;
  const [ratings, setRatings] = useState<Map<number, DayRating> | null>(null);

  useEffect(() => {
    if (!over) return;
    let gone = false;
    setRatings(null);
    // Without them there is nothing to ask: an old answer could be lost.
    loadRatings(tripId).then((r) => { if (!gone) setRatings(r); }).catch((e) => console.error('Could not load the ratings:', errorMessage(e, '')));
    return () => { gone = true; };
  }, [tripId, over]);

  if (!over || !ratings) return null;
  const mine = ratings.get(day.day);
  const rate = async (rating: DayRating) => {
    if (rating === mine) return;
    setRatings(new Map(ratings).set(day.day, rating));
    try {
      await rateDay(tripId, day.day, rating);
      track('trip_day_rated', { rating });
    } catch (e) {
      setRatings(ratings);
      toast.error(errorMessage(e, 'Could not save your answer. Try again.'));
    }
  };

  return (
    <section aria-label="Rate this day" className="mt-4 px-3.5 py-3 rounded-2xl bg-brand-50">
      <h3 className="m-0 text-[15px] font-bold">{mine ? 'Thanks! You rated this day' : 'How was this day?'}</h3>
      <div className="flex flex-wrap gap-2 mt-2">
        {RATINGS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={mine === value}
            onClick={() => void rate(value)}
            className={`px-3.5 min-h-[44px] rounded-full border text-[13px] font-semibold cursor-pointer ${mine === value ? 'bg-brand-700 border-brand-700 text-white' : 'bg-white border-sand-300 text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}

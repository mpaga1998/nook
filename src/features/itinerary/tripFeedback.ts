/** What travelers think of a day, and what they swap. Private to them; see the migration trip_feedback. */
import type { NewPlace, Movable } from '../../../api/lib/tripEdit';
import { placeName } from '../../../api/lib/tripEdit';
import { supabase } from '../../lib/supabaseClient';

export type DayRating = 'loved' | 'ok' | 'bad';
export const RATINGS: { value: DayRating; label: string }[] = [
  { value: 'loved', label: 'Loved it' },
  { value: 'ok', label: 'It was OK' },
  { value: 'bad', label: "Didn't work" },
];

export async function loadRatings(tripId: string): Promise<Map<number, DayRating>> {
  const { data, error } = await supabase.from('trip_day_ratings').select('day, rating').eq('itinerary_id', tripId);
  if (error) throw error;
  return new Map((data ?? []).map((r) => [r.day, r.rating as DayRating]));
}

export async function rateDay(tripId: string, day: number, rating: DayRating): Promise<void> {
  const { error } = await supabase.from('trip_day_ratings').upsert({ itinerary_id: tripId, day, rating }, { onConflict: 'itinerary_id,day' });
  if (error) throw error;
}

/** Keeps a swap, and gives back how to forget it after an undo. The traveler never waits for either. */
export function recordSwap(tripId: string | null, item: Movable, place: NewPlace): () => void {
  const second = item.type === 'meal' && item.second?.name === place.name;
  const kept = supabase.from('trip_swaps').insert({
    itinerary_id: tripId, town: item.town, slot: item.type === 'meal' ? item.meal : item.kind,
    from_place: placeName(item), to_place: place.name, source: second ? 'second' : place.pinId ? 'pin' : 'idea',
  }).select('id').single().then(({ data, error }) => {
    if (error) console.error('Could not keep a swap:', error.message);
    return data?.id;
  });
  return () => void kept.then((id) => { if (id) return supabase.from('trip_swaps').delete().eq('id', id).then(() => {}); });
}

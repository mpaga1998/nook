import { useState } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '../../lib/errors';
import { promptSignIn } from '../../lib/guest';
import { useSession } from '../../lib/session';
import { geocodeVenue } from '../../lib/venueGeocoding';
import { getPinPoints } from '../pins/pinApi';
import { addSavedPlace } from '../savedPlaces/savedPlacesApi';

export interface TripVenue {
  name: string;
  town: string;
  pinId?: string;
}

export type SaveState = 'idle' | 'saving' | 'saved';

const keyOf = (v: TripVenue) => `${v.name}|${v.town}`;

/** The star on a trip's places: saves one to My Map, once. */
export function useAddToMyMap(): { stateOf: (v: TripVenue) => SaveState; add: (v: TripVenue) => Promise<void> } {
  const { session, loading } = useSession();
  const [states, setStates] = useState<Record<string, SaveState>>({});
  const stateOf = (v: TripVenue): SaveState => states[keyOf(v)] ?? 'idle';

  const add = async (v: TripVenue) => {
    if (stateOf(v) !== 'idle') return;
    if (!session && !loading) {
      promptSignIn('save places to My Map');
      return;
    }
    const set = (s: SaveState) => setStates((prev) => ({ ...prev, [keyOf(v)]: s }));
    set('saving');
    try {
      const pin = v.pinId ? (await getPinPoints([v.pinId])).get(v.pinId) : undefined;
      const point = pin ?? (await geocodeVenue(v.name, v.town));
      if (!point) {
        toast.error(`Couldn't locate "${v.name}" on the map.`);
        set('idle');
        return;
      }
      await addSavedPlace({
        title: v.name,
        lat: point.lat,
        lng: point.lng,
        city: v.town || undefined,
        ...(pin ? { source: 'community_pin', pinId: v.pinId } : { source: 'itinerary' }),
      });
      set('saved');
      toast.success(`${v.name} saved to My Map!`);
    } catch (e) {
      toast.error(errorMessage(e, 'Failed to save place.'));
      set('idle');
    }
  };

  return { stateOf, add };
}

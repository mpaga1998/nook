import { placeTypeToCategory } from '../pins/categories';
import type { AddSavedPlaceInput } from '../savedPlaces/savedPlacesApi';
import type { SocialAttribution, SocialCandidate } from './socialImportApi';

/**
 * A place found in a post, as it is saved to My Map. The line of the post that
 * mentions it becomes the note, so there is something to start from when the
 * place is made public later. Screenshots whose app wasn't recognised are
 * stored as "manual" (saved_places.source has no value for them).
 */
export function toSavedPlaceInput(
  candidate: SocialCandidate,
  attribution: SocialAttribution,
  platform: string,
): AddSavedPlaceInput {
  return {
    title: candidate.name,
    lat: candidate.lat,
    lng: candidate.lng,
    category: placeTypeToCategory(candidate.type),
    note: candidate.context.trim() || undefined,
    city: candidate.city,
    source: platform === 'tiktok' || platform === 'pinterest' || platform === 'instagram' ? platform : 'manual',
    sourceUrl: attribution.sourceUrl || undefined,
    sourceAuthor: attribution.author,
  };
}

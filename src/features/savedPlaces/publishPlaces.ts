import { track } from '../../lib/analytics';
import { compressImage } from '../../lib/imageCompress';
import { checkContent } from '../../lib/moderation';
import { createPin, uploadPinImage } from '../pins/pinApi';
import { toPinCategory } from '../pins/categories';
import type { PinCategory } from '../pins/pinTypes';
import { updateSavedPlace, type SavedPlace } from './savedPlacesApi';

/** What the owner can change before a saved place becomes a public pin. */
export type PublishDraft = {
  title: string;
  description: string;
  category: PinCategory;
  images: File[];
};

export const SOCIAL_LABEL = { tiktok: 'TikTok', pinterest: 'Pinterest', instagram: 'Instagram' } as const;

function socialPlatform(place: SavedPlace): keyof typeof SOCIAL_LABEL | undefined {
  return place.source in SOCIAL_LABEL ? (place.source as keyof typeof SOCIAL_LABEL) : undefined;
}

/** Someone else's pin that was saved is not the user's to publish, even once that pin is gone. */
export function canPublish(place: SavedPlace): boolean {
  return !place.pinId && place.source !== 'community_pin';
}

/** The user made this place public (as opposed to saving someone's pin). */
export function isPublished(place: SavedPlace): boolean {
  return !!place.pinId && place.source !== 'community_pin';
}

/** "TikTok · @ana", or null when there is nobody to credit. */
export function creditLine(place: SavedPlace): string | null {
  const platform = socialPlatform(place);
  const parts = [platform && SOCIAL_LABEL[platform], place.sourceAuthor && `@${place.sourceAuthor}`];
  return parts.filter(Boolean).join(' · ') || null;
}

export function draftFor(place: SavedPlace): PublishDraft {
  return {
    title: place.title,
    description: place.note ?? '',
    category: toPinCategory(place.category),
    images: [],
  };
}

/** Its message is written for the user (moderation, rate limit). */
export class PublishRejectedError extends Error {}

/**
 * Publishes a saved place as a public pin, credited to its source, and links
 * the two so the place is not offered for publishing again. Returns the pin id.
 */
export async function publishPlace(place: SavedPlace, draft: PublishDraft): Promise<string> {
  const title = draft.title.trim();
  const description = draft.description.trim();
  const rejection = await checkContent([title, description].filter(Boolean).join('\n'));
  if (rejection) throw new PublishRejectedError(rejection);

  const imageUrls: string[] = [];
  for (const file of draft.images) imageUrls.push(await uploadPinImage(await compressImage(file)));

  const sourcePlatform = socialPlatform(place);
  const pinId = await createPin({
    title,
    description,
    category: draft.category,
    imageUrls,
    lat: place.lat,
    lng: place.lng,
    sourceUrl: place.sourceUrl ?? undefined,
    sourceAuthor: place.sourceAuthor ?? undefined,
    sourcePlatform,
  });
  track('pin_created', { category: draft.category, via: sourcePlatform ? 'social_import' : 'my_map' });

  try {
    await updateSavedPlace(place.id, { pinId });
  } catch (e) {
    // The pin is live. Failing here would invite a retry and a second pin.
    console.warn('[publishPlace] pin created but not linked to the saved place:', e);
  }
  return pinId;
}

import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * F11: everything nook stores about one user, in one place, so the export
 * and delete routes can't drift apart.
 *
 * Every table below except pin_likes has a foreign key to auth.users or
 * profiles with ON DELETE CASCADE (see the baseline schema migration), so
 * deleting the auth user removes those rows. pin_likes is a legacy table with
 * no foreign key, and Storage objects aren't tied to the user at all, so the
 * delete route clears those two by hand.
 *
 * If you add a table with a user column, add it here and give it a cascading
 * foreign key, or the export will miss it and deletion will leave it behind.
 */
export const USER_TABLES: ReadonlyArray<{ table: string; column: string; key: string }> = [
  { table: 'profiles', column: 'id', key: 'profile' },
  { table: 'pins', column: 'created_by', key: 'pins' },
  { table: 'pin_comments', column: 'user_id', key: 'comments' },
  { table: 'pin_reactions', column: 'user_id', key: 'reactions' },
  { table: 'pin_bookmarks', column: 'user_id', key: 'bookmarks' },
  { table: 'pin_likes', column: 'user_id', key: 'legacy_likes' },
  { table: 'pin_reports', column: 'reporter_id', key: 'reports_filed' },
  { table: 'follows', column: 'follower_id', key: 'following' },
  { table: 'follows', column: 'followee_id', key: 'followers' },
  { table: 'itineraries', column: 'user_id', key: 'itineraries' },
  { table: 'trip_day_ratings', column: 'user_id', key: 'day_ratings' },
  { table: 'trip_swaps', column: 'user_id', key: 'swapped_places' },
  { table: 'planner_trips', column: 'user_id', key: 'planned_trips' },
  { table: 'planner_members', column: 'user_id', key: 'premium_planner' },
  { table: 'saved_places', column: 'user_id', key: 'saved_places' },
  { table: 'trip_lists', column: 'user_id', key: 'trip_lists' },
  { table: 'push_subscriptions', column: 'user_id', key: 'push_devices' },
  { table: 'notification_settings', column: 'user_id', key: 'notification_settings' },
  { table: 'user_blocks', column: 'blocker_id', key: 'blocked_people' },
  { table: 'content_reports', column: 'reporter_id', key: 'reports_on_comments_and_profiles' },
  { table: 'hostel_applications', column: 'user_id', key: 'hostel_applications' },
  { table: 'notifications', column: 'recipient_id', key: 'notifications' },
  { table: 'itinerary_cache', column: 'user_id', key: 'itinerary_cache' },
];

export const PIN_IMAGES_BUCKET = 'pin-images';
export const AVATARS_BUCKET = 'avatars';

const PAGE = 1000;

/** Read every row matching column = value, paging past PostgREST's row cap. */
async function selectAll(
  supabase: SupabaseClient,
  table: string,
  column: string,
  value: string | string[]
): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select('*');
    q = Array.isArray(value) ? q.in(column, value) : q.eq(column, value);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/**
 * Paths of every Storage object the user uploaded:
 *   pin-images/<uid>/<timestamp>.<ext>   (src/features/pins/pinApi.ts)
 *   avatars/<uid>.<ext>                   (src/features/profile/profileApi.ts)
 */
export async function listUserFiles(
  supabase: SupabaseClient,
  userId: string
): Promise<{ bucket: string; path: string }[]> {
  const files: { bucket: string; path: string }[] = [];

  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage
      .from(PIN_IMAGES_BUCKET)
      .list(userId, { limit: PAGE, offset });
    if (error) throw new Error(`storage ${PIN_IMAGES_BUCKET}: ${error.message}`);
    for (const f of data ?? []) {
      // Folders come back with a null id; the app never nests deeper.
      if (f.id) files.push({ bucket: PIN_IMAGES_BUCKET, path: `${userId}/${f.name}` });
    }
    if (!data || data.length < PAGE) break;
  }

  const { data: avatars, error: avErr } = await supabase.storage
    .from(AVATARS_BUCKET)
    .list('', { limit: PAGE, search: userId });
  if (avErr) throw new Error(`storage ${AVATARS_BUCKET}: ${avErr.message}`);
  for (const f of avatars ?? []) {
    // search is a substring match, so keep only <uid>.<ext>.
    if (f.id && f.name.startsWith(`${userId}.`)) {
      files.push({ bucket: AVATARS_BUCKET, path: f.name });
    }
  }

  return files;
}

/** Build the JSON export for one user. Uses the service-role client. */
export async function collectUserData(
  supabase: SupabaseClient,
  user: { id: string; email?: string; created_at?: string }
): Promise<Record<string, unknown>> {
  const data: Record<string, unknown> = {};

  for (const { table, column, key } of USER_TABLES) {
    const rows = await selectAll(supabase, table, column, user.id);
    data[key] = key === 'profile' ? rows[0] ?? null : rows;
  }

  // itinerary_places hangs off itineraries, not the user directly.
  const itineraryIds = (data.itineraries as { id: string }[]).map((i) => i.id);
  const places: Record<string, unknown>[] = [];
  for (let i = 0; i < itineraryIds.length; i += 100) {
    places.push(
      ...(await selectAll(supabase, 'itinerary_places', 'itinerary_id', itineraryIds.slice(i, i + 100)))
    );
  }
  data.itinerary_places = places;

  const files = await listUserFiles(supabase, user.id);
  data.files = files.map(({ bucket, path }) => ({
    bucket,
    path,
    url: supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl,
  }));

  return {
    exported_at: new Date().toISOString(),
    account: { id: user.id, email: user.email ?? null, created_at: user.created_at ?? null },
    ...data,
  };
}

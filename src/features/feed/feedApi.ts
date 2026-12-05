import { supabase } from '../../lib/supabaseClient';
import { toUserRole, type ProfileChip, type Tables, type UserRole } from '../../lib/dbRows';

/**
 * 5.3: Activity feed reads.
 *
 * Approach: two queries.
 *   1. Pull the list of followee_ids for the current user from `follows`.
 *   2. Query `pins` where created_by IN (those ids) AND is_hidden = false,
 *      newest first, with cursor pagination on created_at.
 *
 * Two queries instead of one PostgREST IN-subquery because the latter would
 * hit RLS twice and PostgREST nested filtering is awkward; two roundtrips
 * stay simple and both queries are O(log n) on indexed columns.
 *
 * Both queries are anon-RLS-aware: follows.SELECT is open, pins are publicly
 * readable when not hidden.
 *
 * Pagination: cursor is the ISO `created_at` of the oldest item in the
 * current batch. Pass it as `before` to the next call to fetch the slice
 * older than that. Returns nextCursor=null when there's nothing more.
 */

export interface FeedPin {
  id: string;
  title: string;
  description: string;
  category: string;
  lat: number;
  lng: number;
  imageUrls: string[];
  photoCredit: string | null;
  bookmarkCount: number;
  createdAt: string;
  authorId: string;
  authorUsername: string;
  authorHandle: string | null;
  authorAvatarUrl: string | null;
  authorRole: UserRole;
  authorHostelName: string | null;
}

export interface FeedPage {
  pins: FeedPin[];
  /** ISO timestamp to pass to the next fetchFeed call as `before`. Null at end. */
  nextCursor: string | null;
  /** True when the caller follows zero people — UI shows a different empty state. */
  noFollows: boolean;
}

type DbFeedPinRow = Pick<
  Tables<'pins'>,
  | 'id' | 'title' | 'description' | 'category' | 'lat' | 'lng'
  | 'image_urls' | 'photo_credit' | 'bookmark_count' | 'created_at' | 'created_by'
> & { profiles: ProfileChip | null };

const PAGE_SIZE = 20;

const SELECT = `
  id, title, description, category, lat, lng, image_urls, photo_credit, bookmark_count,
  created_at, created_by,
  profiles:created_by (username, handle, avatar_url, role, hostel_name)
`;

function toFeedPin(row: DbFeedPinRow): FeedPin {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? '',
    category: row.category,
    lat: row.lat,
    lng: row.lng,
    imageUrls: row.image_urls ?? [],
    photoCredit: row.photo_credit ?? null,
    bookmarkCount: row.bookmark_count ?? 0,
    createdAt: row.created_at,
    authorId: row.created_by,
    authorUsername: row.profiles?.username ?? 'Traveler',
    authorHandle: row.profiles?.handle ?? null,
    authorAvatarUrl: row.profiles?.avatar_url ?? null,
    authorRole: toUserRole(row.profiles?.role),
    authorHostelName: row.profiles?.hostel_name ?? null,
  };
}

/**
 * Fetch one page of feed items. Pass `before` as the previous page's
 * nextCursor to walk backwards in time.
 */
export async function fetchFeed(before?: string): Promise<FeedPage> {
  const { data: userData } = await supabase.auth.getUser();
  const me = userData.user;
  if (!me) {
    return { pins: [], nextCursor: null, noFollows: false };
  }

  // 1. Who do I follow?
  const { data: followsData, error: followsErr } = await supabase
    .from('follows')
    .select('followee_id')
    .eq('follower_id', me.id);

  if (followsErr) {
    console.warn('[feed] follows lookup failed:', followsErr.message);
    return { pins: [], nextCursor: null, noFollows: false };
  }

  const followeeIds = (followsData ?? []).map((f) => f.followee_id);
  if (followeeIds.length === 0) {
    return { pins: [], nextCursor: null, noFollows: true };
  }

  // 2. Their visible pins, newest first, optionally before the cursor.
  let q = supabase
    .from('pins')
    .select(SELECT)
    .in('created_by', followeeIds)
    .eq('is_hidden', false)
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE);

  if (before) {
    // Strict < so the cursor row itself isn't repeated on the next page.
    q = q.lt('created_at', before);
  }

  const { data, error } = await q;
  if (error) {
    console.warn('[feed] pin lookup failed:', error.message);
    return { pins: [], nextCursor: null, noFollows: false };
  }

  const rows: DbFeedPinRow[] = data ?? [];
  const pins: FeedPin[] = rows.map(toFeedPin);

  // Cursor advances only when we got a full page. A short page means we've
  // walked off the end of the timeline.
  const nextCursor = pins.length === PAGE_SIZE ? pins[pins.length - 1].createdAt : null;

  return { pins, nextCursor, noFollows: false };
}

// ───────────────────────────── Discovery ("For you") ─────────────────────────

/** How far around the user's saved places counts as "near you" (degrees). */
const NEAR_DEGREES = 0.3;
const SECTION_SIZE = 10;
const SUGGESTION_POOL = 300;
const SUGGESTION_COUNT = 5;

export interface FollowSuggestion {
  id: string;
  username: string;
  handle: string;
  avatarUrl: string | null;
  role: UserRole;
  hostelName: string | null;
  pinCount: number;
}

export interface Discovery {
  /** Newest pins around the user's saved places, or newest anywhere. */
  fresh: FeedPin[];
  /** True when `fresh` is local to the user's saved places. */
  freshIsNearby: boolean;
  /** Most saved pins (then most discussed), anywhere. */
  popular: FeedPin[];
  /** Active authors the user doesn't follow yet. */
  suggestions: FollowSuggestion[];
}

/** Centre of the user's saved places, or null when they have none. */
async function savedPlacesCentre(): Promise<{ lat: number; lng: number } | null> {
  const { data, error } = await supabase
    .from('saved_places')
    .select('lat, lng')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error || !data || data.length === 0) return null;
  const lat = data.reduce((sum, p) => sum + p.lat, 0) / data.length;
  const lng = data.reduce((sum, p) => sum + p.lng, 0) / data.length;
  return { lat, lng };
}

/** Rank authors by visible pin count, skipping me and people I follow. */
export function pickSuggestions(
  rows: { created_by: string; profiles: (ProfileChip & { id?: string }) | null }[],
  exclude: Set<string>,
  max = SUGGESTION_COUNT
): FollowSuggestion[] {
  const byAuthor = new Map<string, FollowSuggestion>();
  for (const row of rows) {
    const p = row.profiles;
    if (!p?.handle || exclude.has(row.created_by)) continue;
    const existing = byAuthor.get(row.created_by);
    if (existing) existing.pinCount += 1;
    else byAuthor.set(row.created_by, {
      id: row.created_by,
      username: p.username,
      handle: p.handle,
      avatarUrl: p.avatar_url ?? null,
      role: toUserRole(p.role),
      hostelName: p.hostel_name ?? null,
      pinCount: 1,
    });
  }
  return [...byAuthor.values()].sort((a, b) => b.pinCount - a.pinCount).slice(0, max);
}

/**
 * The "For you" tab: works with zero follows, so the feed is never empty
 * while the map has pins.
 */
export async function fetchDiscovery(): Promise<Discovery> {
  const { data: userData } = await supabase.auth.getUser();
  const me = userData.user?.id ?? null;

  const centre = me ? await savedPlacesCentre() : null;

  let freshQ = supabase
    .from('pins')
    .select(SELECT)
    .eq('is_hidden', false)
    .order('created_at', { ascending: false })
    .limit(SECTION_SIZE);
  if (centre) {
    freshQ = freshQ
      .gte('lat', centre.lat - NEAR_DEGREES)
      .lte('lat', centre.lat + NEAR_DEGREES)
      .gte('lng', centre.lng - NEAR_DEGREES)
      .lte('lng', centre.lng + NEAR_DEGREES);
  }

  const popularQ = supabase
    .from('pins')
    .select(SELECT)
    .eq('is_hidden', false)
    .order('bookmark_count', { ascending: false })
    .order('comment_count', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(SECTION_SIZE);

  const authorsQ = supabase
    .from('pins')
    .select('created_by, profiles:created_by (username, handle, avatar_url, role, hostel_name)')
    .eq('is_hidden', false)
    .order('created_at', { ascending: false })
    .limit(SUGGESTION_POOL);

  const followsQ = me
    ? supabase.from('follows').select('followee_id').eq('follower_id', me)
    : Promise.resolve({ data: [] as { followee_id: string }[], error: null });

  const [freshRes, popularRes, authorsRes, followsRes] = await Promise.all([freshQ, popularQ, authorsQ, followsQ]);
  if (freshRes.error) throw freshRes.error;
  if (popularRes.error) throw popularRes.error;

  let fresh = ((freshRes.data ?? []) as DbFeedPinRow[]).map(toFeedPin);
  let freshIsNearby = !!centre;
  if (centre && fresh.length === 0) {
    // Nothing new around their saved places: fall back to newest anywhere.
    const { data, error } = await supabase
      .from('pins')
      .select(SELECT)
      .eq('is_hidden', false)
      .order('created_at', { ascending: false })
      .limit(SECTION_SIZE);
    if (error) throw error;
    fresh = ((data ?? []) as DbFeedPinRow[]).map(toFeedPin);
    freshIsNearby = false;
  }

  const exclude = new Set<string>((followsRes.data ?? []).map((f) => f.followee_id));
  if (me) exclude.add(me);
  const suggestions = authorsRes.error
    ? []
    : pickSuggestions((authorsRes.data ?? []) as { created_by: string; profiles: ProfileChip | null }[], exclude);

  return {
    fresh,
    freshIsNearby,
    popular: ((popularRes.data ?? []) as DbFeedPinRow[]).map(toFeedPin),
    suggestions,
  };
}

/**
 * Home's "Popular near you" strip: the most saved pins around the user's
 * saved places, or the most saved anywhere when they have none (or none
 * nearby). `nearby` says which one it is, for the heading.
 */
export async function fetchPopularNear(limit = 8): Promise<{ pins: FeedPin[]; nearby: boolean }> {
  const { data: userData } = await supabase.auth.getUser();
  const centre = userData.user ? await savedPlacesCentre() : null;

  const query = () =>
    supabase
      .from('pins')
      .select(SELECT)
      .eq('is_hidden', false)
      .order('bookmark_count', { ascending: false })
      .order('comment_count', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit);

  if (centre) {
    const { data, error } = await query()
      .gte('lat', centre.lat - NEAR_DEGREES)
      .lte('lat', centre.lat + NEAR_DEGREES)
      .gte('lng', centre.lng - NEAR_DEGREES)
      .lte('lng', centre.lng + NEAR_DEGREES);
    if (error) throw error;
    if (data && data.length > 0) return { pins: (data as DbFeedPinRow[]).map(toFeedPin), nearby: true };
  }
  const { data, error } = await query();
  if (error) throw error;
  return { pins: ((data ?? []) as DbFeedPinRow[]).map(toFeedPin), nearby: false };
}

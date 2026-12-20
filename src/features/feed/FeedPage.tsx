import { useCallback, useEffect, useState } from 'react';
import { ArrowClockwise, Compass, Star, SunHorizon } from '@phosphor-icons/react';
import { IconButton, PageHeader } from '../../components/ui';
import { useNavigate } from 'react-router';
import { LoadError } from '../../components/LoadError';
import { pinMapPath, profilePath } from '../../lib/navigation';
import { fetchDiscovery, fetchFeed, type Discovery, type FeedPin, type FollowSuggestion } from './feedApi';
import { followUser } from '../profile/followApi';
import { toast } from 'sonner';
import { imgAvatar, imgPopup, imgThumbnail } from '../../lib/imageTransforms';
import { CategoryIcon } from '../../components/ui';
import { categoryLabel } from '../pins/categories';
import { addSavedPlace } from '../savedPlaces/savedPlacesApi';

/**
 * 5.3: /feed — chronological timeline of pins from people the current user
 * follows. Cursor pagination via fetchFeed; "Load more" button at the
 * bottom appears only when the API returns a nextCursor.
 *
 * Empty states diverge so the user always knows what to do next:
 *   - noFollows: explain how the feed works and point at the map
 *   - follows but no pins: "Your feed is empty — your follows haven't
 *     pinned anything yet." (no CTA, just patience)
 *
 * Card design: author header (avatar + name + relative time), optional
 * image, title, description (clamped to 3 lines), action row. Author header
 * is clickable when the author has a handle and opens /u/:handle.
 */

interface FeedPageProps {
  onBack?: () => void;
  /** Open the map view (no specific pin centering yet). */
  onOpenMap: () => void;
}

type FeedTab = 'for_you' | 'following';

export function FeedPage({ onBack, onOpenMap }: FeedPageProps) {
  const [tab, setTab] = useState<FeedTab>('for_you');
  const [pins, setPins] = useState<FeedPin[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noFollows, setNoFollows] = useState(false);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await fetchFeed();
      setPins(page.pins);
      setCursor(page.nextCursor);
      setNoFollows(page.noFollows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load feed');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchFeed(cursor);
      setPins((prev) => [...prev, ...page.pins]);
      setCursor(page.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load more');
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  return (
    <div className="min-h-full bg-lace text-ink">
      <PageHeader
        onBack={onBack}
        title="Feed"
        right={
          <>
            {tab === 'following' && (
              <IconButton label={loading ? 'Loading…' : 'Refresh'} onClick={loadInitial} disabled={loading}>
                <ArrowClockwise size={20} />
              </IconButton>
            )}
            <div role="tablist" aria-label="Feed" className="flex p-1 rounded-full bg-sand-100">
              {(['for_you', 'following'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`!min-h-[36px] !min-w-0 px-3.5 py-1.5 rounded-full text-[13px] font-semibold border-none cursor-pointer transition-colors ${
                    tab === t ? 'bg-white text-ink shadow-card' : 'bg-transparent text-muted hover:text-ink'
                  }`}
                >
                  {t === 'for_you' ? 'For you' : 'Following'}
                </button>
              ))}
            </div>
          </>
        }
      />

      {tab === 'for_you' ? (
        <ForYou onOpenMap={onOpenMap} />
      ) : (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6">
        {error && pins.length > 0 && (
          <div className="mb-4 px-3.5 py-3 rounded-[10px] bg-red-100 text-red-900 text-sm border border-red-200">
            {error}
          </div>
        )}

        {loading && pins.length === 0 ? (
          <FeedSkeleton />
        ) : error && pins.length === 0 ? (
          <LoadError message={error} onRetry={loadInitial} />
        ) : noFollows ? (
          <NoFollowsEmpty onOpenMap={onOpenMap} />
        ) : pins.length === 0 ? (
          <EmptyFeed />
        ) : (
          <>
            <div className="flex flex-col gap-4">
              {pins.map((pin) => (
                <FeedCard key={pin.id} pin={pin} />
              ))}
            </div>

            {cursor && (
              <div className="flex justify-center mt-6">
                <button
                  type="button"
                  onClick={loadMore}
                  disabled={loadingMore}
                  className="px-5 py-2 rounded-full border border-black/15 bg-white text-sm font-semibold text-sand-700 hover:bg-sand-50 disabled:opacity-50"
                >
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              </div>
            )}

            {!cursor && pins.length > 0 && (
              <p className="text-center text-xs text-sand-500 mt-6">You're all caught up.</p>
            )}
          </>
        )}
      </main>
      )}
    </div>
  );
}

// ───────────────────────────── For you ─────────────────────────────

function ForYou({ onOpenMap }: { onOpenMap: () => void }) {
  const [data, setData] = useState<Discovery | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchDiscovery());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <main className="max-w-2xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-7">
      {loading && !data ? (
        <FeedSkeleton />
      ) : error && !data ? (
        <LoadError message={error} onRetry={load} />
      ) : data && data.fresh.length === 0 && data.popular.length === 0 && data.suggestions.length === 0 ? (
        <NoFollowsEmpty onOpenMap={onOpenMap} />
      ) : data ? (
        <>
          {data.fresh.length > 0 && (
            <section aria-label={data.freshIsNearby ? 'New near your saved places' : 'New on nook'}>
              <h2 className="m-0 mb-3 font-display text-lg text-ink">
                {data.freshIsNearby ? 'New near your saved places' : 'New on nook'}
              </h2>
              <div className="flex flex-col gap-4">
                {data.fresh.slice(0, 6).map((pin) => (
                  <FeedCard key={pin.id} pin={pin} />
                ))}
              </div>
            </section>
          )}
          <PinStrip title="Most saved" pins={data.popular} />
          {data.suggestions.length > 0 && <FollowSuggestions people={data.suggestions} />}
        </>
      ) : null}
    </main>
  );
}

function PinStrip({ title, pins }: { title: string; pins: FeedPin[] }) {
  const navigate = useNavigate();
  if (pins.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="m-0 mb-3 font-display text-lg text-ink">{title}</h2>
      <ul className="m-0 p-0 list-none flex gap-3 overflow-x-auto pb-2 snap-x">
        {pins.map((pin) => (
          <li key={pin.id} className="snap-start shrink-0 w-[180px]">
            <button
              type="button"
              onClick={() => navigate(pinMapPath(pin.id))}
              className="w-full flex flex-col items-stretch text-left p-0 border border-black/[0.08] rounded-card bg-white overflow-hidden cursor-pointer shadow-card hover:shadow-md transition-shadow"
            >
              {pin.imageUrls[0] ? (
                <img src={imgThumbnail(pin.imageUrls[0]) ?? undefined} alt="" loading="lazy" decoding="async" className="w-full h-[120px] object-cover bg-sand-100 block" />
              ) : (
                <div aria-hidden="true" className="w-full h-[120px] bg-brand-50 text-brand-700 flex items-center justify-center">
                  <CategoryIcon category={pin.category} size={36} />
                </div>
              )}
              <div className="px-3 py-2.5">
                <div className="text-sm font-semibold text-ink leading-snug line-clamp-2 min-h-[2.5em]">
                  {pin.title}
                </div>
                <div className="mt-1 text-xs text-sand-500 truncate flex items-center gap-1">
                  <CategoryIcon category={pin.category} size={14} className="shrink-0 text-brand-700" />
                  {pin.bookmarkCount > 0 ? `Saved by ${pin.bookmarkCount}` : `by ${pin.authorRole === 'hostel' ? pin.authorHostelName ?? pin.authorUsername : pin.authorUsername}`}
                </div>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FollowSuggestions({ people }: { people: FollowSuggestion[] }) {
  const navigate = useNavigate();
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  async function follow(person: FollowSuggestion) {
    setBusy(person.id);
    try {
      await followUser(person.id);
      setFollowed((prev) => new Set(prev).add(person.id));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't follow.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-label="Travelers to follow">
      <h2 className="m-0 mb-3 font-display text-lg text-ink">Travelers to follow</h2>
      <ul className="m-0 p-0 list-none bg-white rounded-2xl border border-black/[0.08] divide-y divide-black/[0.06]">
        {people.map((p) => {
          const name = p.role === 'hostel' ? p.hostelName ?? p.username : p.username;
          const isFollowed = followed.has(p.id);
          return (
            <li key={p.id} className="flex items-center gap-3 px-4 py-3">
              <button
                type="button"
                onClick={() => navigate(profilePath(p.handle))}
                className="flex items-center gap-3 min-w-0 flex-1 text-left border-none bg-transparent p-0 cursor-pointer"
              >
                {p.avatarUrl ? (
                  <img src={imgAvatar(p.avatarUrl) ?? undefined} alt="" className="w-9 h-9 rounded-full object-cover bg-sand-100 shrink-0" />
                ) : (
                  <span aria-hidden="true" className="w-9 h-9 rounded-full bg-brand-100 text-brand-800 flex items-center justify-center shrink-0 text-sm font-bold">{name.charAt(0).toUpperCase()}</span>
                )}
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink truncate">{name}</span>
                  <span className="block text-xs text-sand-500">@{p.handle} · {p.pinCount} {p.pinCount === 1 ? 'pin' : 'pins'}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => void follow(p)}
                disabled={isFollowed || busy === p.id}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer disabled:cursor-default ${
                  isFollowed ? 'bg-white text-sand-500 border-black/15' : 'bg-brand-700 text-white border-brand-700'
                }`}
              >
                {isFollowed ? 'Following' : busy === p.id ? '…' : 'Follow'}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ───────────────────────────── Sub-components ─────────────────────────────

/**
 * One place in the feed: a big photo, category and age, the title (opens it
 * on the map), who pinned it, and a Save button that puts it on My Map.
 */
function FeedCard({ pin }: { pin: FeedPin }) {
  const displayName =
    pin.authorRole === 'hostel' ? pin.authorHostelName ?? pin.authorUsername : pin.authorUsername;
  const heroImage = pin.imageUrls[0] ? imgPopup(pin.imageUrls[0]) : null;
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const openOnMap = () => navigate(pinMapPath(pin.id));

  async function save() {
    if (saved || saving) return;
    setSaving(true);
    try {
      await addSavedPlace({
        title: pin.title,
        lat: pin.lat,
        lng: pin.lng,
        category: pin.category,
        source: 'community_pin',
        pinId: pin.id,
      });
      setSaved(true);
      toast.success('Saved to My Map');
    } catch (e) {
      // Already on My Map (unique pin per user): show it as saved.
      if ((e as { code?: string })?.code === '23505') setSaved(true);
      else toast.error('Could not save this place. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="bg-white rounded-[18px] overflow-hidden shadow-card">
      <button
        type="button"
        onClick={openOnMap}
        tabIndex={-1}
        aria-hidden="true"
        className="block w-full p-0 border-none bg-transparent cursor-pointer"
      >
        {heroImage ? (
          <img src={heroImage} alt="" loading="lazy" decoding="async" className="w-full h-[200px] object-cover bg-sand-100 block" />
        ) : (
          <div className="w-full h-[140px] bg-brand-50 text-brand-700 flex items-center justify-center">
            <CategoryIcon category={pin.category} size={40} />
          </div>
        )}
      </button>
      {heroImage && pin.photoCredit && (
        <p className="m-0 px-4 pt-1 text-[11px] leading-tight text-sand-600 truncate" title={`Photo: ${pin.photoCredit.replace(/^\s*photo:\s*/i, '')}`}>
          Photo: {pin.photoCredit.replace(/^\s*photo:\s*/i, '')}
        </p>
      )}

      <div className="px-4 pt-3 pb-3 flex flex-col gap-1.5">
        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-50 text-brand-800 font-semibold">
            <CategoryIcon category={pin.category} size={13} aria-hidden="true" />
            {categoryLabel(pin.category)}
          </span>
          <span className="text-muted">{formatRelativeTime(pin.createdAt)}</span>
        </div>

        <h3 className="m-0 font-display text-[19px] leading-snug">
          <button
            type="button"
            onClick={openOnMap}
            className="!p-0 !min-h-0 !min-w-0 !inline border-none bg-transparent text-left text-ink font-display font-semibold cursor-pointer hover:underline"
          >
            {pin.title}
          </button>
        </h3>

        {pin.description && (
          <p className="m-0 text-sm text-sand-700 leading-snug line-clamp-2">{pin.description}</p>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[13px] text-muted">
            by{' '}
            {pin.authorHandle ? (
              <a
                href={profilePath(pin.authorHandle)}
                onClick={(e) => {
                  e.preventDefault();
                  if (pin.authorHandle) navigate(profilePath(pin.authorHandle));
                }}
                className="font-semibold"
              >
                @{pin.authorHandle}
              </a>
            ) : (
              <span className="font-semibold">{displayName}</span>
            )}
            {pin.bookmarkCount > 0 && ` · ${pin.bookmarkCount} ${pin.bookmarkCount === 1 ? 'save' : 'saves'}`}
          </span>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            aria-pressed={saved}
            aria-label={saved ? `Saved ${pin.title} to My Map` : `Save ${pin.title} to My Map`}
            title={saved ? 'Saved to My Map' : 'Save to My Map'}
            className="w-11 h-11 !p-0 shrink-0 rounded-full border-none bg-transparent hover:bg-brand-50 text-brand-700 inline-flex items-center justify-center cursor-pointer disabled:cursor-wait"
          >
            <Star size={22} weight={saved ? 'fill' : 'regular'} aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}

function FeedSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="bg-white rounded-2xl border border-black/[0.08] overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-3">
            <div className="w-9 h-9 rounded-full bg-sand-200 animate-pulse" />
            <div className="flex-1">
              <div className="h-3 w-1/3 bg-sand-200 rounded animate-pulse mb-1.5" />
              <div className="h-2 w-1/4 bg-sand-200 rounded animate-pulse" />
            </div>
          </div>
          <div className="w-full h-48 bg-sand-200 animate-pulse" />
          <div className="px-4 py-3">
            <div className="h-4 w-2/3 bg-sand-200 rounded animate-pulse mb-2" />
            <div className="h-3 w-full bg-sand-200 rounded animate-pulse mb-1" />
            <div className="h-3 w-4/5 bg-sand-200 rounded animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  );
}

function NoFollowsEmpty({ onOpenMap }: { onOpenMap: () => void }) {
  return (
    <div className="bg-white rounded-2xl border border-black/[0.08] p-8 text-center">
      <div className="mb-3 flex justify-center text-brand-700"><Compass size={40} aria-hidden="true" /></div>
      <h2 className="text-lg font-bold mb-2">Your feed is waiting</h2>
      <p className="text-sm text-sand-600 mb-5 max-w-sm mx-auto">
        Follow other travelers and hostels to see their pins here as they share new spots. Browse
        the map to find people whose recommendations you trust, then tap their name on any pin.
      </p>
      <button
        type="button"
        onClick={onOpenMap}
        className="px-5 py-2 rounded-full bg-brand-700 text-white text-sm font-semibold hover:bg-brand-800"
      >
        Explore the map
      </button>
    </div>
  );
}

function EmptyFeed() {
  return (
    <div className="bg-white rounded-2xl border border-black/[0.08] p-8 text-center">
      <div className="mb-3 flex justify-center text-brand-700"><SunHorizon size={40} aria-hidden="true" /></div>
      <h2 className="text-lg font-bold mb-2">Nothing new yet</h2>
      <p className="text-sm text-sand-600 max-w-sm mx-auto">
        The travelers you follow haven't pinned anything recently. Check back later, or follow a
        few more people to make your feed livelier.
      </p>
    </div>
  );
}

// ────────────────────────── Helpers ───────────────────────────────────────

/**
 * Pretty-print a timestamp relative to now: "just now", "5m ago", "3h ago",
 * "2d ago". Falls back to "Mon 12 Apr" once we cross a week, since after
 * that "8 days ago" stops being intuitive. No deps — Intl.RelativeTimeFormat
 * would be overkill for five branches.
 */
function formatRelativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.round(hr / 24);
  if (day < 7) return `${day}d ago`;
  const date = new Date(iso);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

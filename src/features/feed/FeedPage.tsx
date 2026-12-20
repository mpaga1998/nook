import { useCallback, useEffect, useState } from 'react';
import { ArrowClockwise, Compass, MapTrifold, SunHorizon } from '@phosphor-icons/react';
import { IconButton, PageHeader } from '../../components/ui';
import { useNavigate } from 'react-router';
import { LoadError } from '../../components/LoadError';
import { pinMapPath, profilePath } from '../../lib/navigation';
import { fetchDiscovery, fetchFeed, type Discovery, type FeedPin, type FollowSuggestion } from './feedApi';
import { followUser } from '../profile/followApi';
import { toast } from 'sonner';
import { imgAvatar, imgPopup, imgThumbnail } from '../../lib/imageTransforms';
import { CategoryIcon } from '../../components/ui';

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
  onBack: () => void;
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
    <div className="min-h-screen bg-lace text-ink">
      <PageHeader
        onBack={onBack}
        title="Feed"
        right={
          tab === 'following' ? (
            <IconButton label={loading ? 'Loading…' : 'Refresh'} onClick={loadInitial} disabled={loading}>
              <ArrowClockwise size={20} />
            </IconButton>
          ) : undefined
        }
      />

      <div role="tablist" aria-label="Feed" className="max-w-2xl mx-auto px-4 sm:px-6 pt-4 flex gap-2">
        {(['for_you', 'following'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-full text-sm font-semibold border cursor-pointer ${
              tab === t ? 'bg-dusk text-white border-dusk' : 'bg-white text-ink border-black/15 hover:bg-sand-50'
            }`}
          >
            {t === 'for_you' ? 'For you' : 'Following'}
          </button>
        ))}
      </div>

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
          <PinStrip
            title={data.freshIsNearby ? 'New near your saved places' : 'New on nook'}
            pins={data.fresh}
          />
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

function FeedCard({ pin }: { pin: FeedPin }) {
  const displayName =
    pin.authorRole === 'hostel' ? pin.authorHostelName ?? pin.authorUsername : pin.authorUsername;
  const heroImage = pin.imageUrls[0] ? imgPopup(pin.imageUrls[0]) : null;

  const navigate = useNavigate();
  const goToAuthor = () => {
    if (pin.authorHandle) navigate(profilePath(pin.authorHandle));
  };

  return (
    <article className="bg-white rounded-2xl border border-black/[0.08] shadow-sm overflow-hidden">
      {/* Author header */}
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={goToAuthor}
          disabled={!pin.authorHandle}
          className={`flex items-center gap-3 min-w-0 ${
            pin.authorHandle ? 'cursor-pointer hover:opacity-80' : 'cursor-default'
          }`}
          aria-label={pin.authorHandle ? `View @${pin.authorHandle}` : displayName}
        >
          {pin.authorAvatarUrl ? (
            <img
              src={imgAvatar(pin.authorAvatarUrl) ?? undefined}
              alt=""
              loading="lazy"
              decoding="async"
              className="w-9 h-9 rounded-full object-cover bg-sand-100 flex-shrink-0"
            />
          ) : (
            <div aria-hidden="true" className="w-9 h-9 rounded-full bg-brand-100 text-brand-800 flex items-center justify-center text-sm font-bold flex-shrink-0">
              {displayName.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 text-left">
            <div className="text-sm font-semibold truncate">{displayName}</div>
            <div className="text-xs text-sand-500">
              {pin.authorHandle && <span>@{pin.authorHandle} · </span>}
              {formatRelativeTime(pin.createdAt)}
            </div>
          </div>
        </button>
      </div>

      {/* Optional image */}
      {heroImage && (
        <img
          src={heroImage}
          alt=""
          loading="lazy"
          decoding="async"
          className="w-full max-h-[420px] object-cover bg-sand-100"
        />
      )}
      {heroImage && pin.photoCredit && (
        <p className="m-0 px-4 pt-1 text-[11px] leading-tight text-sand-600 truncate" title={`Photo: ${pin.photoCredit.replace(/^\s*photo:\s*/i, '')}`}>
          Photo: {pin.photoCredit.replace(/^\s*photo:\s*/i, '')}
        </p>
      )}

      {/* Body */}
      <div className="px-4 py-3">
        <h2 className="font-display text-lg text-ink mb-1.5 flex items-start gap-2 leading-snug">
          <CategoryIcon category={pin.category} size={18} className="mt-1 shrink-0 text-brand-700" />
          {pin.title}
        </h2>
        {pin.description && (
          <p
            className="text-sm text-sand-700 leading-snug overflow-hidden"
            style={{
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
            }}
          >
            {pin.description}
          </p>
        )}
      </div>

      {/* Footer actions */}
      <div className="flex items-center gap-2 px-4 py-2 border-t border-black/[0.06]">
        <button
          type="button"
          onClick={() => navigate(pinMapPath(pin.id))}
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border-none bg-transparent text-brand-700 text-sm font-semibold hover:bg-brand-50"
        >
          <MapTrifold size={18} aria-hidden="true" /> View on map
        </button>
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarBlank, Compass, Lightning, MapPin, MapTrifold, SealCheck, Wallet, X } from "@phosphor-icons/react";
import { CategoryIcon, PageHeader } from '../../components/ui';
import { useFocusTrap } from '../../components/ui/useFocusTrap';
import { toast } from 'sonner';
import {
  fetchPublicItinerariesByUserId,
  fetchPublicPinsByUserId,
  fetchPublicProfileByHandle,
  type PublicItinerary,
  type PublicPin,
  type PublicProfile,
} from './publicProfileApi';
import { followUser, isFollowing, unfollowUser } from './followApi';
import { blockUser, isBlocked, reportErrorMessage, reportProfile, unblockUser } from './safetyApi';
import { ReportDialog } from '../../components/ReportDialog';
import { useConfirm } from '../../components/dialogContext';
import { track } from '../../lib/analytics';
import { supabase } from '../../lib/supabaseClient';
import { imgAvatar, imgThumbnail } from '../../lib/imageTransforms';
import { useNavigate } from 'react-router';
import { tripPath } from '../../lib/navigation';

/**
 * 5.1: /u/:handle public profile page.
 *
 * Loads three things in parallel after the handle resolves:
 *   1. the profile (avatar / username / bio / role)
 *   2. their public pins (any pin they've authored that isn't hidden)
 *   3. their PUBLIC itineraries (RLS gates non-owners to is_public = true)
 *
 * Renders a 404 state when the handle doesn't match any profile. The
 * intentional UX choice: pins always show, itineraries only show when the
 * owner has flipped them public — this mirrors how Twitter / Instagram
 * default to public for some content types and private for others.
 */

interface PublicProfilePageProps {
  handle: string;
  onBack: () => void;
}

type ItineraryDetail = PublicItinerary | null;

export function PublicProfilePage({ handle, onBack }: PublicProfilePageProps) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [pins, setPins] = useState<PublicPin[]>([]);
  const [itineraries, setItineraries] = useState<PublicItinerary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openItinerary, setOpenItinerary] = useState<ItineraryDetail>(null);

  // 5.2: viewer identity + follow state. Both nullable until the auth
  // round-trip completes — `following` stays null while we don't know yet
  // (button shows a loading state instead of guessing).
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [following, setFollowing] = useState<boolean | null>(null);
  const [followBusy, setFollowBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const confirm = useConfirm();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const profileData = await fetchPublicProfileByHandle(handle);
      if (!profileData) {
        setProfile(null);
        return;
      }
      setProfile(profileData);

      // Pins + itineraries can fetch in parallel — they're both anon reads.
      // The follow check needs the profile id, so it joins this batch too.
      const [pinsData, itinData, viewerData, followingData, blockedData] = await Promise.all([
        fetchPublicPinsByUserId(profileData.id),
        fetchPublicItinerariesByUserId(profileData.id),
        supabase.auth.getUser(),
        isFollowing(profileData.id),
        isBlocked(profileData.id),
      ]);
      setBlocked(blockedData);
      setPins(pinsData);
      setItineraries(itinData);
      setViewerId(viewerData.data.user?.id ?? null);
      setFollowing(followingData);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Failed to load profile';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [handle]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Optimistic follow toggle. Flip locally first (state + cached count) so
   * the button + counter feel instantaneous, then call the API and revert
   * on failure. Mirrors the optimism pattern in SavedItinerariesTab's
   * is_public toggle.
   */
  const handleToggleFollow = useCallback(async () => {
    if (!profile || followBusy) return;
    if (!viewerId) {
      toast.error('Sign in to follow travelers.');
      return;
    }
    if (viewerId === profile.id) return; // can't follow yourself

    const next = !following;
    setFollowBusy(true);
    setFollowing(next);
    setProfile((p) =>
      p ? { ...p, followersCount: Math.max(0, p.followersCount + (next ? 1 : -1)) } : p
    );

    try {
      if (next) {
        await followUser(profile.id);
        track('follow_added');
      } else {
        await unfollowUser(profile.id);
      }
    } catch (e) {
      // Revert.
      setFollowing(!next);
      setProfile((p) =>
        p ? { ...p, followersCount: Math.max(0, p.followersCount - (next ? 1 : -1)) } : p
      );
      const message = e instanceof Error ? e.message : 'Failed to update follow';
      toast.error(message);
    } finally {
      setFollowBusy(false);
    }
  }, [profile, viewerId, following, followBusy]);

  const handleToggleBlock = useCallback(async () => {
    if (!profile || !viewerId || viewerId === profile.id) return;
    const name = `@${profile.handle}`;
    if (!blocked) {
      const ok = await confirm({
        title: `Block ${name}?`,
        message:
          "You won't see their pins or comments, and you'll stop following each other. They can't follow you or comment on your pins. They aren't told.",
        confirmLabel: 'Block',
        destructive: true,
      });
      if (!ok) return;
    }
    try {
      if (blocked) {
        await unblockUser(profile.id);
        toast.success(`Unblocked ${name}`);
      } else {
        await blockUser(profile.id);
        toast.success(`Blocked ${name}`);
      }
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Something went wrong');
    }
  }, [profile, viewerId, blocked, confirm, load]);

  // Profile not-found takes over the whole page so the user lands on a clear
  // message instead of staring at an empty layout.
  if (!loading && !profile && !error) {
    return <NotFound onBack={onBack} />;
  }

  return (
    <div className="min-h-screen bg-lace text-ink">
      <Header onBack={onBack} />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6">
        {error && (
          <div className="mb-4 px-3.5 py-3 rounded-[10px] bg-red-100 text-red-900 text-sm border border-red-200">
            {error}
          </div>
        )}

        {loading && !profile ? (
          <ProfileSkeleton />
        ) : profile ? (
          <>
            <ProfileHeader
              profile={profile}
              pinCount={pins.length}
              itineraryCount={itineraries.length}
              viewerId={viewerId}
              following={following}
              followBusy={followBusy}
              onToggleFollow={handleToggleFollow}
              blocked={blocked}
            />

            {viewerId && viewerId !== profile.id && (
              <SafetyBar
                handle={profile.handle}
                blocked={blocked}
                onToggleBlock={handleToggleBlock}
                onReport={() => setReportOpen(true)}
              />
            )}

            <Section
              title="Pins"
              count={pins.length}
              empty={
                viewerId === profile.id
                  ? "You haven't shared any pins yet. Open the map and tap a spot you loved to pin it for other travelers."
                  : 'No pins yet. Check back after their next trip.'
              }
            >
              {pins.length > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {pins.map((pin) => (
                    <PinCard key={pin.id} pin={pin} />
                  ))}
                </div>
              )}
            </Section>

            <Section title="Public itineraries" count={itineraries.length} empty={
                viewerId === profile.id
                  ? 'No public itineraries yet. Plan a trip from the home screen, save it, then make it public to show it here.'
                  : 'No public itineraries yet.'
              }
            >
              {itineraries.length > 0 && (
                <div className="flex flex-col gap-3">
                  {itineraries.map((it) => (
                    <ItineraryCard key={it.id} itinerary={it} onOpen={setOpenItinerary} />
                  ))}
                </div>
              )}
            </Section>
          </>
        ) : null}
      </main>

      {reportOpen && profile && (
        <ReportDialog
          title={`Report @${profile.handle}`}
          message="Tell us what's wrong with this profile. Admins review every report."
          placeholder="e.g. Fake account, harassment, spam…"
          requireReason
          onCancel={() => setReportOpen(false)}
          onSubmit={async (reason) => {
            try {
              await reportProfile(profile.id, reason);
              setReportOpen(false);
              toast.success('Report sent. Thanks for keeping nook kind.');
            } catch (err) {
              toast.error(reportErrorMessage(err));
            }
          }}
        />
      )}

      {openItinerary && (
        <ItineraryDetailModal itinerary={openItinerary} onClose={() => setOpenItinerary(null)} />
      )}
    </div>
  );
}

// ───────────────────────────── Sub-components ─────────────────────────────

function SafetyBar({
  handle,
  blocked,
  onToggleBlock,
  onReport,
}: {
  handle: string;
  blocked: boolean;
  onToggleBlock: () => void;
  onReport: () => void;
}) {
  return (
    <div className="-mt-4 mb-6 flex items-center gap-3 flex-wrap text-xs text-sand-500 px-1">
      {blocked && (
        <span className="text-sand-700">
          You blocked @{handle}. You won't see their pins or comments.
        </span>
      )}
      <button
        type="button"
        onClick={onToggleBlock}
        className="underline hover:text-sand-900 bg-transparent border-none p-0 cursor-pointer"
      >
        {blocked ? 'Unblock' : 'Block'}
      </button>
      <button
        type="button"
        onClick={onReport}
        className="underline hover:text-sand-900 bg-transparent border-none p-0 cursor-pointer"
      >
        Report profile
      </button>
    </div>
  );
}

function Header({ onBack }: { onBack: () => void }) {
  return <PageHeader onBack={onBack} title="Profile" />;
}

function ProfileHeader({
  profile,
  pinCount,
  itineraryCount,
  viewerId,
  following,
  followBusy,
  onToggleFollow,
  blocked,
}: {
  blocked: boolean;
  profile: PublicProfile;
  pinCount: number;
  itineraryCount: number;
  viewerId: string | null;
  following: boolean | null;
  followBusy: boolean;
  onToggleFollow: () => void;
}) {
  const initials = useMemo(() => {
    return (
      profile.username
        ?.split(/\s+/)
        .map((s) => s[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase() || '?'
    );
  }, [profile.username]);

  const displayName =
    profile.role === 'hostel'
      ? profile.hostelName ?? profile.username
      : profile.username;

  // Hide the follow button on:
  //   - your own profile (can't follow yourself; CHECK constraint enforces it)
  //   - signed-out visitors (viewerId === null)
  //
  // Anonymous visitors still see the counts — they're public — they just
  // don't get an action surface.
  const showFollowButton = viewerId !== null && viewerId !== profile.id && !blocked;

  return (
    <section className="bg-white rounded-2xl border border-black/[0.08] p-5 mb-6 shadow-sm">
      <div className="flex flex-col sm:flex-row gap-5">
        <div className="flex-shrink-0">
          {profile.avatarUrl ? (
            <img
              src={imgAvatar(profile.avatarUrl) ?? undefined}
              alt={`${displayName} avatar`}
              loading="lazy"
              decoding="async"
              className="w-24 h-24 rounded-full object-cover bg-sand-100 border border-black/[0.08]"
            />
          ) : (
            <div className="w-24 h-24 rounded-full bg-sand-100 flex items-center justify-center text-2xl font-bold text-sand-500 border border-black/[0.08]">
              {initials}
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl font-bold truncate">{displayName}</h2>
                {profile.role === 'hostel' && (
                  <span
                    className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-800 text-xs font-semibold"
                    title="nook checked that this account belongs to the hostel"
                  >
                    <SealCheck size={14} weight="fill" className="inline align-[-2px] mr-1" aria-hidden="true" />Verified hostel
                  </span>
                )}
              </div>
              <p className="text-sm text-sand-500 mt-0.5">@{profile.handle}</p>
            </div>

            {showFollowButton && (
              <FollowButton
                following={following}
                busy={followBusy}
                onClick={onToggleFollow}
              />
            )}
          </div>

          {profile.bio && (
            <p className="text-sm text-sand-700 mt-3 whitespace-pre-wrap">{profile.bio}</p>
          )}

          <div className="flex gap-4 mt-4 text-xs text-sand-500 flex-wrap">
            <span>
              <strong className="text-sand-900">{profile.followersCount}</strong>{' '}
              {profile.followersCount === 1 ? 'follower' : 'followers'}
            </span>
            <span>
              <strong className="text-sand-900">{profile.followingCount}</strong> following
            </span>
            <span>
              <strong className="text-sand-900">{pinCount}</strong> pins
            </span>
            <span>
              <strong className="text-sand-900">{itineraryCount}</strong> public itineraries
            </span>
            {profile.age != null && profile.role !== 'hostel' && (
              <span>
                <strong className="text-sand-900">{profile.age}</strong> y/o
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function FollowButton({
  following,
  busy,
  onClick,
}: {
  following: boolean | null;
  busy: boolean;
  onClick: () => void;
}) {
  // While the initial isFollowing check is in flight, show a neutral
  // "Loading…" state instead of guessing — guessing wrong would briefly
  // flash the wrong label.
  if (following === null) {
    return (
      <button
        type="button"
        disabled
        className="px-4 py-1.5 rounded-full border border-black/15 bg-white text-sm font-semibold text-sand-500 cursor-not-allowed"
        aria-label="Checking follow status"
      >
        Loading…
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-pressed={following}
      className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-colors ${
        following
          ? 'border border-black/15 bg-white text-sand-700 hover:bg-red-50 hover:text-red-700 hover:border-red-200'
          : 'border-none bg-brand-700 text-white hover:bg-brand-800'
      } ${busy ? 'opacity-60 cursor-wait' : 'cursor-pointer'}`}
    >
      {following ? 'Following' : 'Follow'}
    </button>
  );
}

function Section({
  title,
  count,
  empty,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-8">
      <h2 className="text-sm font-bold uppercase tracking-wide text-sand-500 mb-3">
        {title} {count > 0 && <span className="text-sand-500">({count})</span>}
      </h2>
      {count === 0 ? (
        <p className="text-sm text-sand-500 italic">{empty}</p>
      ) : (
        children
      )}
    </section>
  );
}

function PinCard({ pin }: { pin: PublicPin }) {
  const thumb = pin.imageUrls[0] ? imgThumbnail(pin.imageUrls[0]) : null;
  return (
    <article className="bg-white rounded-xl border border-black/[0.08] overflow-hidden shadow-sm">
      {thumb ? (
        <img
          src={thumb}
          alt=""
          loading="lazy"
          decoding="async"
          className="w-full aspect-[4/3] object-cover bg-sand-100"
        />
      ) : (
        <div className="w-full aspect-[4/3] bg-brand-50 text-brand-700 flex items-center justify-center">
          <CategoryIcon category={pin.category} size={32} />
        </div>
      )}
      <div className="p-2.5">
        <h3 className="text-sm font-semibold leading-snug line-clamp-2 flex items-start gap-1.5">
          <CategoryIcon category={pin.category} size={14} className="mt-[3px] shrink-0 text-brand-700" />
          {pin.title}
        </h3>
      </div>
    </article>
  );
}

function ItineraryCard({
  itinerary,
  onOpen,
}: {
  itinerary: PublicItinerary;
  onOpen: (it: PublicItinerary) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(itinerary)}
      className="bg-white rounded-xl border border-black/[0.08] hover:border-brand-700 hover:bg-brand-50 p-4 text-left flex flex-col gap-1.5 transition-colors shadow-sm"
    >
      <div className="text-base font-bold text-ink">{itinerary.title}</div>
      <div className="text-[13px] text-muted flex flex-col gap-1">
        {(itinerary.arrivalLocation || itinerary.departureLocation) && (
          <div className="flex items-center gap-1.5">
            <MapPin size={14} className="shrink-0" aria-hidden="true" />{itinerary.arrivalLocation ?? '?'} → {itinerary.departureLocation ?? '?'}
          </div>
        )}
        {itinerary.startDate && itinerary.endDate && (
          <div className="flex items-center gap-1.5">
            <CalendarBlank size={14} className="shrink-0" aria-hidden="true" />{new Date(itinerary.startDate).toLocaleDateString()} to{' '}
            {new Date(itinerary.endDate).toLocaleDateString()}
          </div>
        )}
        {itinerary.travelPace && (
          <div className="flex items-center gap-1.5">
            <Lightning size={14} className="shrink-0" aria-hidden="true" />{itinerary.travelPace.charAt(0).toUpperCase() + itinerary.travelPace.slice(1)} pace
          </div>
        )}
        {itinerary.budget && <div className="flex items-center gap-1.5"><Wallet size={14} className="shrink-0" aria-hidden="true" />{itinerary.budget.replace(/-/g, ' ').toUpperCase()}</div>}
      </div>
    </button>
  );
}

function ItineraryDetailModal({
  itinerary,
  onClose,
}: {
  itinerary: PublicItinerary;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, onClose);
  const navigate = useNavigate();
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-black/40 flex items-center justify-center z-[1001] p-4"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="public-itinerary-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-[0_18px_48px_rgba(0,0,0,0.22)] w-[min(720px,100%)] max-h-[90vh] overflow-auto"
      >
        <div className="flex justify-between items-start p-5 border-b border-black/[0.08] sticky top-0 bg-white">
          <h3 id="public-itinerary-title" className="text-lg font-bold text-ink m-0">{itinerary.title}</h3>
          <button
            onClick={() => navigate(tripPath(itinerary.id))}
            className="ml-auto mr-1 px-3 py-1.5 rounded-full border-none bg-brand-700 text-white text-[13px] font-semibold cursor-pointer whitespace-nowrap"
          >
            <MapTrifold size={16} className="inline align-[-3px] mr-1" aria-hidden="true" />Show on map
          </button>
          <button
            onClick={onClose}
            className="border-none bg-transparent text-2xl cursor-pointer px-2 py-1 text-sand-500"
            aria-label="Close"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="p-5">
          {itinerary.markdownContent ? (
            <pre className="whitespace-pre-wrap text-sm leading-relaxed text-ink font-sans">
              {itinerary.markdownContent}
            </pre>
          ) : (
            <p className="text-sm text-sand-500 italic">No content.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <>
      <div className="bg-white rounded-2xl border border-black/[0.08] p-5 mb-6 flex gap-5">
        <div className="w-24 h-24 rounded-full bg-sand-200 animate-pulse flex-shrink-0" />
        <div className="flex-1 flex flex-col gap-2">
          <div className="h-5 w-1/3 bg-sand-200 rounded animate-pulse" />
          <div className="h-3 w-1/4 bg-sand-200 rounded animate-pulse" />
          <div className="h-3 w-3/4 bg-sand-200 rounded animate-pulse mt-2" />
          <div className="h-3 w-1/2 bg-sand-200 rounded animate-pulse" />
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-8">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="aspect-[4/3] rounded-xl bg-sand-200 animate-pulse" />
        ))}
      </div>
    </>
  );
}

function NotFound({ onBack }: { onBack: () => void }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-lace text-ink p-6 text-center">
      <div className="mb-4 text-brand-700"><Compass size={48} aria-hidden="true" /></div>
      <h1 className="text-2xl font-bold mb-2">Profile not found</h1>
      <p className="text-sm text-sand-500 mb-6 max-w-md">
        We couldn't find a nook profile with that handle. The user may have changed
        their handle, or the link might be a typo.
      </p>
      <button
        type="button"
        onClick={onBack}
        className="px-4 py-2 rounded-md bg-brand-700 hover:bg-brand-800 text-white text-sm font-semibold"
      >
        Go home
      </button>
    </div>
  );
}

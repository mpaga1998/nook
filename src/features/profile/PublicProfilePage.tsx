import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarBlank, Compass, GearSix, Lightning, MapPin, MapTrifold, SealCheck, Wallet, X } from "@phosphor-icons/react";
import { CategoryIcon, IconButton, PageHeader } from '../../components/ui';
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
import { pinMapPath, tripPath } from '../../lib/navigation';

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
  /** Left out on the Profile tab, where this is your own profile. */
  onBack?: () => void;
  /** Profile tab: the gear button that opens your settings. */
  onOpenSettings?: () => void;
}

type ProfileTab = 'pins' | 'trips';

type ItineraryDetail = PublicItinerary | null;

export function PublicProfilePage({ handle, onBack, onOpenSettings }: PublicProfilePageProps) {
  const [tab, setTab] = useState<ProfileTab>('pins');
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
  const navigate = useNavigate();
  if (!loading && !profile && !error) {
    return <NotFound onBack={onBack ?? (() => navigate('/'))} />;
  }

  const isOwn = !!profile && viewerId === profile.id;

  return (
    <div className="min-h-full bg-lace text-ink">
      <PageHeader
        onBack={onBack}
        title={profile ? `@${profile.handle}` : 'Profile'}
        right={
          onOpenSettings ? (
            <IconButton label="Settings" variant="surface" onClick={onOpenSettings}>
              <GearSix size={22} aria-hidden="true" />
            </IconButton>
          ) : undefined
        }
      />

      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-5 pb-8">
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
              viewerId={viewerId}
              following={following}
              followBusy={followBusy}
              onToggleFollow={handleToggleFollow}
              blocked={blocked}
              onEditProfile={isOwn ? onOpenSettings : undefined}
            />

            {viewerId && !isOwn && (
              <SafetyBar
                handle={profile.handle}
                blocked={blocked}
                onToggleBlock={handleToggleBlock}
                onReport={() => setReportOpen(true)}
              />
            )}

            <div role="tablist" aria-label="Profile" className="mt-5 mb-4 flex border-b border-black/[0.1]">
              {([
                ['pins', `Pins (${pins.length})`],
                ['trips', `Trips (${itineraries.length})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`flex-1 h-11 border-0 border-b-2 rounded-none bg-transparent text-sm cursor-pointer transition-colors ${
                    tab === key ? 'border-brand-700 text-brand-700 font-semibold' : 'border-transparent text-muted font-medium hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'pins' ? (
              pins.length === 0 ? (
                <EmptyNote>
                  {isOwn
                    ? "You haven't shared any pins yet. Open the map and tap a spot you loved to pin it for other travelers."
                    : 'No pins yet. Check back after their next trip.'}
                </EmptyNote>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {pins.map((pin) => (
                    <PinTile key={pin.id} pin={pin} onOpen={() => navigate(pinMapPath(pin.id))} />
                  ))}
                </div>
              )
            ) : itineraries.length === 0 ? (
              <EmptyNote>
                {isOwn
                  ? 'No public trips yet. Plan a trip on the Plan tab, save it, then make it public to show it here.'
                  : 'No public trips yet.'}
              </EmptyNote>
            ) : (
              <div className="flex flex-col gap-3">
                {itineraries.map((it) => (
                  <ItineraryCard key={it.id} itinerary={it} onOpen={setOpenItinerary} />
                ))}
              </div>
            )}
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

function ProfileHeader({
  profile,
  pinCount,
  viewerId,
  following,
  followBusy,
  onToggleFollow,
  blocked,
  onEditProfile,
}: {
  blocked: boolean;
  profile: PublicProfile;
  pinCount: number;
  viewerId: string | null;
  following: boolean | null;
  followBusy: boolean;
  onToggleFollow: () => void;
  onEditProfile?: () => void;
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

  // No follow button on your own profile (a CHECK constraint forbids it
  // anyway) or for signed-out visitors, who still see the public counts.
  const showFollowButton = viewerId !== null && viewerId !== profile.id && !blocked;

  return (
    <section className="flex flex-col items-center text-center gap-1.5">
      {profile.avatarUrl ? (
        <img
          src={imgAvatar(profile.avatarUrl) ?? undefined}
          alt={`${displayName} avatar`}
          loading="lazy"
          decoding="async"
          className="w-[84px] h-[84px] rounded-full object-cover bg-sand-100"
        />
      ) : (
        <div aria-hidden="true" className="w-[84px] h-[84px] rounded-full bg-brand-100 text-brand-800 flex items-center justify-center text-3xl font-bold">
          {initials}
        </div>
      )}

      <h2 className="m-0 mt-1.5 font-display text-2xl leading-tight">{displayName}</h2>
      {profile.role === 'hostel' && (
        <span
          className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-800 text-xs font-semibold"
          title="nook checked that this account belongs to the hostel"
        >
          <SealCheck size={14} weight="fill" className="inline align-[-2px] mr-1" aria-hidden="true" />Verified hostel
        </span>
      )}
      <p className="m-0 text-sm text-muted">
        @{profile.handle}
        {profile.age != null && profile.role !== 'hostel' && ` · ${profile.age}`}
      </p>

      {profile.bio && (
        <p className="m-0 mt-1 max-w-md text-[15px] leading-relaxed text-sand-700 whitespace-pre-wrap">{profile.bio}</p>
      )}

      <dl className="m-0 mt-2 flex gap-7">
        {[
          [pinCount, pinCount === 1 ? 'pin' : 'pins'],
          [profile.followersCount, profile.followersCount === 1 ? 'follower' : 'followers'],
          [profile.followingCount, 'following'],
        ].map(([n, label]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-xs font-medium text-muted">{label}</dt>
            <dd className="m-0 text-lg font-bold text-ink">{n}</dd>
          </div>
        ))}
      </dl>

      {showFollowButton && (
        <div className="mt-2">
          <FollowButton following={following} busy={followBusy} onClick={onToggleFollow} />
        </div>
      )}
      {onEditProfile && (
        <button
          type="button"
          onClick={onEditProfile}
          className="mt-2 h-11 px-6 rounded-full border border-brand-700 bg-transparent text-brand-700 text-sm font-semibold cursor-pointer hover:bg-brand-50"
        >
          Edit profile
        </button>
      )}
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

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="m-0 py-6 text-center text-sm text-muted">{children}</p>;
}

/** Square photo tile with the title over a dark fade; opens the pin on the map. */
function PinTile({ pin, onOpen }: { pin: PublicPin; onOpen: () => void }) {
  const thumb = pin.imageUrls[0] ? imgThumbnail(pin.imageUrls[0]) : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="relative !block w-full aspect-square !p-0 rounded-xl overflow-hidden border-none bg-brand-50 cursor-pointer text-left"
    >
      {thumb ? (
        <img src={thumb} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-brand-700">
          <CategoryIcon category={pin.category} size={30} />
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 px-2 pt-6 pb-1.5 bg-gradient-to-t from-black/70 to-transparent">
        <span className="block text-white text-xs font-semibold leading-tight line-clamp-2">{pin.title}</span>
      </span>
    </button>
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
      <div className="flex flex-col items-center gap-2 mb-8">
        <div className="w-[84px] h-[84px] rounded-full bg-sand-200 animate-pulse" />
        <div className="h-5 w-40 bg-sand-200 rounded animate-pulse mt-1" />
        <div className="h-3 w-24 bg-sand-200 rounded animate-pulse" />
        <div className="h-3 w-56 bg-sand-200 rounded animate-pulse mt-2" />
      </div>
      <div className="grid grid-cols-3 gap-2 mb-8">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="aspect-square rounded-xl bg-sand-200 animate-pulse" />
        ))}
      </div>
    </>
  );
}

function NotFound({ onBack }: { onBack: () => void }) {
  return (
    <div className="min-h-full flex flex-col items-center justify-center bg-lace text-ink p-6 text-center">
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

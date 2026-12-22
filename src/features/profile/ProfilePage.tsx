import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { pinMapPath } from '../../lib/navigation';
import { Bell, CaretRight, ShieldCheck, SignOut, Star, UserCircle, WarningCircle } from '@phosphor-icons/react';
import { supabase } from '../../lib/supabaseClient';
import { Skeleton } from '../../components/Skeleton';
import { PageHeader } from '../../components/ui';
import { useConfirm } from '../../components/dialogContext';
import { InstallHint } from '../home/InstallHint';
import { isCurrentUserAdmin } from '../admin/adminApi';
import { countUnread } from '../notifications/notificationsApi';
import { getMyProfile, type Profile } from './profileApi';
import { ProfileInfoTab } from './tabs/ProfileInfoTab';
import { MyPlacesTab } from './tabs/MyPlacesTab';
import { countSavedPlaces } from '../savedPlaces/savedPlacesApi';
import { errorMessage } from '../../lib/errors';
import type { PlanRouteState } from '../plan/PlanPage';

type Section = 'menu' | 'profile' | 'saved';

const SECTION_TITLE: Record<Section, string> = {
  menu: 'Settings',
  profile: 'Profile info',
  saved: 'My places',
};

/**
 * Supabase can return `dob` as `'YYYY-MM-DD'` (DATE column) or as a full ISO
 * timestamp if the column was accidentally created as timestamptz. HTML
 * `<input type="date">` silently rejects any value that is not strictly
 * `YYYY-MM-DD`, which manifests as the DOB field being blank on reopen even
 * though the save succeeded. Slice defensively so both column types display.
 */
function normalizeDobForDateInput(raw: string | null | undefined): string {
  if (!raw) return '';
  // Both 'YYYY-MM-DD' and 'YYYY-MM-DDTHH:mm:ss±HH:mm' have the date in [0, 10).
  return raw.slice(0, 10);
}

/**
 * Settings (/me/settings, from the gear on your profile): your account,
 * saved places, notifications and sign-out. Trips live on the Plan tab.
 */
export function ProfilePage({ onBack }: { onBack?: () => void }) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<Section>('menu');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [savedPlacesCount, setSavedPlacesCount] = useState<number | null>(null);
  const [unread, setUnread] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Badges are best-effort and independent of the profile load.
    countSavedPlaces().then((n) => { if (!cancelled) setSavedPlacesCount(n); }).catch(() => {});
    countUnread().then((n) => { if (!cancelled) setUnread(n); }).catch(() => {});
    isCurrentUserAdmin().then((ok) => { if (!cancelled) setIsAdmin(ok); }).catch(() => {});

    (async () => {
      try {
        const { data: userData } = await supabase.auth.getUser();
        if (cancelled) return;
        setEmail(userData.user?.email ?? '');
        const p = await getMyProfile();
        if (!cancelled) setProfile(p);
      } catch (e) {
        if (!cancelled) setErr(errorMessage(e, 'Failed to load profile'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function signOut() {
    const ok = await confirm({
      title: 'Sign out?',
      message: 'You can sign back in any time. Your pins and trips stay saved.',
      confirmLabel: 'Sign out',
      cancelLabel: 'Stay signed in',
    });
    if (ok) await supabase.auth.signOut();
  }

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

  return (
    <div className="min-h-full bg-lace text-ink">
      <PageHeader
        title={SECTION_TITLE[section]}
        onBack={section === 'menu' ? onBack : () => setSection('menu')}
      />
      <div className="max-w-2xl mx-auto pb-8">
        {section === 'menu' ? (
          <MenuScreen
            name={profile ? displayName(profile) : null}
            avatarUrl={profile?.avatar_url ?? null}
            items={[
              { key: 'profile', icon: <UserCircle size={26} aria-hidden="true" />, label: 'Profile info', hint: 'Name, photo, account', onClick: () => setSection('profile') },
              { key: 'saved', icon: <Star size={26} aria-hidden="true" />, label: 'My places', hint: 'Places you saved', count: savedPlacesCount, onClick: () => setSection('saved') },
              { key: 'notifications', icon: <Bell size={26} aria-hidden="true" />, label: 'Notifications', hint: 'Likes, comments, new followers', count: unread, countLabel: 'unread', onClick: () => navigate('/notifications') },
              ...(isAdmin
                ? [{ key: 'admin', icon: <ShieldCheck size={26} aria-hidden="true" />, label: 'Moderation', hint: 'Reports and hostel applications', onClick: () => navigate('/admin') }]
                : []),
              { key: 'signout', icon: <SignOut size={26} aria-hidden="true" />, label: 'Sign out', onClick: () => void signOut() },
            ]}
            onNavigate={navigate}
          />
        ) : (
          <div className="bg-surface sm:m-4 sm:rounded-card sm:shadow-card">
        {loading ? (
          <LoadingScreen isMobile={isMobile} />
        ) : err ? (
          <ErrorScreen message={err} />
        ) : section === 'profile' && profile ? (
          <ProfileInfoTab
            isMobile={isMobile}
            profile={profile}
            email={email}
            initialFirstName={profile.first_name ?? ''}
            initialLastName={profile.last_name ?? ''}
            initialUsername={profile.username ?? ''}
            initialCountryCode={profile.country_code ?? ''}
            initialDob={normalizeDobForDateInput(profile.dob)}
            onAvatarChange={(url) => setProfile((p) => (p ? { ...p, avatar_url: url } : p))}
            // Signing out swaps this route for the sign-in page; nothing else to do.
            onSignOut={() => {}}
          />
        ) : section === 'saved' ? (
          <MyPlacesTab
            isMobile={isMobile}
            onOpenPin={(pinId) => navigate(pinMapPath(pinId))}
            onPlanTrip={(titles) => {
              const state: PlanRouteState = { openPlanner: true, attractions: titles };
              navigate('/plan', { state });
            }}
          />
        ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

function displayName(p: Profile): string {
  const full = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return full || p.username || 'Traveler';
}

type MenuItem = {
  key: string;
  icon: ReactNode;
  label: string;
  hint?: string;
  count?: number | null;
  countLabel?: string;
  onClick: () => void;
};

function MenuScreen({
  name,
  avatarUrl,
  items,
  onNavigate,
}: {
  name: string | null;
  avatarUrl: string | null;
  items: MenuItem[];
  onNavigate: (path: string) => void;
}) {
  return (
    <div className="p-4 flex flex-col gap-4">
      <div className="flex items-center gap-3 px-1">
        <span className="w-14 h-14 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center overflow-hidden shrink-0">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            <UserCircle size={32} aria-hidden="true" />
          )}
        </span>
        <p className="m-0 font-display text-xl truncate">{name ?? '\u00a0'}</p>
      </div>

      <nav aria-label="Profile menu" className="flex flex-col gap-2">
        {items.map((item) => (
          <button
            key={item.key}
            onClick={item.onClick}
            type="button"
            className="w-full flex items-center gap-4 px-4 py-3.5 min-h-[64px] rounded-card bg-surface border border-black/[0.08] hover:bg-sand-50 cursor-pointer text-left text-ink transition-colors"
          >
            <span className="w-11 h-11 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
              {item.icon}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-base font-semibold">{item.label}</span>
              {item.hint && <span className="block text-xs text-muted">{item.hint}</span>}
            </span>
            {!!item.count && (
              <span className="min-w-[24px] h-6 px-1.5 rounded-full bg-brand-700 text-white text-xs font-bold flex items-center justify-center">
                {item.count > 99 ? '99+' : item.count}
                <span className="sr-only"> {item.countLabel ?? ''}</span>
              </span>
            )}
            <CaretRight size={18} className="text-muted shrink-0" aria-hidden="true" />
          </button>
        ))}
      </nav>

      <div className="flex justify-center">
        <InstallHint />
      </div>

      <footer className="flex justify-center gap-5 text-xs">
        {[
          { label: 'Terms', path: '/terms' },
          { label: 'Guidelines', path: '/guidelines' },
          { label: 'Privacy', path: '/privacy' },
        ].map(({ label, path }) => (
          <a
            key={path}
            href={path}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(path);
            }}
            className="py-3"
          >
            {label}
          </a>
        ))}
      </footer>
    </div>
  );
}

function LoadingScreen({ isMobile }: { isMobile: boolean }) {
  // Shape matches ProfileInfoTab: avatar circle + upload button + 6 form fields.
  const fields = Array.from({ length: 6 });
  return (
    <div
      className={`flex-1 overflow-auto p-4 flex flex-col ${isMobile ? 'min-h-[300px]' : 'min-h-[400px]'}`}
    >
      <div className="grid justify-items-center gap-2.5 mb-4">
        <Skeleton
          className={`${isMobile ? 'w-[90px] h-[90px]' : 'w-[110px] h-[110px]'} rounded-full`}
        />
        <Skeleton className="h-10 w-28 rounded-lg" />
      </div>
      <div className="grid grid-cols-1 gap-3">
        {fields.map((_, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Skeleton className="h-3 w-20 rounded" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

function ErrorScreen({ message }: { message: string }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
      <WarningCircle size={40} className="text-peach-700" aria-hidden="true" />
      <div className="text-sm text-red-900 font-semibold">Couldn't load your profile</div>
      <div className="text-[13px] text-sand-500 max-w-[320px]">{message}</div>
    </div>
  );
}

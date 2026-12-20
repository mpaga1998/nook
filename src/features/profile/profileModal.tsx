import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, CaretRight, Path, Star, UserCircle, WarningCircle, X } from '@phosphor-icons/react';
import { useFocusTrap } from '../../components/ui/useFocusTrap';
import { supabase } from '../../lib/supabaseClient';
import { Skeleton } from '../../components/Skeleton';
import { getMyProfile, type Profile } from './profileApi';
import { ProfileInfoTab } from './tabs/ProfileInfoTab';
import { MyPlacesTab } from './tabs/MyPlacesTab';
import { SavedItinerariesTab } from './tabs/SavedItinerariesTab';
import { countSavedPlaces } from '../savedPlaces/savedPlacesApi';
import { errorMessage } from '../../lib/errors';

type Props = {
  open: boolean;
  onClose: () => void;
  onSignedOut: () => void;
  /** C4.2: forwarded from MyPlacesTab — parent should close this modal and open the itinerary planner. */
  onPlanTrip?: (titles: string[]) => void;
};

type Section = 'menu' | 'profile' | 'saved' | 'itineraries';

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
 * Profile modal shell.
 *
 * This component used to be ~1,400 lines. In Phase 2.4 it was split into three
 * tab subcomponents plus shared style helpers. This shell is now responsible
 * for:
 *   - Opening / closing the modal
 *   - Loading the user's base profile (name / email / country / dob) once
 *   - Routing between the three tabs (profile info, saved pins, itineraries)
 *
 * Each tab owns its own data-loading, error state, and detail-view state.
 */
export function ProfileModal({ open, onClose, onSignedOut, onPlanTrip }: Props) {
  const [loading, setLoading] = useState(true);
  const [selectedSection, setSelectedSection] = useState<Section>('menu');

  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState<string>('');
  const [err, setErr] = useState<string | null>(null);
  const [savedPlacesCount, setSavedPlacesCount] = useState<number | null>(null);

  useEffect(() => {
    if (!open) {
      // Reset all shell state on close so re-opening lands on the menu.
      setLoading(true);
      setSelectedSection('menu');
      setProfile(null);
      setEmail('');
      setErr(null);
      setSavedPlacesCount(null);
      return;
    }

    setLoading(true);
    setErr(null);

    // C4.2: badge count is best-effort and independent of the profile load —
    // a failure here shouldn't block the menu from opening.
    countSavedPlaces().then(setSavedPlacesCount).catch(() => setSavedPlacesCount(null));

    (async () => {
      try {
        const { data: userData } = await supabase.auth.getUser();
        setEmail(userData.user?.email ?? '');

        const p = await getMyProfile();
        setProfile(p);
      } catch (e) {
        setErr(errorMessage(e, 'Failed to load profile'));
      } finally {
        setLoading(false);
      }
    })();
  }, [open]);

  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, onClose, open);

  if (!open) return null;

  async function onSignOut() {
    onClose();
    onSignedOut();
  }

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 bg-black/35 flex justify-center z-50 ${isMobile ? 'items-end p-0' : 'items-center p-4'}`}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Your profile"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`bg-white p-0 shadow-[0_18px_48px_rgba(0,0,0,0.22)] text-sand-900 flex flex-col ${isMobile ? 'w-full rounded-t-2xl max-h-[90vh]' : 'w-[min(720px,100%)] rounded-2xl'}`}
      >
        <ModalHeader
          selectedSection={selectedSection}
          onBackToMenu={() => setSelectedSection('menu')}
          onClose={onClose}
        />

        {selectedSection === 'menu' ? (
          <MenuScreen onPick={(s) => setSelectedSection(s)} savedPlacesCount={savedPlacesCount} />
        ) : loading ? (
          <LoadingScreen isMobile={isMobile} />
        ) : err ? (
          <ErrorScreen message={err} />
        ) : selectedSection === 'profile' && profile ? (
          <ProfileInfoTab
            isMobile={isMobile}
            profile={profile}
            email={email}
            initialFirstName={profile.first_name ?? ''}
            initialLastName={profile.last_name ?? ''}
            initialUsername={profile.username ?? ''}
            initialCountryCode={profile.country_code ?? ''}
            initialDob={normalizeDobForDateInput(profile.dob)}
            onAvatarChange={(url) =>
              setProfile((p) => (p ? { ...p, avatar_url: url } : p))
            }
            onSignOut={onSignOut}
          />
        ) : selectedSection === 'saved' ? (
          <MyPlacesTab isMobile={isMobile} onPlanTrip={onPlanTrip} />
        ) : selectedSection === 'itineraries' ? (
          <SavedItinerariesTab />
        ) : null}
      </div>
    </div>
  );
}

function ModalHeader({
  selectedSection,
  onBackToMenu,
  onClose,
}: {
  selectedSection: Section;
  onBackToMenu: () => void;
  onClose: () => void;
}) {
  return (
    <div className="p-4 border-b border-black/[0.08] flex justify-between items-center gap-3 flex-shrink-0">
      {selectedSection === 'menu' ? (
        <div className="font-display text-xl">Your profile</div>
      ) : (
        <button
          onClick={onBackToMenu}
          className="border-none bg-transparent cursor-pointer text-base font-semibold text-brand-700 px-2 py-1 flex items-center gap-1"
        >
          <ArrowLeft size={18} weight="bold" aria-hidden="true" /> Back
        </button>
      )}
      <button
        onClick={onClose}
        className="border-none bg-transparent cursor-pointer w-11 h-11 !p-0 rounded-full flex items-center justify-center text-ink hover:bg-dusk/[0.08]"
        aria-label="Close"
      >
        <X size={22} aria-hidden="true" />
      </button>
    </div>
  );
}

function MenuScreen({
  onPick,
  savedPlacesCount,
}: {
  onPick: (s: Section) => void;
  savedPlacesCount: number | null;
}) {
  const items: Array<{
    section: Exclude<Section, 'menu'>;
    icon: ReactNode;
    label: string;
    hint: string;
  }> = [
    { section: 'profile', icon: <UserCircle size={26} aria-hidden="true" />, label: 'Profile Info', hint: 'Name, photo, account' },
    { section: 'saved', icon: <Star size={26} aria-hidden="true" />, label: 'My Places', hint: 'Places you saved' },
    { section: 'itineraries', icon: <Path size={26} aria-hidden="true" />, label: 'Itineraries', hint: 'Trips you planned' },
  ];

  return (
    <nav aria-label="Profile menu" className="flex-1 overflow-auto p-4 flex flex-col gap-2">
      {items.map((item) => (
        <button
          key={item.section}
          onClick={() => onPick(item.section)}
          onTouchStart={(e) => e.preventDefault()}
          type="button"
          className="w-full flex items-center gap-4 px-4 py-3.5 min-h-[64px] rounded-card bg-surface border border-black/[0.08] hover:bg-sand-50 cursor-pointer text-left text-ink transition-colors"
        >
          <span className="w-11 h-11 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
            {item.icon}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-base font-semibold">{item.label}</span>
            <span className="block text-xs text-muted">{item.hint}</span>
          </span>
          {item.section === 'saved' && !!savedPlacesCount && (
            <span
              className="min-w-[24px] h-6 px-1.5 rounded-full bg-brand-700 text-white text-xs font-bold flex items-center justify-center"
              aria-label={`${savedPlacesCount} places saved`}
            >
              {savedPlacesCount > 99 ? '99+' : savedPlacesCount}
            </span>
          )}
          <CaretRight size={18} className="text-muted shrink-0" aria-hidden="true" />
        </button>
      ))}
    </nav>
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

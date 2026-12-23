import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, BookOpen, CalendarBlank, Copy, Lightning, MapPin, Path, Trash, Wallet, WifiSlash } from "@phosphor-icons/react";
import { toast } from 'sonner';
import { deleteItinerary, getMyItineraries, type SavedItinerary } from '../profileApi';
import { setItineraryPublic } from '../publicProfileApi';
import { useConfirm } from '../../../components/dialogContext';
import { Skeleton } from '../../../components/Skeleton';
import { errorMessage } from '../../../lib/errors';
import { useNavigate } from 'react-router';
import { tripPath } from '../../../lib/navigation';
import { dropOffline, keepOffline, listOfflineTrips } from '../../itinerary/offlineTrips';
import { supabase } from '../../../lib/supabaseClient';
import { readPlan } from '../../../../api/lib/tripPlan';
import { TripPlanView } from '../../itinerary/TripPlanView';
import { RouteBrowser } from '../../itinerary/RouteView';

/** start_date/end_date are nullable in the schema. */
function formatDay(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString() : '?';
}

// No props — the modal shell's header owns "back to menu" navigation. We used
// to take an `onBackToMenu` prop and render our own back button above the list,
// which stacked two "<ArrowLeft size={18} weight="bold" aria-hidden="true" /> Back" controls on screen.

// Phase 7: trip-type label map. Mirrors the values from the
// itinerary form's TRIP_TYPE_OPTIONS — kept local rather than imported
// so SavedItinerariesTab doesn't pull in the form's dependencies. Keep
// in sync with TRIP_TYPE_OPTIONS in src/features/itinerary/ItineraryForm.tsx.
const TRIP_TYPE_LABELS: Record<string, string> = {
  solo_wanderer: 'Solo wanderer',
  hostel_hop: 'Hostel-hop',
  friends_budget: 'Friends on a budget',
  slow_travel: 'Slow-travel',
  first_abroad: 'First time abroad',
  work_exchange: 'Work-exchange',
};

// Shared action-button classes. Copy = neutral, Delete = destructive red.
const copyBtnClass =
  'flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full border border-black/[0.18] bg-white hover:bg-sand-100 cursor-pointer text-[13px] font-semibold text-ink transition-colors';
const deleteBtnClass =
  'flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full border border-black/[0.18] bg-white hover:bg-red-50 cursor-pointer text-[13px] font-semibold text-red-600 transition-colors';

/**
 * Itineraries tab. Loads the user's saved itineraries on mount, renders the
 * list, and drills into a detail view with the formatted markdown on click.
 */
export function SavedItinerariesTab() {
  const [savedItineraries, setSavedItineraries] = useState<SavedItinerary[]>([]);
  const [loadingItineraries, setLoadingItineraries] = useState(true);
  const [selectedItinerary, setSelectedItinerary] = useState<SavedItinerary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // True when the list below is the copy saved on this device.
  const [offlineList, setOfflineList] = useState(false);

  useEffect(() => {
    setLoadingItineraries(true);
    (async () => {
      try {
        console.log('Fetching saved itineraries...');
        const itineraries = await getMyItineraries();
        console.log('Saved itineraries fetched:', itineraries);
        setSavedItineraries(itineraries);
        // Keep every trip readable offline.
        keepOffline(itineraries);
      } catch (e) {
        console.error('Failed to load itineraries:', e);
        // No network: show the copies saved on this device.
        const { data } = await supabase.auth.getSession();
        const copies = listOfflineTrips(data.session?.user.id);
        setOfflineList(copies.length > 0);
        setSavedItineraries(
          copies.map((t) => ({
            ...t,
            user_id: t.user_id ?? '',
            created_at: null,
            updated_at: null,
            travel_pace: null,
            budget: null,
            interests: null,
            trip_type: null,
          })) as SavedItinerary[],
        );
      } finally {
        setLoadingItineraries(false);
      }
    })();
  }, []);

  const confirm = useConfirm();
  const navigate = useNavigate();
  const mapBtnClass =
    'flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full border-none bg-brand-700 hover:bg-brand-800 cursor-pointer text-[13px] font-semibold text-white transition-colors';

  /**
   * 5.1: flip an itinerary's is_public flag. Optimistic — we update the
   * local state first so the UI feels snappy, then revert if the DB call
   * fails. The toggle is a quick action so we don't gate it behind a
   * confirm dialog; the user can always toggle it back.
   */
  async function onTogglePublic(itineraryId: string, nextPublic: boolean) {
    // Optimistic update.
    setSavedItineraries((prev) =>
      prev.map((it) => (it.id === itineraryId ? { ...it, is_public: nextPublic } : it))
    );
    if (selectedItinerary?.id === itineraryId) {
      setSelectedItinerary({ ...selectedItinerary, is_public: nextPublic });
    }

    try {
      await setItineraryPublic(itineraryId, nextPublic);
      toast.success(nextPublic ? 'Itinerary is now public' : 'Itinerary is now private');
    } catch (e) {
      // Revert on failure.
      setSavedItineraries((prev) =>
        prev.map((it) => (it.id === itineraryId ? { ...it, is_public: !nextPublic } : it))
      );
      if (selectedItinerary?.id === itineraryId) {
        setSelectedItinerary({ ...selectedItinerary, is_public: !nextPublic });
      }
      const message = errorMessage(e, 'Failed to update visibility');
      toast.error(message);
    }
  }

  async function onDeleteItinerary(itineraryId: string) {
    const ok = await confirm({
      title: 'Delete this itinerary?',
      message: "You can't undo this — the saved itinerary will be gone for good.",
      confirmLabel: 'Delete',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (!ok) return;

    try {
      await deleteItinerary(itineraryId);
      dropOffline(itineraryId);
      setSavedItineraries(savedItineraries.filter((it) => it.id !== itineraryId));
      toast.success('Itinerary deleted');
      setMsg('Itinerary deleted.');
    } catch (e) {
      const message = errorMessage(e, 'Failed to delete itinerary');
      toast.error(message);
      setErr(message);
    }
  }

  if (selectedItinerary) {
    const selectedPlan = readPlan(selectedItinerary.trip_plan);
    return (
      <div className="flex-1 overflow-auto p-4 flex flex-col">
        <button
          onClick={() => setSelectedItinerary(null)}
          className="bg-none border-none cursor-pointer text-lg text-brand-700 font-semibold mb-3 p-0 text-left inline-flex items-center gap-1.5 self-start min-h-[44px]"
        >
          <ArrowLeft size={18} weight="bold" aria-hidden="true" /> All trips
        </button>

        <div className="mb-4">
          <h2 className="text-xl font-bold text-ink mb-2">
            {selectedItinerary.title}
          </h2>
          <div className="text-[13px] text-muted flex flex-col gap-1">
            <div className="flex items-center gap-1.5">
              <MapPin size={14} className="shrink-0" aria-hidden="true" />{selectedItinerary.arrival_location} → {selectedItinerary.departure_location}
            </div>
            <div className="flex items-center gap-1.5">
              <CalendarBlank size={14} className="shrink-0" aria-hidden="true" />{formatDay(selectedItinerary.start_date)} to{' '}
              {formatDay(selectedItinerary.end_date)}
            </div>
            {selectedItinerary.travel_pace && (
              <div className="flex items-center gap-1.5">
                <Lightning size={14} className="shrink-0" aria-hidden="true" />
                {selectedItinerary.travel_pace.charAt(0).toUpperCase() +
                  selectedItinerary.travel_pace.slice(1)}{' '}
                pace
              </div>
            )}
            {selectedItinerary.budget && (
              <div className="flex items-center gap-1.5"><Wallet size={14} className="shrink-0" aria-hidden="true" />{selectedItinerary.budget.replace(/-/g, ' ').toUpperCase()}</div>
            )}
          </div>
        </div>

        <div className="text-sm leading-relaxed text-ink font-['Segoe_UI',system-ui,sans-serif] pb-5 flex-1">
          {selectedPlan?.route ? <RouteBrowser plan={selectedPlan} hint="Open your trip to plan this stop day by day." /> : selectedPlan ? <TripPlanView plan={selectedPlan} /> : renderSavedItineraryMarkdown(selectedItinerary.markdown_content)}
        </div>

        {err && <div className="mt-2 text-[crimson] text-[13px]">{err}</div>}
        {msg && <div className="mt-2 text-green-600 text-[13px]">{msg}</div>}

        <div className="flex flex-col gap-3 mt-4 border-t border-black/[0.08] pt-4">
          {/* Public/private toggle — owner-only since this whole tab is owner-scoped. */}
          <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg bg-sand-50 border border-black/[0.06] cursor-pointer">
            <input
              type="checkbox"
              checked={selectedItinerary.is_public}
              onChange={(e) => onTogglePublic(selectedItinerary.id, e.target.checked)}
              className="mt-0.5 w-4 h-4 cursor-pointer"
            />
            <span className="flex-1 text-[13px] text-ink">
              <span className="font-semibold block">
                {selectedItinerary.is_public ? 'Public on your profile' : 'Private'}
              </span>
              <span className="text-xs text-sand-600 block mt-0.5">
                {selectedItinerary.is_public
                  ? 'Anyone visiting your profile can see this itinerary.'
                  : 'Only you can see this itinerary.'}
              </span>
            </span>
          </label>

          <div className="flex gap-2">
            <button onClick={() => navigate(tripPath(selectedItinerary.id))} className={mapBtnClass}>
              <BookOpen size={16} aria-hidden="true" /> Open
            </button>
            <button
              onClick={() => {
                navigator.clipboard.writeText(selectedItinerary.markdown_content);
                toast.success('Copied to clipboard');
              }}
              className={copyBtnClass}
            >
              <Copy size={16} aria-hidden="true" /> Copy
            </button>
            <button
              onClick={() => {
                onDeleteItinerary(selectedItinerary.id);
                setSelectedItinerary(null);
              }}
              className={deleteBtnClass}
            >
              <Trash size={16} aria-hidden="true" /> Delete
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto p-4 flex flex-col">
      <h2 className="font-display text-2xl text-ink mb-4">
        My saved trips
      </h2>

      {err && <div className="mb-3 text-[crimson] text-[13px]">{err}</div>}
      {msg && <div className="mb-3 text-green-600 text-[13px]">{msg}</div>}
      {offlineList && (
        <p role="status" className="m-0 mb-3 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[13px] text-amber-900">
          <WifiSlash size={14} className="inline align-[-2px] mr-1" aria-hidden="true" />You're offline. These are the trips saved on this device.
        </p>
      )}

      {loadingItineraries ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="bg-white border border-black/[0.08] rounded-xl p-4 flex flex-col gap-2"
            >
              <Skeleton className="h-5 w-2/3 rounded" />
              <div className="flex flex-col gap-1.5 mt-1">
                <Skeleton className="h-3 w-4/5 rounded" />
                <Skeleton className="h-3 w-3/5 rounded" />
                <Skeleton className="h-3 w-2/5 rounded" />
              </div>
              <div className="flex gap-2 mt-2">
                <Skeleton className="h-9 flex-1 rounded-lg" />
                <Skeleton className="h-9 flex-1 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      ) : savedItineraries.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-center">
          <div className="text-muted">
            <div className="mb-2 flex justify-center text-brand-700"><Path size={36} aria-hidden="true" /></div>
            <div className="text-sm">No saved itineraries yet</div>
            <div className="text-xs text-sand-600 mt-1 max-w-[260px]">
              Plan a trip and it is saved here by itself. You can delete it whenever you like.
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {savedItineraries.map((itinerary) => (
            <div
              key={itinerary.id}
              className="bg-white border border-black/[0.08] hover:border-brand-700 hover:bg-brand-50 rounded-xl p-4 flex flex-col gap-2 cursor-pointer transition-colors"
              onClick={() => setSelectedItinerary(itinerary)}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <div className="text-base font-bold text-ink">{itinerary.title}</div>
                {itinerary.trip_type && TRIP_TYPE_LABELS[itinerary.trip_type] && (
                  <span className="text-[11px] font-semibold text-brand-800 bg-brand-50 border border-brand-100 px-1.5 py-0.5 rounded">
                    {TRIP_TYPE_LABELS[itinerary.trip_type]}
                  </span>
                )}
                {itinerary.is_public && (
                  <span className="text-[10px] font-bold uppercase tracking-wide text-green-700 bg-green-100 px-1.5 py-0.5 rounded">
                    Public
                  </span>
                )}
              </div>

              <div className="text-[13px] text-muted flex flex-col gap-1">
                <div className="flex items-center gap-1.5">
                  <MapPin size={14} className="shrink-0" aria-hidden="true" />{itinerary.arrival_location} → {itinerary.departure_location}
                </div>
                <div className="flex items-center gap-1.5">
                  <CalendarBlank size={14} className="shrink-0" aria-hidden="true" />{formatDay(itinerary.start_date)} to{' '}
                  {formatDay(itinerary.end_date)}
                </div>
                {itinerary.travel_pace && (
                  <div className="flex items-center gap-1.5">
                    <Lightning size={14} className="shrink-0" aria-hidden="true" />
                    {itinerary.travel_pace.charAt(0).toUpperCase() +
                      itinerary.travel_pace.slice(1)}{' '}
                    pace
                  </div>
                )}
                {itinerary.budget && (
                  <div className="flex items-center gap-1.5"><Wallet size={14} className="shrink-0" aria-hidden="true" />{itinerary.budget.replace(/-/g, ' ').toUpperCase()}</div>
                )}
              </div>

              <div
                className="flex gap-2 mt-2"
                onClick={(e) => e.stopPropagation()}
              >
                <button onClick={() => navigate(tripPath(itinerary.id))} className={mapBtnClass}>
                  <BookOpen size={16} aria-hidden="true" /> Open
                </button>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(itinerary.markdown_content);
                    toast.success('Copied to clipboard');
                  }}
                  className={copyBtnClass}
                >
                  <Copy size={16} aria-hidden="true" /> Copy
                </button>
                <button
                  onClick={() => onDeleteItinerary(itinerary.id)}
                  className={deleteBtnClass}
                >
                  <Trash size={16} aria-hidden="true" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Hand-rolled markdown renderer for saved itineraries. Supports headers,
 * bullets, numbered lists, bold/italic, and the custom `mapbox:` link scheme
 * that opens venues in the native maps app.
 *
 * Kept separate from ItineraryPreview (which uses react-markdown) because this
 * code path is read-only and doesn't stream — it was preserved from the
 * original profileModal for a pixel-identical look.
 */
function renderSavedItineraryMarkdown(content: string): ReactNode[] {
  return content.split('\n').map((line, idx) => {
    if (line.startsWith('###')) {
      return (
        <h3 key={idx} className="mt-5 mb-2.5 text-base font-bold">
          {line.replace(/^#+\s/, '')}
        </h3>
      );
    }
    if (line.startsWith('##')) {
      return (
        <h2 key={idx} className="mt-6 mb-3 text-lg font-bold">
          {line.replace(/^#+\s/, '')}
        </h2>
      );
    }
    if (line.startsWith('#')) {
      return (
        <h1 key={idx} className="mt-7 mb-3.5 text-xl font-bold">
          {line.replace(/^#+\s/, '')}
        </h1>
      );
    }

    const content = line;
    if (content.trim() === '') {
      return <div key={idx} className="h-2" />;
    }

    if (/^[-]\s/.test(line)) {
      const bulletContent = line.replace(/^-\s/, '');
      return (
        <div key={idx} className="ml-5 mb-1 flex gap-2">
          <span>•</span>
          <span>{renderInlineMarkdown(bulletContent)}</span>
        </div>
      );
    }

    const numberMatch = line.match(/^\d+\.\s/);
    if (numberMatch) {
      const listContent = line.replace(/^\d+\.\s/, '');
      const numberPart = line.match(/^\d+\./)?.[0];
      return (
        <div key={idx} className="ml-5 mb-1">
          <span className="font-semibold">{numberPart}</span>{' '}
          {renderInlineMarkdown(listContent)}
        </div>
      );
    }

    return (
      <div key={idx} className="mb-2">
        {renderInlineMarkdown(content)}
      </div>
    );
  });
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const linkParts = text.split(/(\[[^\]]+\]\([^)]+\))/);

  return linkParts.flatMap((part, i) => {
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const [, linkText, url] = linkMatch;

      if (url.startsWith('mapbox:')) {
        const [, venueName, city] = url.match(/^mapbox:(.+)\|(.+)$/) || [];
        const decodedVenue = decodeURIComponent(venueName || '');

        return (
          <a
            key={i}
            href="#"
            onClick={async (e) => {
              e.preventDefault();
              const { openVenueInMaps } = await import('../../../lib/venueGeocoding');
              await openVenueInMaps(decodedVenue, city || '');
            }}
            className="text-brand-700 underline decoration-dotted underline-offset-2 cursor-pointer hover:decoration-solid"
          >
            <MapPin size={14} className="inline align-[-2px] mr-0.5" aria-hidden="true" />{linkText}
          </a>
        );
      }

      return (
        <a
          key={i}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-brand-700 no-underline hover:underline cursor-pointer"
        >
          {linkText}
        </a>
      );
    }

    const boldParts = part.split(/(\*\*[^*]+\*\*)/);

    return boldParts.map((boldPart, j): ReactNode => {
      if (boldPart.startsWith('**') && boldPart.endsWith('**')) {
        const boldContent = boldPart.slice(2, -2);
        const italicParts = boldContent.split(/(\*[^*]+\*)/);
        return (
          <strong key={`${i}-${j}`}>
            {italicParts.map((segment, k) => {
              if (segment.startsWith('*') && segment.endsWith('*') && segment.length > 2) {
                return <em key={k}>{segment.slice(1, -1)}</em>;
              }
              return segment;
            })}
          </strong>
        );
      }
      const italicParts = boldPart.split(/(\*[^*]+\*)/);
      return (
        <span key={`${i}-${j}`}>
          {italicParts.map((segment, k) => {
            if (segment.startsWith('*') && segment.endsWith('*') && segment.length > 2) {
              return <em key={k}>{segment.slice(1, -1)}</em>;
            }
            return segment;
          })}
        </span>
      );
    });
  });
}

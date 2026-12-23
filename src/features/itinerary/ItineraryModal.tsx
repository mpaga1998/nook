import { useState, useEffect, useRef } from 'react';
import { CheckCircle, WifiSlash, X } from "@phosphor-icons/react";
import { toast } from 'sonner';
import { saveItineraryToProfile } from './itineraryApi';
import { track } from '../../lib/analytics';
import { supabase, getAuthUser } from '../../lib/supabaseClient';
import { useItineraryDraft } from './hooks/useItineraryDraft';
import { ItineraryForm } from './ItineraryForm';
import { useFocusTrap } from '../../components/ui/useFocusTrap';
import { PlannerBadge, PlannerStatus } from './PlannerStatus';
import { useAllowance } from './useAllowance';
import { TripPlanView } from './TripPlanView';
import { RouteBrowser } from './RouteView';
import { TripEditSheet } from './TripEditSheet';
import { useTripEditor } from './useTripEditor';
import { dropOffline, keepOffline } from './offlineTrips';
import { renameTrip } from './tripApi';
import { deleteItinerary } from '../profile/profileApi';
import { useNavigate } from 'react-router';
import { tripPath } from '../../lib/navigation';
import { errorMessage } from '../../lib/errors';
import { useConfirm, usePrompt } from '../../components/dialogContext';
import type { ItineraryInput } from './types';

const tripDayCount = (input: ItineraryInput) =>
  Math.round((Date.parse(input.departure.date) - Date.parse(input.arrival.date)) / 86_400_000) + 1;

interface ItineraryModalProps {
  open: boolean;
  onClose: () => void;
  /** C4.2: pre-fills the "places to visit" field, e.g. from My Map saved places. */
  initialAttractions?: string[];
  /** Batch 10: pre-fills the destination, e.g. a trip list's main city. */
  initialDestination?: string;
}

export function ItineraryModal({ open, onClose, initialAttractions, initialDestination }: ItineraryModalProps) {
  const draft = useItineraryDraft();
  const prompt = usePrompt();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  // 7.1: track the role so we can conditionally hide the trip-type picker
  // for hostel accounts — the backpacker-coded vibes (Solo wanderer, etc.)
  // don't apply when a hostel uses the planner. Role is fetched lazily;
  // until it resolves, we err on the side of "traveler" so travelers
  // never wait an extra round-trip to see the field.
  const [userRole, setUserRole] = useState<'traveler' | 'hostel' | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const allowance = useAllowance(open, formKey);
  const editor = useTripEditor(draft.plan, draft.lastInput, draft.changePlan, formKey, draft.saved?.id ?? null);

  // Move focus to close button when modal opens (keyboard accessibility).
  useEffect(() => {
    if (open) closeBtnRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const { data: { user } } = await getAuthUser();
      if (user) {
        setCurrentUserId(user.id);
        // Fetch the role separately — supabase.auth doesn't expose it.
        // Best-effort; on failure we leave it null which the form treats
        // as "traveler" via its fallback default.
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .maybeSingle();
        if (profile?.role === 'traveler' || profile?.role === 'hostel') {
          setUserRole(profile.role);
        }
      }
    })();
  }, [open]);

  // F21: keep Tab inside the dialog (Escape is handled on the overlay).
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, undefined, open);

  if (!open) return null;

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

  const handleGenerate = (input: ItineraryInput) => {
    draft.generate(input);
  };

  const handleReset = () => {
    draft.reset();
    setFormKey((k) => k + 1);
  };

  const handleClose = () => {
    if (draft.step === 'loading' || draft.step === 'streaming') toast('nook is still writing your trip. It will be in your trips in a minute or two.');
    handleReset();
    onClose();
  };

  const handleRename = async () => {
    if (!draft.saved) return;
    const { id, title } = draft.saved;
    const next = await prompt({ title: 'Name your trip', defaultValue: title, confirmLabel: 'Save', maxLength: 80 });
    if (!next || next === title) return;
    try {
      await renameTrip(id, next);
      draft.renamed(next);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not rename this trip'));
    }
  };

  const handleDelete = async () => {
    if (!draft.saved) return;
    const { id } = draft.saved;
    const ok = await confirm({
      title: 'Delete this trip?', message: "You can't undo this.", confirmLabel: 'Delete', cancelLabel: 'Keep it', destructive: true,
    });
    if (!ok) return;
    try {
      await deleteItinerary(id);
      dropOffline(id);
      toast.success('Trip deleted');
      handleClose();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not delete this trip'));
    }
  };

  const handleOpenTrip = () => {
    if (!draft.saved) return;
    const path = tripPath(draft.saved.id);
    handleClose();
    navigate(path);
  };

  /** Only when the trip couldn't be saved by itself. */
  const handleSaveItinerary = async () => {
    if (!currentUserId) {
      toast.error('You need to sign in first to save itineraries.');
      return;
    }
    if (!draft.lastInput || !draft.plan) return;

    const { lastInput } = draft;
    const title = await prompt({
      title: 'Name your trip',
      message: 'Give it a memorable title so you can find it again later.',
      defaultValue: `${lastInput.arrival.location} Adventure`,
      placeholder: 'e.g. Lisbon long weekend',
      confirmLabel: 'Save',
      maxLength: 80,
    });
    if (!title) return;

    setIsSaving(true);
    try {
      const saved = await saveItineraryToProfile(
        currentUserId,
        title,
        draft.plan,
        {
          arrivalLocation: lastInput.arrival.location,
          departureLocation: lastInput.departure.location,
          startDate: lastInput.arrival.date,
          endDate: lastInput.departure.date,
          travelPace: lastInput.travelPace,
          budget: lastInput.budget,
          interests: lastInput.interests,
          tripType: lastInput.tripType,
        }
      );
      // Readable offline from now on.
      keepOffline([{
        id: saved.itineraryId,
        user_id: currentUserId,
        title,
        markdown_content: draft.markdown,
        trip_plan: draft.plan,
        arrival_location: lastInput.arrival.location,
        departure_location: lastInput.departure.location,
        start_date: lastInput.arrival.date,
        end_date: lastInput.departure.date,
      }]);
      track('itinerary_saved');
      toast.success('Itinerary saved to your profile');
      handleReset();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save itinerary';
      console.error('Save error:', err);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRegenerateDay = async (day: number) => {
    const wish = await prompt({
      title: `New plan for day ${day}`,
      message: 'Want anything different? Leave it empty for a fresh mix of places.',
      placeholder: 'e.g. more street food, a rainy-day plan',
      confirmLabel: 'Rewrite day',
      maxLength: 200,
      allowEmpty: true,
    });
    if (wish === null) return;
    const ok = await draft.regenerateDay(day, wish || undefined);
    if (!ok) return;
    editor.forget(day);
    toast.success(`Day ${day} rewritten`);
  };

  const { step, plan, lastInput, error } = draft;
  const busy = draft.regeneratingDay !== null || editor.busy;

  return (
    <>
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="itinerary-modal-title"
      onClick={handleClose}
      onKeyDown={(e) => { if (e.key === "Escape") handleClose(); }}
      tabIndex={-1}
      className={`fixed inset-0 bg-black/40 flex justify-center z-[1001] ${isMobile ? 'items-end p-0' : 'items-center p-4'}`}
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className={`bg-lace shadow-[0_18px_48px_rgba(0,0,0,0.22)] flex flex-col ${isMobile ? 'w-full rounded-t-2xl max-h-[90vh] overflow-auto' : 'w-[min(600px,100%)] max-h-full rounded-2xl overflow-hidden'}`}
      >
        {/* Header */}
        <div
          className={`flex justify-between items-center border-b border-sand-200 flex-shrink-0 gap-3 ${isMobile ? 'px-4 py-3' : 'px-5 py-4'}`}
        >
          <div className="flex-1 min-w-0">
            <p className="m-0 text-xs font-semibold uppercase tracking-wide text-brand-700">
              {step === 'form' ? 'Trip details' : step === 'result' ? 'Your plan' : 'Writing your plan'}
            </p>
            <h2 id="itinerary-modal-title" className={`m-0 font-display text-ink ${isMobile ? 'text-xl' : 'text-2xl'}`}>
              Plan your trip
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleClose}
            aria-label="Close itinerary planner"
            title="Close"
            className="w-11 h-11 !p-0 shrink-0 rounded-full inline-flex items-center justify-center cursor-pointer bg-transparent hover:bg-dusk/[0.08] text-ink border-none"
          >
            <X size={20} weight="bold" aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className={`flex-1 overflow-auto ${isMobile ? 'p-4' : 'p-5'}`}>
          {step === 'form' && (
            <>
            {allowance && <PlannerStatus allowance={allowance} className="mb-4" />}
            <ItineraryForm
              key={formKey}
              blocked={allowance?.next === null}
              onSubmit={handleGenerate}
              error={error}
              isMobile={isMobile}
              userRole={userRole}
              initialAttractions={initialAttractions?.join(', ')}
              initialDestination={initialDestination}
            />
            </>
          )}

          {step === 'loading' && (
            <div className="flex flex-col items-center gap-4 py-10">
              {allowance?.next && <PlannerBadge planner={allowance.next} />}
              <div className="text-base font-semibold text-center text-ink">
                Picking corners other travelers loved…
              </div>
              <p className="m-0 text-sm text-center text-muted">Your trip is saved when it's done, even if you close this.</p>
              <div className="w-10 h-10 border-4 border-sand-200 border-t-brand rounded-full animate-spin" />
            </div>
          )}

          {draft.waiting && (
            <p role="status" className="m-0 mb-4 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[13px] text-amber-900">
              <WifiSlash size={14} className="inline align-[-2px] mr-1" aria-hidden="true" />The connection dropped, but nook is still writing your trip. It will show up here when it's done.
            </p>
          )}

          {(step === 'streaming' || step === 'result') && plan?.route && (
            <RouteBrowser
              plan={plan}
              withTitle
              writing={step === 'streaming'}
              stopCount={draft.stopCount}
              hint={draft.saved ? 'Open your trip to plan this stop day by day.' : undefined}
            />
          )}

          {(step === 'streaming' || step === 'result') && plan && !plan.route && (
            <TripPlanView
              plan={plan}
              totalDays={lastInput ? tripDayCount(lastInput) : undefined}
              isStreaming={step === 'streaming'}
              onRegenerateDay={step === 'result' ? handleRegenerateDay : undefined}
              regeneratingDay={draft.regeneratingDay}
              dayError={draft.dayError}
              editor={step === 'result' ? editor : undefined}
            />
          )}
        </div>

        {/* Footer: only once there is a plan (the form has its own submit). */}
        {step === 'result' && draft.saved && (
          <div className={`flex flex-col gap-3 border-t border-sand-200 flex-shrink-0 ${isMobile ? 'p-4' : 'px-5 py-4'}`}>
            <div className="flex items-center gap-2 text-sm text-ink">
              <CheckCircle size={18} weight="fill" className="shrink-0 text-brand-700" aria-hidden="true" />
              <span role="status" className="flex-1 min-w-0 truncate">Saved to your trips as <strong>{draft.saved.title}</strong></span>
              <button
                type="button"
                onClick={handleRename}
                className="shrink-0 !p-0 px-2 min-h-[44px] bg-transparent border-none text-brand-700 font-semibold text-sm cursor-pointer"
              >
                Rename
              </button>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleDelete}
                disabled={busy}
                className="flex-1 px-4 rounded-full border border-sand-300 bg-white hover:bg-red-50 text-red-600 cursor-pointer font-semibold text-[15px] min-h-[48px]"
              >
                Delete trip
              </button>
              <button
                type="button"
                onClick={handleOpenTrip}
                disabled={busy}
                className={`flex-1 px-4 rounded-full border-none text-white font-semibold text-[15px] min-h-[48px] ${busy ? 'bg-black/25 cursor-not-allowed' : 'bg-brand-700 hover:bg-brand-800 cursor-pointer'}`}
              >
                Open trip
              </button>
            </div>
          </div>
        )}
        {step === 'result' && !draft.saved && (
          <div className={`flex gap-3 border-t border-sand-200 flex-shrink-0 ${isMobile ? 'p-4' : 'px-5 py-4'}`}>
            <button
              onClick={handleReset}
              className="flex-1 px-4 rounded-full border border-sand-300 bg-white text-ink cursor-pointer font-semibold text-[15px] min-h-[48px]"
            >
              Start over
            </button>
            <button
              onClick={handleSaveItinerary}
              disabled={isSaving || busy}
              className={`flex-1 px-4 rounded-full border-none text-white font-semibold text-[15px] min-h-[48px] ${isSaving || busy ? 'bg-black/25 cursor-not-allowed' : 'bg-brand-700 hover:bg-brand-800 cursor-pointer'}`}
            >
              {isSaving ? 'Saving…' : 'Save to my trips'}
            </button>
          </div>
        )}
      </div>
    </div>
    {/* Beside the planner, so that closing the sheet doesn't close the planner too. */}
    {plan && lastInput && <TripEditSheet editor={editor} plan={plan} trip={lastInput} />}
    </>
  );
}

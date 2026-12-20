import { useState, useEffect, useRef } from 'react';
import { X } from "@phosphor-icons/react";
import { toast } from 'sonner';
import { saveItineraryToProfile } from './itineraryApi';
import { track } from '../../lib/analytics';
import { supabase } from '../../lib/supabaseClient';
import { useItineraryDraft } from './hooks/useItineraryDraft';
import { ItineraryForm } from './ItineraryForm';
import { useFocusTrap } from '../../components/ui/useFocusTrap';
import { ItineraryPreview } from './ItineraryPreview';
import { keepOffline } from './offlineTrips';
import { usePrompt } from '../../components/dialogContext';
import type { ItineraryInput } from './types';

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

  // Move focus to close button when modal opens (keyboard accessibility).
  useEffect(() => {
    if (open) closeBtnRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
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
    handleReset();
    onClose();
  };

  const handleSaveItinerary = async () => {
    if (!currentUserId) {
      toast.error('You need to sign in first to save itineraries.');
      return;
    }
    if (!draft.lastInput) return;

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
        draft.markdown,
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
    if (ok) toast.success(`Day ${day} rewritten`);
  };

  const { step, markdown, error } = draft;

  return (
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
        className={`bg-white shadow-[0_18px_48px_rgba(0,0,0,0.22)] flex flex-col ${isMobile ? 'w-full rounded-t-2xl max-h-[90vh] overflow-auto' : 'w-[min(600px,100%)] rounded-2xl overflow-auto'}`}
      >
        {/* Header */}
        <div
          className={`flex justify-between items-start border-b border-black/[0.08] flex-shrink-0 gap-3 ${isMobile ? 'p-4' : 'p-5'}`}
        >
          <div className="flex-1">
            <h2 id="itinerary-modal-title" className={`m-0 font-display text-ink ${isMobile ? 'text-xl' : 'text-2xl'}`}>
              Plan your trip
            </h2>
            <p className={`mt-1.5 font-semibold text-sand-500 ${isMobile ? 'text-xs' : 'text-[13px]'}`}>
              Trip Details
            </p>
          </div>
          <button
            ref={closeBtnRef}
            onClick={handleClose}
            className="border-none bg-transparent text-2xl cursor-pointer px-2 py-1 text-sand-500 flex-shrink-0"
            aria-label="Close itinerary planner"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className={`flex-1 overflow-auto ${isMobile ? 'p-4' : 'p-5'}`}>
          {step === 'form' && (
            <ItineraryForm
              key={formKey}
              onSubmit={handleGenerate}
              error={error}
              isMobile={isMobile}
              userRole={userRole}
              initialAttractions={initialAttractions?.join(', ')}
              initialDestination={initialDestination}
            />
          )}

          {step === 'loading' && (
            <div className="flex flex-col items-center gap-4 py-10">
              <div className="text-base font-semibold text-center text-sand-900">
                Creating the best itinerary for you...
              </div>
              <div className="w-10 h-10 border-4 border-sand-200 border-t-brand rounded-full animate-spin" />
            </div>
          )}

          {(step === 'streaming' || step === 'result') && (
            <ItineraryPreview
              markdown={markdown}
              isStreaming={step === 'streaming'}
              onRegenerateDay={step === 'result' ? handleRegenerateDay : undefined}
              regeneratingDay={draft.regeneratingDay}
              dayError={draft.dayError}
            />
          )}
        </div>

        {/* Footer */}
        <div
          className={`flex gap-3 border-t border-black/[0.08] flex-shrink-0 ${isMobile ? 'p-4' : 'p-5'}`}
        >
          {step === 'result' && (
            <>
              <button
                onClick={handleSaveItinerary}
                disabled={isSaving || draft.regeneratingDay !== null}
                className={`flex-1 px-4 py-3 rounded-[10px] border border-black/[0.18] text-sand-900 font-semibold text-sm min-h-[44px] ${isSaving ? 'bg-sand-200 cursor-not-allowed opacity-60' : 'bg-white cursor-pointer'}`}
              >
                {isSaving ? 'Saving…' : 'Save to my trips'}
              </button>
              <button
                onClick={handleReset}
                className="flex-1 px-4 py-3 rounded-[10px] border-none bg-brand-700 hover:bg-brand-800 text-white cursor-pointer font-semibold text-sm min-h-[44px]"
              >
                Create Another
              </button>
            </>
          )}
          <button
            onClick={handleClose}
            className={`px-4 py-3 rounded-[10px] text-sand-900 cursor-pointer font-semibold text-sm min-h-[44px] ${step === 'form' ? 'flex-1 border-none bg-sand-100' : 'border border-black/[0.18] bg-white'}`}
          >
            {step === 'form' ? 'Cancel' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}

import { House, MapPin, Sparkle } from "@phosphor-icons/react";
/**
 * Phase 9.3 — soft empty state shown when no pins are visible in the
 * current viewport. Not full-screen: the map stays fully interactive
 * behind the card. Disappears automatically once pins[] becomes non-empty.
 */
export function MapEmptyState({
  onPlanTrip,
  onDropPin,
  hostels,
  onApplyHostel,
}: {
  onPlanTrip: () => void;
  onDropPin: () => void;
  /** The 🏫 Hostels filter is on: invite hostels instead. */
  hostels?: boolean;
  onApplyHostel?: () => void;
}) {
  if (hostels) {
    return (
      <div className="absolute inset-x-0 bottom-24 flex justify-center pl-4 pr-[4.5rem] sm:px-4 pointer-events-none z-10">
        <div className="pointer-events-auto w-full max-w-[340px] bg-white rounded-card shadow-card border border-black/[0.08] p-4 flex flex-col gap-3">
          <div>
            <p className="font-display text-base text-ink">No hostel pins here yet.</p>
            <p className="text-xs text-sand-600 mt-0.5">
              Hostels pin the spots they send their guests to. Run a hostel? Get a verified hostel account, free.
            </p>
          </div>
          <button
            type="button"
            onClick={onApplyHostel}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] rounded-full bg-brand-700 text-white text-sm font-medium hover:bg-brand-800 active:scale-[0.98] transition-transform"
          >
            <House size={18} aria-hidden="true" /> Apply as a hostel
          </button>
        </div>
      </div>
    );
  }
  return (
    // Outer wrapper: pointer-events-none so the transparent gutter around
    // the card never swallows map touches. The card itself re-enables them.
    <div className="absolute inset-x-0 bottom-24 flex justify-center pl-4 pr-[4.5rem] sm:px-4 pointer-events-none z-10">
      <div className="pointer-events-auto w-full max-w-[340px] bg-white rounded-card shadow-card border border-black/[0.08] p-4 flex flex-col gap-3">
        <div>
          <p className="font-display text-base text-ink">It&apos;s quiet here.</p>
          <p className="text-xs text-sand-600 mt-0.5">
            Tap anywhere on the map to pin a corner you loved, or let nook plan a trip for you.
          </p>
        </div>

        {/* Two CTAs — stack on narrow, side-by-side on ≥480px */}
        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onDropPin}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] rounded-full border border-black/[0.18] bg-white text-sm font-medium text-ink hover:bg-sand-50 active:scale-[0.98] transition-transform"
          >
            <MapPin size={18} aria-hidden="true" /> Drop the first pin
          </button>
          <button
            type="button"
            onClick={onPlanTrip}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] rounded-full bg-brand-700 text-white text-sm font-medium hover:bg-brand-800 active:scale-[0.98] transition-transform"
          >
            <Sparkle size={18} aria-hidden="true" /> Plan a trip here
          </button>
        </div>
      </div>
    </div>
  );
}

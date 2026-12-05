import { useRef, useState } from "react";
import { useFocusTrap } from "../../components/ui/useFocusTrap";
import { toast } from "sonner";
import type { Pin } from "../pins/pinTypes";
import { reportPin } from "../pins/pinApi";
import { track } from '../../lib/analytics';
import { PinComments } from "../pins/PinComments";
import { categoryEmoji, MOBILE_BREAKPOINT } from "./mapConstants";
import { getMapsUrl } from "../../lib/mapsUtils";
import { imgPopup } from "../../lib/imageTransforms";
import { promptSignIn } from "../../lib/guest";
import { sharePin } from "../pins/sharePin";

export type PinPopupProps = {
  pin: Pin;
  currentUserId: string | null;
  /** Fired on heart/broken-heart. Parent handles the API call + count refresh. */
  onReact?: (kind: "like" | "dislike") => void | Promise<void>;
  /** Fired when the user wants to see the tips popover. */
  onShowTips: (tips: string[]) => void;
  /** Fired on the main image click — parent opens the lightbox. */
  onShowImages: (urls: string[]) => void;
  /** Fired on Delete (only rendered when pin belongs to current user). */
  onRequestDelete?: () => void;
  /** Fired on Edit (only rendered when pin belongs to current user). */
  onRequestEdit?: () => void;
  /**
   * When true, shows a "From your itinerary" badge and hides social/bookmark/delete
   * actions. The pin is ephemeral — no server round-trips are needed.
   */
  isItineraryPin?: boolean;
  /**
   * When true, the pin is a saved place (My Map mode) — hides community actions
   * and shows My Map-specific UI instead.
   */
  isMyMapPin?: boolean;
  /** True when this community pin is already saved to My Map. */
  isSavedOnMyMap?: boolean;
  /** Fired when user saves a community pin to My Map. */
  onSaveToMyMap?: () => void | Promise<void>;
  /** Open a public profile (the popup lives outside the router). */
  onOpenProfile?: (handle: string) => void;
  /** Batch 10: put the saved place into a trip list. Shown once the place is on My Map. */
  listPicker?: ListPicker;
};

export type ListPicker = {
  lists: ReadonlyArray<{ id: string; name: string }>;
  currentListId: string | null;
  /** A list id, or null for "No list". */
  onChange: (listId: string | null) => void | Promise<void>;
  /** "+ New list…": the parent asks for a name, creates it and moves the place in. */
  onCreate: () => void | Promise<void>;
};

const NEW_LIST = "__new__";

// A1: display labels for social attribution platforms.
const SOCIAL_PLATFORM_LABEL: Record<string, string> = {
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
  instagram: 'Instagram',
};

// Shared pill-button class. Accepts an extra string to compose variants
// (e.g. tip button uses a yellow palette). Kept as a helper so the class
// list doesn't need to be repeated on every button.
function pillBtnClass(extra = "") {
  return `flex-[1_1_100px] px-2.5 py-2 rounded-[10px] border border-black/[0.18] bg-white cursor-pointer font-extrabold text-ink text-[13px] outline-none ${extra}`;
}

/**
 * React replacement for the old HTML-string popup. Same visual layout,
 * but buttons are real React handlers and the bookmark-loading state
 * is a normal useState instead of a DOM mutation dance.
 *
 * Parent is responsible for mounting this into the popup container via
 * createRoot().render() — see PinLayer.
 */
export function PinPopup({
  pin,
  currentUserId,
  onReact,
  onShowTips,
  onShowImages,
  onRequestDelete,
  onRequestEdit,
  isItineraryPin = false,
  isMyMapPin = false,
  isSavedOnMyMap = false,
  onSaveToMyMap,
  onOpenProfile,
  listPicker,
}: PinPopupProps) {
  const isMobile = typeof window !== "undefined" && window.innerWidth < MOBILE_BREAKPOINT;

  const [saveToMyMapBusy, setSaveToMyMapBusy] = useState(false);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);

  // Stop map clicks from bubbling — popup must feel isolated.
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  const isOwnPin = pin.createdById === currentUserId;

  return (
    <div
      onClick={stop}
      onMouseDown={stop}
      onTouchStart={stop}
      // max-h is intentionally tighter than 100dvh so the popup ALWAYS
      // fits in the space above the pin after easeTo lands. PinLayer's
      // pan-padding reserves ~78% of viewport height above the pin; capping
      // the popup at 75dvh leaves headroom so even a tall content stack
      // (hero image + bio + actions + comments) can never extend above
      // the visible map. Inner body is `flex-1 overflow-y-auto` so the
      // cap forces internal scroll, never viewport clipping.
      className={`w-full max-w-full max-h-[75dvh] text-ink font-sans flex flex-col overflow-hidden ${isMobile ? "min-w-0 text-[13px]" : "min-w-[360px] text-sm"}`}
    >
      {pin.imageUrls && pin.imageUrls.length > 0 && (
        <div
          className="relative w-full overflow-hidden rounded-t-lg shrink-0 cursor-pointer"
          onClick={(e) => { e.stopPropagation(); onShowImages(pin.imageUrls ?? []); }}
        >
          <img
            src={imgPopup(pin.imageUrls[0])}
            alt={pin.title}
            loading="lazy"
            decoding="async"
            className={`w-full object-cover block ${isMobile ? "h-[120px]" : "h-[140px]"}`}
          />
          {pin.imageUrls.length > 1 && (
            <div className="absolute bottom-2 right-2 bg-black/70 text-white px-2 py-1 rounded-md font-bold text-xs">
              +{pin.imageUrls.length - 1}
            </div>
          )}
        </div>
      )}
      {pin.imageUrls && pin.imageUrls.length > 0 && pin.photoCredit && (
        <p className="m-0 px-3 pt-1 text-[11px] leading-tight text-slate-600 truncate" title={`Photo: ${pin.photoCredit}`}>
          Photo: {pin.photoCredit}
        </p>
      )}

      <div className="p-3 overflow-y-auto flex-1 break-words">
        <div className={`font-extrabold mb-1.5 ${isMobile ? "text-[15px]" : "text-base"}`}>
          {categoryEmoji(pin.category)} {pin.title}
        </div>

        <div className="text-[13px] opacity-90 mb-2.5">
          {pin.description?.trim() ? (
            pin.description
          ) : (
            <i className="opacity-70">No description</i>
          )}
        </div>

        {(pin.address || pin.bestTime) && (
          <div className="grid gap-1 mb-2.5 text-xs text-slate-700">
            {pin.address && <div>📍 {pin.address}</div>}
            {pin.bestTime && <div>🕒 Best time: {pin.bestTime}</div>}
          </div>
        )}

        {!isItineraryPin && !isMyMapPin && pin.bookmarkCount > 0 && (
          <p className="m-0 mb-2.5 text-xs font-semibold text-brand-700">
            ⭐ Saved by {pin.bookmarkCount} {pin.bookmarkCount === 1 ? "traveler" : "travelers"}
          </p>
        )}

        {listPicker && !isItineraryPin && (
          <label className="flex items-center gap-2 mb-2.5 text-xs font-semibold text-slate-700">
            <span aria-hidden="true">🗂️</span>
            <span className="sr-only">Trip list</span>
            <select
              aria-label="Trip list"
              value={listPicker.currentListId ?? ""}
              onChange={(e) => {
                e.stopPropagation();
                const value = e.target.value;
                if (value === NEW_LIST) void listPicker.onCreate();
                else void listPicker.onChange(value || null);
              }}
              className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-black/[0.18] bg-white text-[13px] text-ink"
            >
              <option value="">No trip list</option>
              {listPicker.lists.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
              <option value={NEW_LIST}>＋ New list…</option>
            </select>
          </label>
        )}

        <div className="flex gap-2 flex-wrap mb-2.5">
          {isMyMapPin ? (
            <span className="px-2 py-1 rounded-full bg-brand/15 text-brand-700 text-xs font-semibold">
              ⭐ My Map
            </span>
          ) : isItineraryPin ? (
            <span className="px-2 py-1 rounded-full bg-emerald-500/15 text-emerald-800 text-xs font-semibold">
              📋 From your itinerary
            </span>
          ) : pin.createdByHandle ? (
            // 5.1: when the author has a handle, the attribution is a link
            // to their public profile. PinPopup is mounted via createRoot
            // outside the router, so navigation comes in as onOpenProfile.
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (pin.createdByHandle) onOpenProfile?.(pin.createdByHandle);
              }}
              className="px-2 py-1 rounded-full bg-brand/10 text-xs cursor-pointer border-none hover:bg-brand/20 transition-colors"
            >
              {pin.createdByType === "hostel"
                ? `Recommended by ${pin.createdByLabel}`
                : `Pinned by ${pin.createdByLabel}`}
            </button>
          ) : (
            <span className="px-2 py-1 rounded-full bg-brand/10 text-xs">
              {pin.createdByType === "hostel"
                ? `Recommended by ${pin.createdByLabel}`
                : `Pinned by ${pin.createdByLabel}`}
            </span>
          )}

          {/* A1: attribution for social-imported pins (B0.1 legal guardrail) */}
          {pin.sourceUrl && (
            <a
              href={pin.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-block max-w-full truncate px-2 py-1 rounded-full bg-black/[0.05] text-xs text-slate-600 no-underline hover:bg-black/[0.1] transition-colors"
              title="View the original post"
            >
              via {SOCIAL_PLATFORM_LABEL[pin.sourcePlatform ?? ''] ?? 'social'}
              {pin.sourceAuthor ? ` · @${pin.sourceAuthor}` : ''}{' ↗'}
            </a>
          )}
          {!pin.sourceUrl && pin.sourcePlatform && (
            <span className="inline-block max-w-full truncate px-2 py-1 rounded-full bg-black/[0.05] text-xs text-slate-600">
              via {SOCIAL_PLATFORM_LABEL[pin.sourcePlatform] ?? 'social'}
              {pin.sourceAuthor ? ` · @${pin.sourceAuthor}` : ''}
            </span>
          )}
        </div>

        <div className="flex gap-1.5 flex-wrap mt-2">
          {!isItineraryPin && !isMyMapPin && (
            <button
              onClick={(e) => { e.stopPropagation(); onReact?.("like"); }}
              className={pillBtnClass()}
            >
              ❤️ <span className="ml-1">{pin.likesCount}</span>
            </button>
          )}

          {!isItineraryPin && !isMyMapPin && (
            <button
              onClick={(e) => { e.stopPropagation(); onReact?.("dislike"); }}
              className={pillBtnClass()}
              // Dislikes stay private: the count is never shown, so a public
              // tally can't put contributors off. It still feeds ranking.
              aria-label="Not for me"
              title="Not for me"
            >
              💔
            </button>
          )}

          {pin.tips && pin.tips.length > 0 && (
            <button
              onClick={(e) => { e.stopPropagation(); onShowTips(pin.tips ?? []); }}
              className={pillBtnClass("!bg-amber-50 !text-amber-700 flex-[1_1_140px]")}
            >
              💡 Tips ({pin.tips.length})
            </button>
          )}

          {/* ★ Save to My Map — shown for community pins when not already saved */}
          {!isItineraryPin && !isMyMapPin && onSaveToMyMap && (
            <button
              onClick={async (e) => {
                e.stopPropagation();
                if (saveToMyMapBusy || isSavedOnMyMap) return;
                setSaveToMyMapBusy(true);
                try {
                  await onSaveToMyMap();
                } finally {
                  setSaveToMyMapBusy(false);
                }
              }}
              disabled={saveToMyMapBusy}
              aria-label={isSavedOnMyMap ? "Saved to My Map" : "Save to My Map"}
              className={`flex-[1_1_100px] px-2.5 py-2 rounded-[10px] border-2 font-extrabold text-[13px] outline-none transition-all ${
                saveToMyMapBusy ? "cursor-wait" : isSavedOnMyMap ? "cursor-default" : "cursor-pointer"
              } ${isSavedOnMyMap ? "border-brand bg-brand-700 text-white" : "border-brand bg-white text-ink"}`}
            >
              {saveToMyMapBusy ? "⏳" : isSavedOnMyMap ? "⭐ Saved" : "⭐ My Map"}
            </button>
          )}

          <button
            onClick={(e) => {
              e.stopPropagation();
              window.open(getMapsUrl(pin.lat, pin.lng, pin.title), "_blank");
            }}
            className={pillBtnClass("flex-[1_1_120px]")}
          >
            📍 Maps
          </button>

          {!isItineraryPin && !isMyMapPin && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void sharePin(pin); }}
              className={pillBtnClass()}
            >
              🔗 Share
            </button>
          )}

          {!isItineraryPin && !isMyMapPin && isOwnPin && onRequestEdit && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onRequestEdit(); }}
              className={pillBtnClass()}
            >
              ✏️ Edit
            </button>
          )}

          {!isItineraryPin && !isMyMapPin && isOwnPin && (
            <button
              onClick={(e) => { e.stopPropagation(); onRequestDelete?.(); }}
              className="px-2.5 py-2 rounded-[10px] border-none bg-red-600 text-white cursor-pointer font-extrabold outline-none"
            >
              Delete
            </button>
          )}

          {/* Report — only shown to other users, not to the pin's author or My Map pins */}
          {!isItineraryPin && !isMyMapPin && !isOwnPin && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (!currentUserId) promptSignIn("report a pin");
                else setReportDialogOpen(true);
              }}
              disabled={reportBusy}
              className="px-2.5 py-2 rounded-[10px] border border-black/[0.12] bg-white text-slate-400 hover:text-slate-600 cursor-pointer text-[12px] font-semibold outline-none flex-none"
              title="Report this pin"
            >
              🚩 Report
            </button>
          )}
        </div>

        {/* 5.5: Comments thread. Hidden for ephemeral itinerary pins (not
            persisted to the DB, so commenting on one would be a 404). The
            section manages its own load + state — opening a different pin
            recreates the popup root, which remounts PinComments with the
            new pinId, so we don't need an explicit refresh hook here. */}
        {!isItineraryPin && !isMyMapPin && (
          <PinComments pinId={pin.id} currentUserId={currentUserId} onOpenProfile={onOpenProfile} />
        )}
      </div>

      {reportDialogOpen && (
        <ReportDialog
          onCancel={() => setReportDialogOpen(false)}
          onSubmit={async (reason) => {
            setReportBusy(true);
            try {
              await reportPin(pin.id, reason);
              track('pin_reported');
              setReportDialogOpen(false);
              toast.success("Report submitted — thanks for keeping the map safe.");
            } catch (err) {
              const msg =
                (err as { code?: string })?.code === "23505"
                  ? "You've already reported this pin."
                  : err instanceof Error
                    ? err.message
                    : "Failed to submit report.";
              toast.error(msg);
            } finally {
              setReportBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}

// ─── ReportDialog ────────────────────────────────────────────────────────────
// Self-contained modal rendered inside PinPopup's isolated React tree
// (PinPopup is mounted via createRoot in PinLayer — no Context providers from
// the main app tree are available here).

function ReportDialog({
  onSubmit,
  onCancel,
}: {
  onSubmit: (reason: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  // F21: keep Tab inside the report form (Escape is handled on the overlay).
  const formRef = useRef<HTMLFormElement>(null);
  useFocusTrap(formRef);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(reason.trim());
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Report pin"
      onClick={onCancel}
      onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}
      className="fixed inset-0 flex items-center justify-center z-[9999] p-4"
    >
      <form
        ref={formRef}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-[0_18px_48px_rgba(0,0,0,0.22)] max-w-md w-full p-5 flex flex-col gap-3"
      >
        <h3 className="text-lg font-bold text-slate-900 m-0">Report this pin</h3>
        <p className="text-sm text-slate-600 m-0">
          Tell us what's wrong — this helps keep the map safe for everyone.
        </p>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Spam, inaccurate location, inappropriate content…"
          maxLength={500}
          rows={3}
          className="px-3 py-2 rounded-lg border border-black/[0.18] text-sm text-slate-900 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 resize-none"
        />
        <div className="flex gap-2 justify-end mt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg border border-black/[0.18] bg-white hover:bg-gray-100 text-slate-900 font-semibold text-sm min-h-[40px] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-peach-700 hover:bg-peach-800 text-white font-semibold text-sm min-h-[40px] cursor-pointer border-none"
          >
            Submit report
          </button>
        </div>
      </form>
    </div>
  );
}

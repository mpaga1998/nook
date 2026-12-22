import { useEffect, useRef, useState } from "react";
import { ArrowSquareOut, Clock, DotsThree, FolderSimple, GlobeHemisphereWest, Heart, HeartBreak, Lightbulb, MapPin, NavigationArrow, PencilSimple, Flag, ShareNetwork, Star, CheckCircle, ListBullets, Trash } from "@phosphor-icons/react";
import { toast } from "sonner";
import type { Pin } from "../pins/pinTypes";
import { reportPin } from "../pins/pinApi";
import { track } from '../../lib/analytics';
import { PinComments } from "../pins/PinComments";
import { MOBILE_BREAKPOINT } from "./mapConstants";
import { CategoryIcon } from "../../components/ui";
import { getMapsUrl } from "../../lib/mapsUtils";
import { imgPopup } from "../../lib/imageTransforms";
import { promptSignIn } from "../../lib/guest";
import { sharePin } from "../pins/sharePin";
import { ReportDialog } from "../../components/ReportDialog";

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
  /** My Map places the user may publish, or already has. */
  publicState?: PublicState;
};

export type PublicState = { published: true } | { published: false; onMakePublic: () => void };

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
/** Seed credits already start with "Photo:"; the popup adds its own label. */
function creditText(credit: string) {
  return credit.replace(/^\s*photo:\s*/i, "");
}

/** Main actions (Save, Directions, Share): equal-width pills in one row. */
function actionBtnClass(extra = "") {
  return `flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-2 py-2 min-h-[44px] rounded-full border border-black/[0.14] bg-white hover:bg-sand-50 cursor-pointer font-semibold text-ink text-sm transition-colors ${extra}`;
}

/** Small secondary chips (like, not for me, tips, more). */
function chipBtnClass(extra = "") {
  return `inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full border-none bg-sand-100 hover:bg-sand-200 cursor-pointer font-semibold text-ink text-[13px] transition-colors ${extra}`;
}

/** Rows in the "More" list. */
const menuRowClass =
  "w-full !flex !justify-start items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl border-none bg-transparent hover:bg-sand-100 cursor-pointer font-semibold text-sm text-left transition-colors";

/**
 * What a pin shows when it is opened: photo, title, details, then three main
 * actions (Save, Directions, Share), small chips for reactions and tips, and
 * a "More" list for Edit, Delete and Report. PinLayer puts it in a PinSheet.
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
  publicState,
}: PinPopupProps) {
  const isMobile = typeof window !== "undefined" && window.innerWidth < MOBILE_BREAKPOINT;

  const [moreOpen, setMoreOpen] = useState(false);
  const moreListRef = useRef<HTMLDivElement>(null);
  // The "More" list opens below the sticky actions bar, which may be off the
  // bottom of the sheet: bring it into view so the tap visibly does something.
  useEffect(() => {
    if (moreOpen) moreListRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [moreOpen]);
  const [saveToMyMapBusy, setSaveToMyMapBusy] = useState(false);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);

  // Stop map clicks from bubbling — popup must feel isolated.
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  const isOwnPin = pin.createdById === currentUserId;
  const hasSocial = !isItineraryPin && !isMyMapPin;
  const hasTips = !!pin.tips && pin.tips.length > 0;

  return (
    <div
      onClick={stop}
      onMouseDown={stop}
      onTouchStart={stop}
      className={`w-full text-ink font-sans flex flex-col ${isMobile ? "text-[13px]" : "text-sm"}`}
    >
      {pin.imageUrls && pin.imageUrls.length > 0 && (
        <div
          className="relative mx-4 overflow-hidden rounded-2xl shrink-0 cursor-pointer"
          onClick={(e) => { e.stopPropagation(); onShowImages(pin.imageUrls ?? []); }}
        >
          <img
            src={imgPopup(pin.imageUrls[0])}
            alt={pin.title}
            loading="lazy"
            decoding="async"
            className={`w-full object-cover block ${isMobile ? "h-[150px]" : "h-[190px]"}`}
          />
          {pin.imageUrls.length > 1 && (
            <div className="absolute bottom-2 right-2 bg-black/70 text-white px-2 py-1 rounded-md font-bold text-xs">
              +{pin.imageUrls.length - 1}
            </div>
          )}
        </div>
      )}
      {pin.imageUrls && pin.imageUrls.length > 0 && pin.photoCredit && (
        <p className="m-0 px-5 pt-1 text-[11px] leading-tight text-sand-600 truncate" title={`Photo: ${creditText(pin.photoCredit)}`}>
          Photo: {creditText(pin.photoCredit)}
        </p>
      )}

      <div className="px-4 pt-3 pb-4 break-words">
        <h2 className={`m-0 flex items-start gap-2 font-display font-semibold mb-2 leading-snug ${isMobile ? "text-xl" : "text-[22px]"}`}>
          <span className="mt-0.5 w-8 h-8 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
            <CategoryIcon category={pin.category} size={18} weight="bold" aria-hidden="true" />
          </span>
          <span className="min-w-0">{pin.title}</span>
        </h2>

        <div className="text-[13px] opacity-90 mb-2.5">
          {pin.description?.trim() ? (
            pin.description
          ) : (
            <i className="opacity-70">No description</i>
          )}
        </div>

        {(pin.address || pin.bestTime) && (
          <div className="grid gap-1 mb-2.5 text-xs text-sand-700">
            {pin.address && <div className="flex items-start gap-1.5"><MapPin size={14} className="mt-0.5 shrink-0" aria-hidden="true" />{pin.address}</div>}
            {pin.bestTime && <div className="flex items-start gap-1.5"><Clock size={14} className="mt-0.5 shrink-0" aria-hidden="true" />Best time: {pin.bestTime}</div>}
          </div>
        )}

        {!isItineraryPin && !isMyMapPin && pin.bookmarkCount > 0 && (
          <p className="m-0 mb-2.5 text-xs font-semibold text-brand-700 flex items-center gap-1">
            <Star size={14} weight="fill" aria-hidden="true" />Saved by {pin.bookmarkCount} {pin.bookmarkCount === 1 ? "traveler" : "travelers"}
          </p>
        )}

        {listPicker && !isItineraryPin && (
          <label className="flex items-center gap-2 mb-2.5 text-xs font-semibold text-sand-700">
            <FolderSimple size={16} aria-hidden="true" />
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
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-brand/15 text-brand-700 text-xs font-semibold">
              <Star size={14} weight="fill" aria-hidden="true" />My Map{publicState?.published ? " and public" : ""}
            </span>
          ) : isItineraryPin ? (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-emerald-500/15 text-emerald-800 text-xs font-semibold">
              <ListBullets size={14} aria-hidden="true" />From your itinerary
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
              {pin.createdByType === "hostel" ? (
                <span className="inline-flex items-center gap-1">
                  <CheckCircle size={14} weight="fill" className="text-brand-700" aria-hidden="true" />
                  Recommended by {pin.createdByLabel} (verified hostel)
                </span>
              ) : (
                `Pinned by ${pin.createdByLabel}`
              )}
            </button>
          ) : (
            <span className="px-2 py-1 rounded-full bg-brand/10 text-xs">
              {pin.createdByType === "hostel" ? (
                <span className="inline-flex items-center gap-1">
                  <CheckCircle size={14} weight="fill" className="text-brand-700" aria-hidden="true" />
                  Recommended by {pin.createdByLabel} (verified hostel)
                </span>
              ) : (
                `Pinned by ${pin.createdByLabel}`
              )}
            </span>
          )}

          {/* A1: attribution for social-imported pins (B0.1 legal guardrail) */}
          {pin.sourceUrl && (
            <a
              href={pin.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-block max-w-full truncate px-2 py-1 rounded-full bg-black/[0.05] text-xs text-sand-600 no-underline hover:bg-black/[0.1] transition-colors"
              title="View the original post"
            >
              via {SOCIAL_PLATFORM_LABEL[pin.sourcePlatform ?? ''] ?? 'social'}
              {pin.sourceAuthor ? ` · @${pin.sourceAuthor}` : ''}
              <ArrowSquareOut size={12} className="inline ml-1 align-[-1px]" aria-hidden="true" />
            </a>
          )}
          {!pin.sourceUrl && pin.sourcePlatform && (
            <span className="inline-block max-w-full truncate px-2 py-1 rounded-full bg-black/[0.05] text-xs text-sand-600">
              via {SOCIAL_PLATFORM_LABEL[pin.sourcePlatform] ?? 'social'}
              {pin.sourceAuthor ? ` · @${pin.sourceAuthor}` : ''}
            </span>
          )}
        </div>

        {/* Actions bar: main actions + reactions/tips/More. Sticky to the
            bottom of the sheet so on a phone they're visible without
            scrolling, right above the tab bar, instead of being cut off at
            the sheet's lower edge. Once scrolled past (comments below), it
            settles back into the flow. */}
        <div className="sticky bottom-0 z-10 -mx-4 px-4 pt-3 pb-3 mt-1 bg-surface border-t border-black/[0.06]">
        {/* Main actions: one row, equal widths. */}
        <div className="flex gap-2">
          {/* ★ Save to My Map — community pins */}
          {!isItineraryPin && !isMyMapPin && onSaveToMyMap && (
            <button
              type="button"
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
              className={actionBtnClass(
                `${saveToMyMapBusy ? "!cursor-wait" : isSavedOnMyMap ? "!cursor-default" : ""} ${
                  isSavedOnMyMap
                    ? "!border-brand-700 !bg-brand-50 !text-brand-800"
                    : "!border-brand-700 !bg-brand-700 !text-white hover:!bg-brand-800"
                }`,
              )}
            >
              <Star size={18} weight={isSavedOnMyMap ? "fill" : "bold"} aria-hidden="true" className={saveToMyMapBusy ? "animate-pulse" : ""} />
              {saveToMyMapBusy ? "Saving…" : isSavedOnMyMap ? "Saved" : "Save"}
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              window.open(getMapsUrl(pin.lat, pin.lng, pin.title), "_blank");
            }}
            className={actionBtnClass()}
          >
            <NavigationArrow size={18} aria-hidden="true" /> Directions
          </button>

          {isMyMapPin && publicState?.published === false && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); publicState.onMakePublic(); }}
              className={actionBtnClass("!border-brand-700 !bg-brand-700 !text-white hover:!bg-brand-800")}
            >
              <GlobeHemisphereWest size={18} aria-hidden="true" /> Make public
            </button>
          )}

          {!isItineraryPin && !isMyMapPin && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void sharePin(pin); }}
              className={actionBtnClass()}
            >
              <ShareNetwork size={18} aria-hidden="true" /> Share
            </button>
          )}
        </div>

        {/* Secondary: reactions, tips and the "More" list. */}
        {(hasSocial || hasTips) && (
          <div className="flex gap-2 flex-wrap items-center mt-3">
            {hasSocial && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onReact?.("like"); }}
                className={chipBtnClass()}
              >
                <Heart size={16} className="text-peach-700" aria-hidden="true" />
                <span className="sr-only">Like</span> <span>{pin.likesCount}</span>
              </button>
            )}

            {hasSocial && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onReact?.("dislike"); }}
                className={chipBtnClass()}
                // Dislikes stay private: the count is never shown, so a public
                // tally can't put contributors off. It still feeds ranking.
                aria-label="Not for me"
                title="Not for me"
              >
                <HeartBreak size={16} aria-hidden="true" />
              </button>
            )}

            {hasTips && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onShowTips(pin.tips ?? []); }}
                className={chipBtnClass("!bg-amber-50 hover:!bg-amber-100 !text-amber-900")}
              >
                <Lightbulb size={16} aria-hidden="true" /> Tips ({pin.tips?.length})
              </button>
            )}

            {hasSocial && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setMoreOpen((o) => !o); }}
                aria-expanded={moreOpen}
                aria-label="More options"
                title="More options"
                className={chipBtnClass("ml-auto")}
              >
                <DotsThree size={18} weight="bold" aria-hidden="true" /> More
              </button>
            )}
          </div>
        )}
        </div>

        {hasSocial && moreOpen && (
          <div ref={moreListRef} role="group" aria-label="More options" className="mt-2 p-1 rounded-2xl border border-black/[0.08] bg-white">
            {isOwnPin && onRequestEdit && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setMoreOpen(false); onRequestEdit(); }}
                className={`${menuRowClass} text-ink`}
              >
                <PencilSimple size={18} aria-hidden="true" /> Edit
              </button>
            )}
            {isOwnPin && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setMoreOpen(false); onRequestDelete?.(); }}
                className={`${menuRowClass} text-red-700`}
              >
                <Trash size={18} aria-hidden="true" /> Delete
              </button>
            )}
            {!isOwnPin && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMoreOpen(false);
                  if (!currentUserId) promptSignIn("report a pin");
                  else setReportDialogOpen(true);
                }}
                disabled={reportBusy}
                className={`${menuRowClass} text-ink`}
              >
                <Flag size={18} aria-hidden="true" /> Report
              </button>
            )}
          </div>
        )}

        {/* 5.5: Comments thread. Hidden for ephemeral itinerary pins (not
            persisted to the DB, so commenting on one would be a 404). The
            section manages its own load + state — opening a different pin
            recreates the popup root, which remounts PinComments with the
            new pinId, so we don't need an explicit refresh hook here. */}
        {hasSocial && (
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

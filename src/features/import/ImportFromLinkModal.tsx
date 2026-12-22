import { ArrowSquareOut, Bank, Bed, Camera, Check, ClipboardText, ForkKnife, MagnifyingGlass, MapPin, Martini, ShoppingBag, Star, Train, WarningCircle, X, type IconProps } from "@phosphor-icons/react";
/**
 * B2.2 + A1: Import a place from a social link.
 *
 * Six states:
 *   input   — URL field + platform guidance
 *   loading — spinner while the API works
 *   results — card list of geocoded candidates
 *   empty   — extraction succeeded but found no named places
 *   error   — network / moderation / unsupported platform
 *   saved   — place persisted to My Map; offers "share as public pin" (A1)
 *
 * On candidate selection the modal calls onPlaceSelected (parent pans the map
 * and writes saved_places), then stays open on the saved step so the user can
 * optionally publish the place as an attributed community pin via onShareAsPin.
 */

import { useEffect, useRef, useState, type ComponentType } from 'react';
import { useFocusTrap } from '../../components/ui/useFocusTrap';
import type { SocialCandidate, SocialAttribution } from './socialImportApi';
import {
  extractFromScreenshot,
  extractFromUrl,
  PlatformUnavailableError,
  type SocialExtractResult,
} from './socialImportApi';
import { SCREENSHOT_IMPORT, takeSharedImage } from './shareTarget';
import { track } from '../../lib/analytics';

// ── Place-type icons ─────────────────────────────────────────────────────────

const TYPE_ICON: Record<string, ComponentType<IconProps>> = {
  food: ForkKnife,
  sight: Bank,
  nightlife: Martini,
  shop: ShoppingBag,
  transport: Train,
  accommodation: Bed,
  other: MapPin,
};

function TypeIcon({ type }: { type: string }) {
  const Icon = TYPE_ICON[type] ?? MapPin;
  return <Icon size={16} className="inline align-[-3px] mr-1 text-brand-700" aria-hidden="true" />;
}

const CONFIDENCE_STYLE: Record<string, { bg: string; text: string; label: string }> = {
  high:   { bg: 'bg-emerald-100', text: 'text-emerald-800', label: 'Specific venue' },
  medium: { bg: 'bg-amber-100',   text: 'text-amber-800',   label: 'Area / neighbourhood' },
  low:    { bg: 'bg-sand-100',    text: 'text-sand-600',    label: 'City only' },
};

// ── State machine ─────────────────────────────────────────────────────────────

type ModalStep =
  | { step: 'input' }
  | { step: 'loading'; what: 'link' | 'screenshot' }
  | { step: 'results'; candidates: SocialCandidate[]; attribution: SocialAttribution; platform: string; what: 'link' | 'screenshot' }
  | { step: 'empty';   attribution: SocialAttribution; platform: string; what: 'link' | 'screenshot' }
  | { step: 'error';   message: string; platformUnavailable?: boolean }
  // A1: post-save step — the place is on My Map; offer to also publish it
  // as a public community pin (with attribution, per the B0.1 guardrail).
  | {
      step: 'saved';
      candidate: SocialCandidate;
      attribution: SocialAttribution;
      platform: string;
      shareState: 'offer' | 'sharing' | 'shared' | 'failed';
    };

// ── Props ─────────────────────────────────────────────────────────────────────

interface ImportFromLinkModalProps {
  onClose: () => void;
  /** Called when the user confirms a candidate. Parent pans map + saves to My Map. */
  onPlaceSelected: (candidate: SocialCandidate, attribution: SocialAttribution, platform: string) => void;
  /**
   * Batch 9: what the share sheet handed over. A link starts the scan right
   * away; "screenshot" reads the shared image from the share-target cache.
   */
  initialRequest?: string | null;
  /**
   * A1: called when the user opts to also publish the saved place as a public
   * community pin. Parent handles moderation + createPin + reload. When
   * omitted, the share offer is hidden.
   */
  onShareAsPin?: (
    candidate: SocialCandidate,
    attribution: SocialAttribution,
    platform: string,
  ) => Promise<void>;
}

// ── Component ─────────────────────────────────────────────────────────────────

export function ImportFromLinkModal({
  onClose,
  onPlaceSelected,
  onShareAsPin,
  initialRequest = null,
}: ImportFromLinkModalProps) {
  const [url, setUrl] = useState(
    initialRequest && initialRequest !== SCREENSHOT_IMPORT ? initialRequest : ''
  );
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [state, setState] = useState<ModalStep>({ step: 'input' });
  const inputRef = useRef<HTMLInputElement | null>(null);
  // F21: keep Tab inside the dialog (Escape is handled by handleKeyDown).
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef);

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

  // ── Handlers ────────────────────────────────────────────────────────────────

  const runExtraction = async (what: 'link' | 'screenshot', work: () => Promise<SocialExtractResult>) => {
    setState({ step: 'loading', what });
    try {
      const result = await work();
      track('places_imported', { via: what, found: result.candidates.length, platform: result.platform });
      if (result.candidates.length === 0) {
        setState({ step: 'empty', attribution: result.attribution, platform: result.platform, what });
      } else {
        setState({
          step: 'results',
          candidates: result.candidates,
          attribution: result.attribution,
          platform: result.platform,
          what,
        });
      }
    } catch (err) {
      setState({
        step: 'error',
        message:
          err instanceof Error ? err.message : 'Something went wrong. Please try again.',
        platformUnavailable: err instanceof PlatformUnavailableError,
      });
    }
  };

  const handleExtract = async (value = url) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    await runExtraction('link', () => extractFromUrl(trimmed));
  };

  const handleScreenshot = async (file: Blob) => {
    await runExtraction('screenshot', () => extractFromScreenshot(file));
  };

  const pickScreenshot = () => fileRef.current?.click();

  // Batch 9: start straight away on what the share sheet sent.
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current || !initialRequest) return;
    startedRef.current = true;
    if (initialRequest === SCREENSHOT_IMPORT) {
      void takeSharedImage().then((image) => {
        if (image) void handleScreenshot(image);
        else setState({ step: 'error', message: "The shared image didn't come through. Pick the screenshot again with the Screenshot button." });
      });
    } else {
      void handleExtract(initialRequest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for the shared item
  }, [initialRequest]);

  const handleReset = () => {
    setUrl('');
    setState({ step: 'input' });
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setUrl(text.trim());
    } catch {
      // Clipboard not available — user can type manually
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    if (e.key === 'Enter' && state.step === 'input') void handleExtract();
  };

  // A1: candidate tap — save to My Map (parent) and move to the share offer.
  const handleSelect = (candidate: SocialCandidate, attribution: SocialAttribution, platform: string) => {
    onPlaceSelected(candidate, attribution, platform);
    setState({ step: 'saved', candidate, attribution, platform, shareState: 'offer' });
  };

  const handleShare = async () => {
    if (state.step !== 'saved' || !onShareAsPin) return;
    const { candidate, attribution, platform } = state;
    setState({ ...state, shareState: 'sharing' });
    try {
      await onShareAsPin(candidate, attribution, platform);
      setState({ step: 'saved', candidate, attribution, platform, shareState: 'shared' });
    } catch {
      // Parent surfaces the specific error (e.g. moderation) via toast.
      setState({ step: 'saved', candidate, attribution, platform, shareState: 'failed' });
    }
  };

  // ── Platform label ───────────────────────────────────────────────────────────

  const platformLabel = (p: string) =>
    p === 'tiktok' ? 'TikTok'
      : p === 'pinterest' ? 'Pinterest'
      : p === 'instagram' ? 'Instagram'
      : p === 'screenshot' ? 'Screenshot'
      : p;

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import places from a link or screenshot"
      onClick={onClose}
      onKeyDown={handleKeyDown}
      tabIndex={-1}
      className={`fixed inset-0 bg-black/40 flex justify-center z-[1002] ${
        isMobile ? 'items-end p-0' : 'items-center p-4'
      }`}
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className={`bg-white shadow-[0_18px_48px_rgba(0,0,0,0.22)] flex flex-col ${
          isMobile
            ? 'w-full rounded-t-2xl max-h-[90vh] overflow-auto'
            : 'w-[min(520px,100%)] rounded-2xl overflow-auto'
        }`}
      >
        {/* Header */}
        <div
          className={`flex justify-between items-center border-b border-black/[0.08] flex-shrink-0 ${
            isMobile ? 'p-4' : 'p-5'
          }`}
        >
          <h2 className={`m-0 font-display text-ink ${isMobile ? 'text-xl' : 'text-2xl'}`}>
            Import places
          </h2>
          <button
            onClick={onClose}
            aria-label="Close import modal"
            className="border-none bg-transparent text-2xl cursor-pointer px-2 py-1 text-sand-500 flex-shrink-0"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className={`flex-1 overflow-auto ${isMobile ? 'p-4' : 'p-5'}`}>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
            data-testid="screenshot-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void handleScreenshot(file);
            }}
          />

          {/* ── Input step ─────────────────────────────────────────────── */}
          {state.step === 'input' && (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-sand-600 m-0">
                Paste a link to a public post, or use a screenshot, and nook finds the places in it.
              </p>

              {/* Platform support pills */}
              <div className="flex gap-2 flex-wrap">
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200">
                  <Check size={12} weight="bold" className="inline align-[-1px] mr-1" aria-hidden="true" />TikTok (screenshot)
                </span>
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200">
                  <Check size={12} weight="bold" className="inline align-[-1px] mr-1" aria-hidden="true" />Pinterest
                </span>
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200">
                  <Check size={12} weight="bold" className="inline align-[-1px] mr-1" aria-hidden="true" />Instagram (screenshot)
                </span>
              </div>

              {/* URL input + paste */}
              <div className="flex gap-2">
                <input
                  ref={inputRef}
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.stopPropagation(); void handleExtract(); }
                  }}
                  placeholder="https://www.pinterest.com/pin/..."
                  autoFocus
                  className="flex-1 px-3 py-2.5 rounded-xl border border-black/[0.18] text-sm text-sand-900 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={handlePaste}
                  className="px-3 py-2.5 rounded-xl border border-black/[0.18] bg-sand-50 text-sand-700 text-sm font-semibold cursor-pointer whitespace-nowrap min-h-[44px]"
                  title="Paste from clipboard"
                >
                  <ClipboardText size={18} className="mr-1" aria-hidden="true" />Paste
                </button>
              </div>

              <button
                type="button"
                onClick={pickScreenshot}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-dashed border-black/[0.25] bg-sand-50 text-sand-800 text-sm font-semibold cursor-pointer min-h-[44px] hover:bg-sand-100"
              >
                <Camera size={18} aria-hidden="true" /> Screenshot
                <span className="font-normal text-sand-600">for TikTok and Instagram</span>
              </button>

              <p className="text-xs text-sand-600 m-0">
                Links: only public posts work, and only the caption is read. Screenshots are read once and not stored.
              </p>
            </div>
          )}

          {/* ── Loading step ───────────────────────────────────────────── */}
          {state.step === 'loading' && (
            <div className="flex flex-col items-center gap-4 py-10">
              <div className="w-10 h-10 border-4 border-sand-200 border-t-brand rounded-full animate-spin" />
              <p className="text-sm font-semibold text-sand-600 text-center">
                {state.what === 'screenshot' ? 'Reading your screenshot…' : 'Scanning link for places…'}
              </p>
            </div>
          )}

          {/* ── Results step ──────────────────────────────────────────── */}
          {state.step === 'results' && (
            <div className="flex flex-col gap-4">
              {/* Attribution strip */}
              <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-sand-50 border border-black/[0.08]">
                {state.attribution.thumbnailUrl && (
                  <img
                    src={state.attribution.thumbnailUrl}
                    alt=""
                    className="w-9 h-9 rounded-lg object-cover flex-shrink-0"
                  />
                )}
                <div className="text-xs text-sand-600 leading-tight">
                  <span className="font-semibold text-sand-800">
                    {platformLabel(state.platform)}
                  </span>
                  {state.attribution.author && (
                    <> · @{state.attribution.author}</>
                  )}
                  {state.attribution.sourceUrl && (
                    <>
                      <br />
                      <a
                        href={state.attribution.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-brand-700 underline-offset-2 hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {state.what === 'screenshot' ? 'View their profile' : 'View original post'}
                        <ArrowSquareOut size={12} className="inline align-[-1px] ml-1" aria-hidden="true" />
                      </a>
                    </>
                  )}
                </div>
              </div>

              <p className="text-sm text-sand-600 m-0">
                Found <strong>{state.candidates.length}</strong> place
                {state.candidates.length !== 1 ? 's' : ''}.
                Select one to see it on the map.
              </p>

              {/* Candidate cards */}
              <div className="flex flex-col gap-2.5">
                {state.candidates.map((c, idx) => {
                  const conf = CONFIDENCE_STYLE[c.confidence] ?? CONFIDENCE_STYLE.medium;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSelect(c, state.attribution, state.platform)}
                      className="text-left px-4 py-3 rounded-xl border border-black/[0.12] bg-white hover:bg-brand-50 hover:border-brand-300 transition-colors cursor-pointer flex flex-col gap-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-sand-900 text-sm leading-snug">
                          <TypeIcon type={c.type} />{c.name}
                        </span>
                        <span
                          className={`flex-shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full ${conf.bg} ${conf.text}`}
                        >
                          {conf.label}
                        </span>
                      </div>
                      {c.city && (
                        <span className="text-xs text-sand-500">{c.city}</span>
                      )}
                      <span className="text-xs text-sand-500 italic leading-relaxed line-clamp-2">
                        "{c.context}"
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── Saved step (A1: share offer) ──────────────────────────── */}
          {state.step === 'saved' && (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <Star size={40} weight="fill" className="text-brand-700" aria-hidden="true" />
              <p className="text-sm font-bold text-sand-900 m-0">
                {state.candidate.name} saved to My Map
              </p>

              {state.shareState === 'offer' && onShareAsPin && (
                <p className="text-xs text-sand-500 m-0 max-w-[320px] leading-relaxed">
                  Also share it as a <strong>public pin</strong> so other travelers can
                  find it? The pin will credit the original post
                  {state.attribution.author ? <> by <strong>@{state.attribution.author}</strong></> : null}.
                </p>
              )}

              {state.shareState === 'sharing' && (
                <div className="flex items-center gap-2 text-xs text-sand-500">
                  <div className="w-4 h-4 border-2 border-sand-200 border-t-brand rounded-full animate-spin" />
                  Publishing pin…
                </div>
              )}

              {state.shareState === 'shared' && (
                <p className="text-xs font-semibold text-emerald-700 m-0">
                  Shared! Other travelers can now find this place.
                </p>
              )}

              {state.shareState === 'failed' && (
                <p className="text-xs text-red-600 m-0 max-w-[320px]">
                  Couldn't publish the pin — the place is still saved to My Map.
                </p>
              )}
            </div>
          )}

          {/* ── Empty step ────────────────────────────────────────────── */}
          {state.step === 'empty' && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <MagnifyingGlass size={40} className="text-brand-700" aria-hidden="true" />
              <p className="text-sm font-semibold text-sand-800 m-0">
                No specific places found
              </p>
              <p className="text-xs text-sand-500 m-0 max-w-[300px]">
                Nothing in it names a specific restaurant, landmark or hotel. If the
                place is only in the video, a screenshot of the frame that shows its
                name often works. Or drop a pin yourself by tapping the map.
              </p>
              {state.attribution.sourceUrl && (
                <a
                  href={state.attribution.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-brand-700 hover:underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  View original post
                  <ArrowSquareOut size={12} className="inline align-[-1px] ml-1" aria-hidden="true" />
                </a>
              )}
            </div>
          )}

          {/* ── Error step ────────────────────────────────────────────── */}
          {state.step === 'error' && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <WarningCircle size={40} className="text-peach-700" aria-hidden="true" />
              <p className="text-sm font-semibold text-sand-800 m-0">
                {state.platformUnavailable ? 'Use a screenshot for this one' : 'Something went wrong'}
              </p>
              <p className="text-xs text-sand-500 m-0 max-w-[320px] leading-relaxed">
                {state.message}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`border-t border-black/[0.08] flex-shrink-0 ${
            isMobile ? 'p-4' : 'p-5'
          } flex gap-3`}
        >
          {state.step === 'input' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-3 rounded-[10px] border-none bg-sand-100 text-sand-900 cursor-pointer font-semibold text-sm min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleExtract()}
                disabled={!url.trim()}
                className={`flex-1 px-4 py-3 rounded-[10px] border-none text-white font-semibold text-sm min-h-[44px] ${
                  url.trim()
                    ? 'bg-brand-700 cursor-pointer hover:bg-brand-800'
                    : 'bg-brand-300 cursor-not-allowed'
                }`}
              >
                Find places →
              </button>
            </>
          )}

          {(state.step === 'empty' || state.step === 'error') && (
            <button
              type="button"
              onClick={pickScreenshot}
              className="flex-1 px-4 py-3 rounded-[10px] border-none bg-brand-700 hover:bg-brand-800 text-white cursor-pointer font-semibold text-sm min-h-[44px]"
            >
              <Camera size={18} className="mr-1.5" aria-hidden="true" />Screenshot
            </button>
          )}

          {(state.step === 'results' || state.step === 'empty' || state.step === 'error') && (
            <>
              <button
                type="button"
                onClick={handleReset}
                className="flex-1 px-4 py-3 rounded-[10px] border border-black/[0.18] bg-white text-sand-900 cursor-pointer font-semibold text-sm min-h-[44px]"
              >
                Try another link
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-3 rounded-[10px] border-none bg-sand-100 text-sand-900 cursor-pointer font-semibold text-sm min-h-[44px]"
              >
                Close
              </button>
            </>
          )}

          {state.step === 'loading' && (
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 rounded-[10px] border-none bg-sand-100 text-sand-900 cursor-pointer font-semibold text-sm min-h-[44px]"
            >
              Cancel
            </button>
          )}

          {/* A1: saved-step footer */}
          {state.step === 'saved' && (
            <>
              {(state.shareState === 'offer' || state.shareState === 'failed') && onShareAsPin && (
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="flex-1 px-4 py-3 rounded-[10px] border-none bg-brand-700 hover:bg-brand-800 text-white cursor-pointer font-semibold text-sm min-h-[44px]"
                >
                  {state.shareState === 'failed' ? 'Try sharing again' : 'Share publicly'}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                disabled={state.shareState === 'sharing'}
                className={`flex-1 px-4 py-3 rounded-[10px] border-none bg-sand-100 text-sand-900 font-semibold text-sm min-h-[44px] ${
                  state.shareState === 'sharing' ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                }`}
              >
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

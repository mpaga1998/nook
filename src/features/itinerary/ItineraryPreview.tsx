import { useId, useState } from 'react';
import { ArrowsClockwise, MapPin, Star } from "@phosphor-icons/react";
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { toast } from 'sonner';
import { openVenueInMapsSync, geocodeVenueDetailed } from '../../lib/venueGeocoding';
import { addSavedPlace } from '../savedPlaces/savedPlacesApi';
import { splitItinerary } from './itinerarySections';

export interface ItineraryPreviewProps {
  markdown: string;
  isStreaming: boolean;
  /** Shows a "New plan for this day" button on each day when set. */
  onRegenerateDay?: (day: number) => void;
  /** Day being rewritten right now, or null. */
  regeneratingDay?: number | null;
  /** Error from the last day rewrite. */
  dayError?: string | null;
}

/** Heading text without markdown emphasis or link syntax. */
function plainHeading(heading: string): string {
  return heading.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
}

export function ItineraryPreview({
  markdown,
  isStreaming,
  onRegenerateDay,
  regeneratingDay = null,
  dayError = null,
}: ItineraryPreviewProps) {
  const baseId = useId();
  // Sections the traveler opened, by index. Day 1 starts open; while the
  // text is streaming every section shows so progress is visible.
  const [open, setOpen] = useState<Set<number>>(() => new Set([0]));
  // C3.5: tracks per-venue "added to My Map" state so the ⭐ button can flip
  // to a checkmark and repeat clicks on the same venue are a no-op. Keyed by
  // "venueName|city" since that's the unique identity a mapbox: link carries.
  const [addedVenues, setAddedVenues] = useState<Set<string>>(new Set());
  const [busyVenues, setBusyVenues] = useState<Set<string>>(new Set());

  const handleAddToMyMap = async (venueName: string, city: string) => {
    const key = `${venueName}|${city}`;
    if (addedVenues.has(key) || busyVenues.has(key)) return;
    setBusyVenues((prev) => new Set(prev).add(key));
    try {
      const geo = await geocodeVenueDetailed(venueName, city);
      if (!geo) {
        toast.error(`Couldn't locate "${venueName}" on the map.`);
        return;
      }
      await addSavedPlace({
        title: venueName,
        lat: geo.lat,
        lng: geo.lng,
        city: city || undefined,
        source: 'itinerary',
      });
      setAddedVenues((prev) => new Set(prev).add(key));
      toast.success(`${venueName} saved to My Map!`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save place.';
      toast.error(message);
    } finally {
      setBusyVenues((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const components: Components = {
        h1: ({ node: _n, ...props }) => (
          <h1 className="mt-7 mb-3.5 text-xl font-bold" {...props} />
        ),
        h2: ({ node: _n, ...props }) => (
          <h2 className="mt-6 mb-3 text-lg font-bold" {...props} />
        ),
        h3: ({ node: _n, ...props }) => (
          <h3 className="mt-5 mb-2.5 text-base font-bold" {...props} />
        ),
        p: ({ node: _n, ...props }) => (
          <p className="mt-0 mb-2.5" {...props} />
        ),
        ul: ({ node: _n, ...props }) => (
          <ul className="mt-1 mb-2.5 pl-5 list-disc" {...props} />
        ),
        ol: ({ node: _n, ...props }) => (
          <ol className="mt-1 mb-2.5 pl-5 list-decimal" {...props} />
        ),
        li: ({ node: _n, ...props }) => (
          <li className="mb-1" {...props} />
        ),
        blockquote: ({ node: _n, ...props }) => (
          <blockquote
            className="border-l-4 border-brand-200 bg-brand-50 my-2.5 px-3 py-2 text-dusk rounded"
            {...props}
          />
        ),
        table: ({ node: _n, ...props }) => (
          <div className="overflow-x-auto my-3">
            <table className="border-collapse w-full text-[13px]" {...props} />
          </div>
        ),
        th: ({ node: _n, ...props }) => (
          <th
            className="border border-sand-200 px-2.5 py-1.5 bg-sand-50 text-left font-semibold"
            {...props}
          />
        ),
        td: ({ node: _n, ...props }) => (
          <td className="border border-sand-200 px-2.5 py-1.5" {...props} />
        ),
        a: ({ node: _n, href, children, ...props }) => {
          const hrefStr = href;
          // mapbox: links are venue links emitted by the model.
          // Open in the platform's native maps app via openVenueInMaps.
          if (hrefStr?.startsWith('mapbox:')) {
            const match = hrefStr.match(/^mapbox:(.+)\|(.+)$/);
            const decodedVenue = match ? decodeURIComponent(match[1]) : String(children);
            const city = match ? match[2] : '';
            const encodedQuery = encodeURIComponent(city ? `${decodedVenue} ${city}` : decodedVenue);
            const fallbackUrl = `https://www.google.com/maps/search/?api=1&query=${encodedQuery}`;
            const key = `${decodedVenue}|${city}`;
            const added = addedVenues.has(key);
            const busy = busyVenues.has(key);
            return (
              <span className="inline-flex items-center gap-1">
                <a
                  href={fallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    e.preventDefault();
                    // openVenueInMapsSync calls window.open synchronously within
                    // the user gesture, satisfying mobile popup blockers.
                    openVenueInMapsSync(decodedVenue, city);
                  }}
                  className="text-brand-700 underline decoration-dotted underline-offset-2 cursor-pointer hover:decoration-solid"
                >
                  <MapPin size={14} className="inline align-[-2px] mr-0.5" aria-hidden="true" />{children}
                </a>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    handleAddToMyMap(decodedVenue, city);
                  }}
                  disabled={busy || added}
                  title={added ? 'Saved to My Map' : 'Add to My Map'}
                  aria-label={added ? `${decodedVenue} saved to My Map` : `Add ${decodedVenue} to My Map`}
                  className={`inline-flex items-center justify-center align-middle !min-h-[28px] !min-w-[28px] leading-none border-none bg-transparent p-0.5 ${
                    added ? 'text-brand-700 cursor-default' : busy ? 'text-sand-300 cursor-wait' : 'text-sand-500 hover:text-brand-700 cursor-pointer'
                  }`}
                >
                  <Star size={16} weight={added ? 'fill' : 'regular'} className={busy ? 'animate-pulse' : ''} aria-hidden="true" />
                </button>
              </span>
            );
          }
          return (
            <a
              href={hrefStr}
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-700 no-underline"
              {...props}
            >
              {children}
            </a>
          );
        },
  };

  const renderMarkdown = (text: string) => (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      // react-markdown 9 sanitizes URLs by default and strips any scheme
      // not on its allowlist. Our venue links use a custom `mapbox:` scheme
      // (e.g. `mapbox:Trattoria%20Da%20Enzo|Rome`), which was being rewritten
      // to an empty string. Pass urlTransform through so our scheme survives
      // and the `a` override above can handle it.
      urlTransform={(url) => url}
      components={components}
    >
      {text}
    </ReactMarkdown>
  );

  const { intro, sections } = splitItinerary(markdown);
  const allOpen = sections.length > 0 && sections.every((_, i) => open.has(i));
  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <div>
      {isStreaming && (
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 mb-3 bg-brand-50 border border-brand-200 rounded-lg text-brand-700 text-[13px] font-semibold">
          <div className="w-3.5 h-3.5 border-2 border-brand-200 border-t-brand-700 rounded-full animate-spin shrink-0" />
          <span>Writing your itinerary…</span>
        </div>
      )}
      <div className="itinerary-markdown text-sm leading-relaxed text-ink font-['Segoe_UI',system-ui,sans-serif] pb-5">
        {intro && renderMarkdown(intro)}

        {!isStreaming && sections.length > 1 && (
          <div className="flex justify-end mb-1">
            <button
              type="button"
              onClick={() => setOpen(allOpen ? new Set() : new Set(sections.map((_, i) => i)))}
              className="border-none bg-transparent text-brand-700 text-[13px] font-semibold cursor-pointer min-h-[44px] px-1"
            >
              {allOpen ? 'Collapse all days' : 'Expand all days'}
            </button>
          </div>
        )}

        {dayError && (
          <div role="alert" className="px-3.5 py-2.5 mb-3 rounded-lg bg-red-100 text-red-900 text-[13px] border border-red-200">
            {dayError}
          </div>
        )}

        <div className="flex flex-col gap-2">
          {sections.map((section, i) => {
            const isRegenerating = section.day !== null && regeneratingDay === section.day;
            const expanded = isStreaming || isRegenerating || open.has(i);
            const panelId = `${baseId}-day-${i}`;
            return (
              <section key={i} className="rounded-xl border border-black/10 bg-white">
                <h2 className="m-0 text-base font-bold">
                  <button
                    type="button"
                    onClick={() => toggle(i)}
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    disabled={isStreaming}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-3 border-none bg-transparent text-left text-ink font-bold text-[15px] cursor-pointer min-h-[44px] disabled:cursor-default"
                  >
                    <span>{plainHeading(section.heading)}</span>
                    {!isStreaming && <span aria-hidden="true" className="text-muted text-xs">{expanded ? '▾' : '▸'}</span>}
                  </button>
                </h2>
                {expanded && (
                  <div id={panelId} className="px-3.5 pb-3">
                    {isRegenerating && (
                      <p className="text-[13px] font-semibold text-brand-700 m-0 mb-2" role="status">
                        Writing a new plan for this day…
                      </p>
                    )}
                    {renderMarkdown(section.body)}
                    {onRegenerateDay && section.day !== null && !isStreaming && (
                      <button
                        type="button"
                        onClick={() => onRegenerateDay(section.day as number)}
                        disabled={regeneratingDay !== null}
                        className="mt-1 px-3 py-2 rounded-[10px] border border-black/[0.18] bg-white text-ink text-[13px] font-semibold cursor-pointer min-h-[44px] disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <ArrowsClockwise size={16} className="mr-1.5" aria-hidden="true" />New plan for this day
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

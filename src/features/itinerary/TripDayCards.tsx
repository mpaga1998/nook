import { useEffect, useRef, type ReactNode } from 'react';
import {
  AirplaneTilt, Armchair, ArrowsClockwise, Bank, Bed, Bicycle, Boat, Bus, Car, CaretRight, Clock, Coffee, ForkKnife,
  PencilSimple,
  MapPin, Martini, NavigationArrow, PersonSimpleWalk, Star, Subway, Taxi, Ticket, Train, Tram, Warning, type Icon,
} from '@phosphor-icons/react';
import { pinMapPath } from '../../lib/navigation';
import { openVenueInMapsSync } from '../../lib/venueGeocoding';
import type { HopMode, MealChoice, StopKind, TransportMode, TripDay, TripItem } from '../../../api/lib/tripPlan';
import { arrivalOf, formatMinutes, formatPrice, hopName, rideName, timetableOf } from '../../../api/lib/tripPlanText';
import { canMove, canRemove, canSwap, placeName } from '../../../api/lib/tripEdit';
import type { SaveState, TripVenue } from './useAddToMyMap';
import type { DayEditor } from './useTripEditor';

const STOP_ICONS: Record<StopKind, Icon> = {
  sight: Bank, activity: Ticket, nightlife: Martini, stay: Bed, rest: Armchair, hub: MapPin,
};
const TRANSPORT_ICONS: Record<TransportMode, Icon> = { train: Train, bus: Bus, flight: AirplaneTilt, ferry: Boat, car: Car };
const HOP_ICONS: Record<HopMode, Icon> = {
  walk: PersonSimpleWalk, metro: Subway, tram: Tram, bus: Bus, train: Train, taxi: Taxi, boat: Boat, bike: Bicycle,
};

export interface StarProps {
  stateOf: (v: TripVenue) => SaveState;
  add: (v: TripVenue) => void;
}

export interface TripDayCardsProps extends StarProps {
  day: TripDay;
  currency: string;
  onRegenerate?: () => void;
  /** This day is being rewritten. */
  regenerating?: boolean;
  /** Some day is being rewritten, so no other can start. */
  busy?: boolean;
  /** Missing when this trip can't be changed. */
  editor?: DayEditor;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function mapsUrl({ name, town }: TripVenue): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(town ? `${name} ${town}` : name)}`;
}

/** Opens a place in the phone's own maps app. */
function MapsLink({ venue, label, className = '', children }: { venue: TripVenue; label?: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={mapsUrl(venue)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      onClick={(e) => {
        e.preventDefault();
        openVenueInMapsSync(venue.name, venue.town);
      }}
      className={`inline-flex items-center gap-1 min-h-[32px] font-semibold text-brand-700 no-underline hover:underline ${className}`}
    >
      {children}
    </a>
  );
}

function StarButton({ venue, stateOf, add }: { venue: TripVenue } & StarProps) {
  const state = stateOf(venue);
  const saved = state === 'saved';
  return (
    <button
      type="button"
      onClick={() => add(venue)}
      disabled={state !== 'idle'}
      title={saved ? 'Saved to My Map' : 'Add to My Map'}
      aria-label={saved ? `${venue.name} saved to My Map` : `Add ${venue.name} to My Map`}
      className={`shrink-0 -my-2.5 -mr-2.5 w-11 h-11 !p-0 inline-flex items-center justify-center rounded-full border-none bg-transparent ${
        saved ? 'text-brand-700 cursor-default' : 'text-sand-500 hover:text-brand-700 cursor-pointer'
      }`}
    >
      <Star size={20} weight={saved ? 'fill' : 'regular'} className={state === 'saving' ? 'animate-pulse' : ''} aria-hidden="true" />
    </button>
  );
}

/** "1 h · free · nook pin · Map" */
function Facts({ children }: { children: ReactNode[] }) {
  const shown = children.filter(Boolean);
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted">
      {shown.map((fact, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          {i > 0 && <span aria-hidden="true">·</span>}
          {fact}
        </span>
      ))}
    </div>
  );
}

function PinLink({ venue }: { venue: TripVenue }) {
  return (
    <a
      href={pinMapPath(venue.pinId!)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`nook pin: ${venue.name}`}
      className="inline-flex items-center gap-1 min-h-[32px] font-semibold text-brand-800 no-underline hover:underline"
    >
      <MapPin size={14} weight="fill" className="text-brand-700" aria-hidden="true" />nook pin
    </a>
  );
}

function Row({ time, icon, children }: { time?: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <div className="w-[42px] shrink-0 pt-2.5 text-[13px] font-bold tabular-nums">{time && <time>{time}</time>}</div>
      <div className="relative w-[30px] shrink-0 pt-1.5 before:absolute before:inset-y-0 before:left-1/2 before:w-0.5 before:-translate-x-1/2 before:bg-brand-100">
        {icon}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

function RailIcon({ icon: Glyph, strong = false }: { icon: Icon; strong?: boolean }) {
  return (
    <span className={`relative w-[30px] h-[30px] rounded-full grid place-items-center ${strong ? 'bg-dusk text-white' : 'bg-brand-100 text-brand-800'}`}>
      <Glyph size={18} weight={strong ? 'fill' : 'regular'} aria-hidden="true" />
    </span>
  );
}

const SMALL_BUTTON = 'px-3.5 min-h-[40px] rounded-full border border-sand-300 bg-white text-[13px] font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed';

/** Swap, Move and Remove under an item, while the day is being changed. */
function ItemActions({ day, item, editor }: { day: TripDay; item: TripItem; editor: DayEditor }) {
  const name = item.type === 'transport' ? `${item.from.name} to ${item.to.name}` : canMove(item) ? placeName(item) : '';
  return (
    <div className="flex flex-wrap gap-2 mt-1.5">
      {canSwap(item) && <button type="button" aria-label={`Swap ${name}`} disabled={editor.busy} onClick={() => editor.swap(item)} className={`${SMALL_BUTTON} text-ink`}>Swap</button>}
      {canMove(item) && <button type="button" aria-label={`Move ${name}`} disabled={editor.busy} onClick={() => editor.move(item)} className={`${SMALL_BUTTON} text-ink`}>Move</button>}
      {canRemove(day, item) && <button type="button" aria-label={`Remove ${name}`} disabled={editor.busy} onClick={() => editor.remove(item)} className={`${SMALL_BUTTON} text-red-800`}>Remove</button>}
    </div>
  );
}

function ItemRow({ item, currency, mark, actions, ...star }: { item: TripItem; currency: string; mark?: string; actions?: ReactNode } & StarProps) {
  const about = (n: number | undefined) => (n === undefined ? null : n === 0 ? 'free' : `about ${formatPrice(n, currency)}`);

  if (item.type === 'hop') {
    const Glyph = HOP_ICONS[item.mode];
    return (
      <Row>
        <p className="m-0 pl-1 pb-2.5 flex items-center gap-1.5 text-[13px] text-muted">
          <Glyph size={16} className="shrink-0" aria-hidden="true" />{capital(hopName(item))}, {formatMinutes(item.minutes)}
        </p>
      </Row>
    );
  }

  if (item.type === 'transport') {
    return (
      <Row time={item.time} icon={<RailIcon icon={TRANSPORT_ICONS[item.mode]} strong />}>
        <div className="mt-0.5 mb-3 ml-0.5 px-3 py-2.5 rounded-2xl bg-sand-100">
          <h4 className="m-0 text-[15px] leading-snug font-bold">{item.from.name} to {item.to.name}</h4>
          <Facts>
            {[
              rideName(item),
              item.minutes === undefined ? null : `${item.timing === 'checked' ? '' : 'about '}${formatMinutes(item.minutes)}`,
              item.timing === 'checked' ? `arrives ${arrivalOf(item)}` : null,
              about(item.price),
              <MapsLink venue={item.from} label={`Map: ${item.from.name}`}><NavigationArrow size={14} aria-hidden="true" />Map</MapsLink>,
            ]}
          </Facts>
          {item.note && <p className="m-0 text-[13px]">{item.note}</p>}
          <p className={`m-0 mt-1 flex items-center gap-1 text-[13px] font-medium ${item.timing === 'checked' ? 'text-muted' : 'text-peach-800'}`}>
            <Clock size={14} className="shrink-0" aria-hidden="true" />
            {item.timing === 'checked' ? `${capital(timetableOf(item))}. Check for changes.` : 'Estimated. Check before you go.'}
          </p>
          {actions}
        </div>
      </Row>
    );
  }

  const isMeal = item.type === 'meal';
  const place: MealChoice = isMeal ? item.pick : item;
  const venue: TripVenue = { name: place.name, town: item.town, pinId: place.pinId };
  const isPlace = isMeal || item.kind !== 'rest';
  const before = isMeal ? `${capital(item.meal)}: ` : item.lead ? `${item.lead} ` : '';
  const icon = isMeal ? (item.meal === 'breakfast' ? Coffee : ForkKnife) : STOP_ICONS[item.kind];
  const second = isMeal ? item.second : undefined;
  return (
    <Row time={item.time} icon={<RailIcon icon={icon} />}>
      <div className="pl-1 pt-2 pb-3">
        <div className="flex items-start justify-between gap-2">
          <h4 className="m-0 min-w-0 text-[15px] leading-snug font-bold break-words">{before}{place.name}</h4>
          {isPlace && !actions && <StarButton venue={venue} {...star} />}
        </div>
        {mark && <p className="m-0 mt-0.5 text-[13px] font-semibold text-brand-700">{capital(mark)}</p>}
        {!isMeal && item.dontMiss && (
          <p className="m-0 mt-0.5 text-[13px] font-semibold text-peach-800">The one not to miss</p>
        )}
        {place.why && <p className="m-0 mt-0.5 text-[13.5px] leading-snug">{capital(place.why)}</p>}
        <Facts>
          {[
            !isMeal && item.minutes !== undefined ? formatMinutes(item.minutes) : null,
            isPlace ? about(place.price) : null,
            venue.pinId ? <PinLink venue={venue} /> : null,
            isPlace ? <MapsLink venue={venue} label={`Map: ${venue.name}`}><NavigationArrow size={14} aria-hidden="true" />Map</MapsLink> : null,
          ]}
        </Facts>
        {second && (
          <MapsLink venue={{ name: second.name, town: item.town }} className="text-[13px]">
            or {second.name}{second.price !== undefined && `, ${about(second.price)}`}<CaretRight size={13} className="shrink-0" aria-hidden="true" />
          </MapsLink>
        )}
        {actions}
      </div>
    </Row>
  );
}

const DAY_BUTTON = 'flex-1 whitespace-nowrap inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-sand-300 bg-white text-ink text-[13px] font-semibold cursor-pointer min-h-[44px] disabled:opacity-60 disabled:cursor-not-allowed';

/** One day as a timeline of cards. Its title belongs to whoever shows it. */
export function TripDayCards({ day, currency, onRegenerate, regenerating = false, busy = false, editor, ...star }: TripDayCardsProps) {
  const failed = day.items.length === 0;
  // The change was made further down, so bring what it broke into view.
  const notice = useRef<HTMLDivElement>(null);
  const troubles = editor?.fixing ? '' : (editor?.troubles ?? []).join(' ');
  useEffect(() => {
    if (troubles) notice.current?.scrollIntoView({ block: 'center' });
  }, [troubles]);
  const editing = Boolean(editor?.editing) && !failed && !regenerating;
  return (
    <div>
      {editor && editing && (
        <div className="flex items-center justify-between gap-3 mb-2 pl-3.5 pr-1.5 py-1.5 rounded-2xl bg-brand-50">
          <span className="text-[13px] font-semibold text-brand-800">Change what you like</span>
          <button type="button" onClick={() => editor.setEditing(false)} className="px-4 min-h-[40px] rounded-full border-none bg-brand-700 hover:bg-brand-800 text-white text-[13px] font-semibold cursor-pointer">Done</button>
        </div>
      )}
      {editor?.fixing && (
        <p role="status" className="m-0 mb-2 text-[13px] font-semibold text-brand-700">Fixing this day…</p>
      )}
      {editor && !editor.fixing && editor.troubles.length > 0 && (
        <div ref={notice} role="alert" className="mb-3 px-3 py-2.5 rounded-xl bg-peach/15 border border-peach/50 text-[13px] text-ink">
          {editor.troubles.map((t) => <p key={t} className="m-0 mb-1 font-medium">{t}</p>)}
          <div className="flex flex-wrap gap-2 mt-2">
            <button type="button" onClick={editor.fix} disabled={editor.busy} className="px-3.5 min-h-[40px] rounded-full border-none bg-brand-700 hover:bg-brand-800 text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60">Fix the day</button>
            <button type="button" onClick={editor.keep} className={`${SMALL_BUTTON} text-ink`}>Keep it</button>
          </div>
        </div>
      )}
      {regenerating && (
        <p role="status" className="m-0 mb-2 text-[13px] font-semibold text-brand-700">Writing a new plan for this day…</p>
      )}
      {day.warning && (
        <p className="m-0 mb-3 flex items-start gap-2 px-3 py-2.5 rounded-xl bg-sand-100 text-[13px] text-peach-800 font-medium">
          <Warning size={16} className="shrink-0 mt-0.5" aria-hidden="true" />{day.warning}
        </p>
      )}
      {failed ? (
        <p className="m-0 mb-3 text-sm">
          This day didn't come through.{onRegenerate ? ' The rest of the trip is fine.' : ''}
        </p>
      ) : (
        <ol className="m-0 p-0 list-none">
          {day.items.map((item, i) => (
            <ItemRow
              key={i}
              item={item}
              currency={currency}
              mark={editor?.markOf(item)}
              actions={editor && editing && item.type !== 'hop' ? <ItemActions day={day} item={item} editor={editor} /> : undefined}
              {...star}
            />
          ))}
        </ol>
      )}
      {!editing && (
        <div className="flex flex-wrap gap-2">
          {onRegenerate && (
            <button type="button" onClick={onRegenerate} disabled={busy || editor?.busy} className={DAY_BUTTON}>
              <ArrowsClockwise size={16} aria-hidden="true" />{failed ? 'Try again' : 'New plan for this day'}
            </button>
          )}
          {editor && !failed && (
            <button type="button" onClick={() => editor.setEditing(true)} disabled={busy || editor.busy} className={DAY_BUTTON}>
              <PencilSimple size={16} aria-hidden="true" />Edit day
            </button>
          )}
        </div>
      )}
    </div>
  );
}

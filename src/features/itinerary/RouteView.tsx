import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft, Bank, Bed, Buildings, CaretRight, Church, Flower, ForkKnife, Lightbulb, ListNumbers, Martini, Palette, PersonSimpleWalk,
  Plant, Star, Storefront, Ticket, Train, Umbrella, type Icon,
} from '@phosphor-icons/react';
import type { TripDay, TripPlan } from '../../../api/lib/tripPlan';
import { formatDay, formatMinutes, formatPrice, nightsText, ridesText } from '../../../api/lib/tripPlanText';
import { stopDays, type PickKind, type RouteFood, type RoutePick, type RouteStop, type RouteTask } from '../../../api/lib/tripRoute';
import { PlannerBadge } from './PlannerStatus';
import { MapsLink, PinLink } from './TripDayCards';
import { ROUTE_START, type RouteSpot } from './routeSpot';
import { TRANSPORT_ICONS } from './transportIcons';
import { DayFold } from './TripPlanView';
import { useAddToMyMap } from './useAddToMyMap';
import type { TripEditor } from './useTripEditor';

const PICK_ICONS: Record<PickKind, Icon> = {
  museum: Bank, landmark: Buildings, church: Church, nature: Plant, beach: Umbrella, market: Storefront, craft: Palette,
  neighborhood: PersonSimpleWalk, nightlife: Martini, activity: Ticket, event: Flower,
};
const TASK_ICONS: Record<RouteTask['kind'], Icon> = { bed: Bed, ride: Train, ticket: Ticket };

const CARD = 'rounded-2xl border border-sand-200 bg-white p-3.5';
const DISPLAY = 'm-0 font-display text-[26px] leading-tight outline-none';

/** "October 23 to October 26" */
function stopDates(plan: TripPlan, index: number): string {
  const { from } = stopDays(plan.route!.stops, index);
  const [start, end] = [plan.days[from - 1], plan.days[from - 1 + plan.route!.stops[index].nights]];
  return start && end ? `${formatDay(start.date, false)} to ${formatDay(end.date, false)}` : '';
}

const daysOf = (plan: TripPlan, index: number): TripDay[] => {
  const { from, to } = stopDays(plan.route!.stops, index);
  return plan.days.slice(from - 1, to);
};
const isPlanned = (days: TripDay[]) => days.some((d) => d.items.length > 0);

function StopNumber({ n }: { n: number }) {
  return <span aria-hidden="true" className="w-[30px] h-[30px] shrink-0 rounded-full grid place-items-center bg-dusk text-white text-sm font-bold">{n}</span>;
}

function Back({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="self-start inline-flex items-center gap-1.5 !p-0 min-h-[44px] border-none bg-transparent text-brand-700 text-sm font-semibold cursor-pointer">
      <ArrowLeft size={18} weight="bold" aria-hidden="true" />{label}
    </button>
  );
}

/** The title of a new part of the route takes the focus, so that it's read out and in view. */
function useFocusOnOpen() {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return ref;
}

function Rides({ stop }: { stop: RouteStop }) {
  if (stop.rides.length === 0) return null;
  const longest = stop.rides.reduce((a, b) => ((b.minutes ?? 0) > (a.minutes ?? 0) ? b : a));
  const Glyph = TRANSPORT_ICONS[longest.mode];
  return (
    <span className="flex items-start gap-2.5 text-[13px] text-muted">
      <Glyph size={18} className="shrink-0 text-brand-700" aria-hidden="true" />
      <span>{ridesText(stop.rides)}.{stop.rideNote && ` ${stop.rideNote}`}</span>
    </span>
  );
}

function Overview({ plan, onOpen, withTitle, writing, stopCount = 0, map }: { onOpen: (stop: number) => void } & Pick<RouteViewProps, 'plan' | 'withTitle' | 'writing' | 'stopCount' | 'map'>) {
  const { stops, book } = plan.route!;
  const waiting = writing ? Math.max(0, stopCount - stops.length) : 0;
  const [first, last] = [plan.days[0], plan.days[plan.days.length - 1]];
  return (
    <div className="flex flex-col gap-4">
      <div>
        {plan.planner && <PlannerBadge planner={plan.planner} className="mb-2" />}
        {withTitle && <h2 className={DISPLAY}>{plan.title}</h2>}
        {last && (
          <p className="m-0 mt-1 text-muted">
            {formatDay(first.date, false)} to {formatDay(last.date, false)} · {plan.days.length} days · {Math.max(stopCount, stops.length)} {Math.max(stopCount, stops.length) === 1 ? 'stop' : 'stops'}
          </p>
        )}
        {plan.summary && <p className="m-0 mt-2">{plan.summary}</p>}
      </div>

      {writing && (
        <div role="status" className="flex items-center gap-3 px-3.5 py-3 rounded-2xl bg-brand-50 text-brand-800">
          <span className="w-[18px] h-[18px] shrink-0 rounded-full border-[2.5px] border-brand-200 border-t-brand-700 animate-spin" aria-hidden="true" />
          <span className="text-[15px] font-bold">{waiting > 0 ? `Planning stop ${stops.length + 1} of ${stopCount}` : 'Adding the last tips'}</span>
        </div>
      )}
      {map}

      <ol className="m-0 p-0 list-none" aria-label="Stops">
        {stops.map((stop, i) => (
          <li key={i}>
            {i > 0 && (
              <div className="ml-7 pl-4 pr-2 py-3 min-h-[20px] border-0 border-l-2 border-dashed border-brand-200"><Rides stop={stop} /></div>
            )}
            <button type="button" onClick={() => onOpen(i)} className={`${CARD} w-full !justify-start flex items-center gap-3 text-left text-ink cursor-pointer hover:border-brand-300`}>
              <StopNumber n={i + 1} />
              <span className="flex-1 min-w-0">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-[17px] font-bold">{stop.town}</span>
                  <span className="shrink-0 text-[13px] font-semibold text-brand-800">{nightsText(stop.nights)}</span>
                </span>
                <span className="block text-[13px] font-normal text-muted">{stopDates(plan, i)}{isPlanned(daysOf(plan, i)) && ' · planned day by day'}</span>
                {stop.short && <span className="block mt-1 text-sm font-normal">{stop.short}</span>}
              </span>
              <CaretRight size={18} weight="bold" className="shrink-0 text-brand-700" aria-hidden="true" />
            </button>
          </li>
        ))}
        {Array.from({ length: Math.min(waiting, 2) }, (_, i) => (
          <li key={`waiting-${i}`} aria-hidden="true" className={`${CARD} mt-3`}>
            <span className="block h-3.5 w-36 rounded-md bg-sand-100 animate-pulse" />
            <span className="block h-2.5 w-24 mt-2 rounded-md bg-sand-100 animate-pulse" />
          </li>
        ))}
      </ol>

      {book.length > 0 && (
        <section className="rounded-2xl border border-brand-100 bg-brand-50 p-3.5">
          <h3 className="m-0 text-[17px] font-bold">Book these first</h3>
          <ul className="m-0 mt-2.5 p-0 list-none flex flex-col gap-2.5">
            {book.map((task) => {
              const Glyph = TASK_ICONS[task.kind];
              return (
                <li key={task.what} className="flex items-start gap-2.5">
                  <Glyph size={18} className="shrink-0 mt-px text-brand-700" aria-hidden="true" />
                  <span><strong className="block font-semibold">{task.what}</strong>{task.why}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {plan.tips.length > 0 && (
        <section className="rounded-2xl bg-sand-100 p-3.5">
          <h3 className="m-0 flex items-center gap-1.5 text-[17px] font-bold"><Lightbulb size={18} aria-hidden="true" />Good to know</h3>
          <ul className="m-0 mt-1 pl-5 list-disc">{plan.tips.map((tip) => <li key={tip} className="mt-1">{tip}</li>)}</ul>
        </section>
      )}
      {stops.some((s) => s.rides.length > 0) && <p className="m-0 text-[13px] text-muted">Travel times are estimates. Check them before you book.</p>}
    </div>
  );
}

/** The one fact that says most about a place. */
function factOf(pick: RoutePick, currency: string): string | undefined {
  if (pick.when) return pick.when;
  if (pick.price === 0) return 'Free';
  if (pick.price !== undefined) return `about ${formatPrice(pick.price, currency)}`;
  return pick.minutes === undefined ? undefined : `about ${formatMinutes(pick.minutes)}`;
}

function Pick({ pick, stop, currency }: { pick: RoutePick; stop: RouteStop; currency: string }) {
  const Glyph = PICK_ICONS[pick.kind];
  const fact = factOf(pick, currency);
  return (
    <li className="flex items-start gap-3 py-3 border-0 border-t border-solid border-sand-200 first:border-t-0">
      <span className="w-9 h-9 shrink-0 rounded-full grid place-items-center bg-brand-100 text-brand-800"><Glyph size={20} aria-hidden="true" /></span>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="m-0 min-w-0 text-[15px] leading-snug break-words">
            <MapsLink venue={pick} className="!min-h-0 !font-bold !text-ink">{pick.name}</MapsLink>
          </h4>
          {fact && <span className="shrink-0 text-[13px] text-muted">{fact}</span>}
        </div>
        {pick.why && <p className="m-0 mt-0.5">{pick.why}</p>}
        {pick.town !== stop.town && <p className="m-0 text-[13px] text-muted">In {pick.town}</p>}
        {pick.pinId && <PinLink venue={pick} />}
      </div>
    </li>
  );
}

function Food({ food, stop, currency }: { food: RouteFood; stop: RouteStop; currency: string }) {
  const venue = { ...food, town: stop.town };
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span className="min-w-0">
        <MapsLink venue={venue} className="!min-h-0 !font-semibold !text-ink">{food.name}</MapsLink>
        {food.why && <span className="block text-[13px] text-muted">{food.why}</span>}
        {food.pinId && <PinLink venue={venue} />}
      </span>
      {food.price !== undefined && <span className="shrink-0 text-[13px] text-muted">about {formatPrice(food.price, currency)}</span>}
    </li>
  );
}

/** Having the open stop planned day by day. Missing for a trip that isn't yours, or isn't saved. */
export interface StopPlanning {
  plan: (stop: number) => void;
  /** The stop that is being planned now. */
  busy: number | null;
  error: string | null;
}

function StopPage({ plan, index, onSpot, planning, hint }: { index: number } & Pick<RouteViewProps, 'plan' | 'onSpot' | 'planning' | 'hint'>) {
  const title = useFocusOnOpen();
  const { stops } = plan.route!;
  const stop = stops[index];
  const planned = isPlanned(daysOf(plan, index));
  const next = stops[index + 1];
  const busy = planning?.busy === index;
  return (
    <div className="flex flex-col gap-4">
      <Back label="Your route" onClick={() => onSpot(ROUTE_START)} />
      <div className="-mt-3">
        <div className="flex items-center gap-2.5">
          <StopNumber n={index + 1} />
          <h2 ref={title} tabIndex={-1} className={DISPLAY}>{stop.town}</h2>
        </div>
        <p className="m-0 mt-1.5 text-muted">{stopDates(plan, index)} · {nightsText(stop.nights)}</p>
        {stop.intro && <p className="m-0 mt-2 text-[15px]">{stop.intro}</p>}
      </div>
      {stop.best && (
        <section className="flex items-start gap-3 rounded-2xl border border-brand-100 bg-brand-50 p-3.5">
          <Star size={24} weight="fill" className="shrink-0 text-peach" aria-hidden="true" />
          <div><h3 className="m-0 text-base font-bold">{stop.best.title}</h3>{stop.best.why && <p className="m-0 mt-1">{stop.best.why}</p>}</div>
        </section>
      )}
      <section className={`${CARD} !pb-0.5`}>
        <h3 className="m-0 text-[17px] font-bold">Worth your time</h3>
        <p className="m-0 text-[13px] text-muted">{stop.picks.some((p) => p.kind === 'event') ? 'In any order, except what has a date.' : 'In any order, on any day.'}</p>
        <ul className="m-0 p-0 list-none">{stop.picks.map((p) => <Pick key={p.name} pick={p} stop={stop} currency={plan.currency} />)}</ul>
      </section>
      {stop.food.length > 0 && (
        <section className={CARD}>
          <h3 className="m-0 flex items-center gap-1.5 text-[17px] font-bold"><ForkKnife size={18} aria-hidden="true" />Where to eat</h3>
          <ul className="m-0 mt-2.5 p-0 list-none flex flex-col gap-2.5">{stop.food.map((f) => <Food key={f.name} food={f} stop={stop} currency={plan.currency} />)}</ul>
        </section>
      )}
      {(planned || planning) && (
        <div>
          <button
            type="button"
            onClick={() => (planned ? onSpot({ stop: index, days: true }) : planning?.plan(index))}
            disabled={!planned && planning?.busy !== null}
            className="w-full min-h-[48px] px-4 inline-flex items-center justify-center gap-2 rounded-full border-none bg-brand-700 hover:bg-brand-800 text-white text-[15px] font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-default"
          >
            <ListNumbers size={20} aria-hidden="true" />{planned ? 'See your days' : busy ? 'Planning your days…' : 'Plan these days'}
          </button>
          {!planned && <p role="status" className="m-0 mt-2 text-center text-[13px] text-muted">{busy ? 'This takes up to a minute. You can keep reading.' : `Turns only ${stop.town} into a day-by-day plan.`}</p>}
          {planning?.error && !planned && <p role="alert" className="m-0 mt-2 px-3.5 py-2.5 rounded-lg bg-red-100 border border-red-200 text-[13px] text-red-900">{planning.error}</p>}
        </div>
      )}
      {!planned && !planning && hint && <p className="m-0 text-center text-[13px] text-muted">{hint}</p>}
      {next && (
        <button type="button" onClick={() => onSpot({ stop: index + 1, days: false })} className={`${CARD} w-full !justify-start flex items-center gap-3 text-left text-ink cursor-pointer`}>
          <span className="flex-1 min-w-0"><span className="block text-[15px] font-bold mb-1">Next: {next.town}</span><Rides stop={next} /></span>
          <CaretRight size={18} weight="bold" className="shrink-0 text-brand-700" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function DaysPage({ plan, index, onSpot, editor, afterDay }: { index: number } & Pick<RouteViewProps, 'plan' | 'onSpot' | 'editor' | 'afterDay'>) {
  const title = useFocusOnOpen();
  const star = useAddToMyMap();
  const days = daysOf(plan, index);
  const [open, setOpen] = useState<Set<number>>(() => new Set([days[0]?.day]));
  const { town } = plan.route!.stops[index];
  const toggle = (day: number) => setOpen((prev) => {
    const next = new Set(prev);
    if (!next.delete(day)) next.add(day);
    return next;
  });
  return (
    <div className="flex flex-col gap-3">
      <Back label={town} onClick={() => onSpot({ stop: index, days: false })} />
      <div className="-mt-3">
        <h2 ref={title} tabIndex={-1} className={DISPLAY}>{town}, day by day</h2>
        <p className="m-0 mt-1.5 text-muted">{stopDates(plan, index)}</p>
      </div>
      {days.map((day) => (day.items.length > 0 ? (
        <DayFold key={day.day} day={day} currency={plan.currency} open={open.has(day.day)} onToggle={() => toggle(day.day)} editor={editor?.forDay(day)} {...star}>
          {afterDay?.(day)}
        </DayFold>
      ) : (
        <p key={day.day} className={`${CARD} m-0`}><strong className="block text-[15px]">{formatDay(day.date)}</strong>Nothing planned. Pick something from the {town} list.</p>
      )))}
      <button type="button" onClick={() => onSpot(ROUTE_START)} className="min-h-[48px] rounded-full border-2 border-brand-700 bg-transparent text-brand-700 text-[15px] font-semibold cursor-pointer">Back to your route</button>
    </div>
  );
}

export interface RouteViewProps {
  plan: TripPlan;
  spot: RouteSpot;
  onSpot: (spot: RouteSpot) => void;
  /** Where the page doesn't say the trip's name itself. */
  withTitle?: boolean;
  /** The route is still being written, and will have this many stops. */
  writing?: boolean;
  stopCount?: number;
  map?: ReactNode;
  planning?: StopPlanning;
  /** Said where the days of a stop can't be planned from here. */
  hint?: string;
  editor?: TripEditor;
  afterDay?: (day: TripDay) => ReactNode;
}

/** A trip planned by stops: the route, one stop, or the days of a stop. */
export function RouteView({ plan, spot, onSpot, ...rest }: RouteViewProps) {
  const index = spot.stop !== null && plan.route?.stops[spot.stop] ? spot.stop : null;
  return (
    <div className="text-sm text-ink pb-3">
      {index === null ? <Overview plan={plan} onOpen={(stop) => onSpot({ stop, days: false })} {...rest} />
        : spot.days && isPlanned(daysOf(plan, index)) ? <DaysPage key={`days-${index}`} plan={plan} index={index} onSpot={onSpot} {...rest} />
          : <StopPage key={index} plan={plan} index={index} onSpot={onSpot} {...rest} />}
    </div>
  );
}

/** A route that keeps track itself of the stop that is open. */
export function RouteBrowser(props: Omit<RouteViewProps, 'spot' | 'onSpot'>) {
  const [spot, setSpot] = useState<RouteSpot>(ROUTE_START);
  return <RouteView {...props} spot={spot} onSpot={setSpot} />;
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { TripDay, TripItem, TripPlan } from '../../../api/lib/tripPlan';
import { mergeRepair, moveItem, newTroubles, placeName, placesOf, putDay, removeItem, swapItem, type Movable, type NewPlace } from '../../../api/lib/tripEdit';
import type { Positions } from '../../../api/lib/tripChecks';
import { track } from '../../lib/analytics';
import { geocodeCity, tripCountries } from '../../lib/venueGeocoding';
import { repairDay } from './itineraryApi';
import { recordSwap } from './tripFeedback';
import type { ItineraryInput } from './types';

const TOAST = 'trip-edit';
/** Long enough to read the change and decide. */
const UNDO_MS = 8000;

/** What the cards of one day need to be changed. */
export interface DayEditor {
  editing: boolean;
  setEditing: (on: boolean) => void;
  /** A repair is under way, so nothing else can change. */
  busy: boolean;
  fixing: boolean;
  swap: (item: Movable) => void;
  move: (item: Movable) => void;
  remove: (item: TripItem) => void;
  /** "changed", "moved from 16:00" */
  markOf: (item: TripItem) => string | undefined;
  /** What the changes broke. */
  troubles: string[];
  fix: () => void;
  keep: () => void;
}

export interface TripEditor {
  forDay: (day: TripDay) => DayEditor;
  /** The item that a sheet is open for. */
  open: { what: 'swap' | 'move'; day: TripDay; item: Movable } | null;
  close: () => void;
  onSwap: (place: NewPlace) => void;
  onMove: (time: string) => void;
  busy: boolean;
  /** The planner wrote this day anew, so what we knew about it is gone. */
  forget: (day: number) => void;
}

const nameOf = (item: TripItem) => (item.type === 'transport' ? `${item.from.name} to ${item.to.name}` : item.type === 'hop' ? '' : placeName(item));

/** Where the trip's towns are, for the checks. A town that isn't found stays out, and the checks say nothing about it. */
async function findTowns(plan: TripPlan, trip: ItineraryInput): Promise<Positions> {
  const towns = [...new Set(plan.days.flatMap((d) => [
    ...(d.sleepIn ? [d.sleepIn] : []),
    ...d.items.flatMap((i) => (i.type === 'hop' ? [] : i.type === 'transport' ? [i.from.town, i.to.town] : [i.town])),
  ]))];
  const countries = await tripCountries([trip.arrival.location, ...(trip.stops ?? []), trip.departure.location]);
  const found = await Promise.all(towns.map(async (town) => [town, await geocodeCity(town, countries).catch(() => undefined)] as const));
  return new Map(found.flatMap(([town, at]) => (at ? [[town, at] as const] : [])));
}

/**
 * Swap, move and remove on a planned trip, with undo. `apply` gets every new
 * version of the trip, also after an undo. With another `tripKey` it is
 * another trip, and everything starts over. `savedId` is its id once saved.
 */
export function useTripEditor(plan: TripPlan | null, trip: ItineraryInput | null, apply: (plan: TripPlan) => void, tripKey: string | number, savedId: string | null = null): TripEditor {
  const [editing, setEditing] = useState<number | null>(null);
  const [open, setOpen] = useState<TripEditor['open']>(null);
  const [fixing, setFixing] = useState<number | null>(null);
  const [kept, setKept] = useState<string[]>([]);
  const [towns, setTowns] = useState<Positions>(new Map());
  const [marks] = useState(() => new Map<TripItem, string>());
  /** The trip before the first change to a day. */
  const [before, setBefore] = useState<Map<number, TripPlan>>(new Map());
  // For callbacks that run later: an undo, or the answer to a repair.
  const now = useRef(plan);
  now.current = plan;
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const keyRef = useRef(tripKey);
  keyRef.current = tripKey;
  const history = useRef<{ plan: TripPlan; undone?: () => void }[]>([]);
  const lookedUp = useRef(false);

  useEffect(() => () => {
    toast.dismiss(TOAST);
    history.current = [];
    lookedUp.current = false;
    marks.clear();
    setEditing(null);
    setOpen(null);
    setKept([]);
    setTowns(new Map());
    setBefore(new Map());
  }, [tripKey, marks]);

  const show = (next: TripPlan) => {
    now.current = next;
    applyRef.current(next);
  };
  const say = (text: string) =>
    toast(text, { id: TOAST, duration: UNDO_MS, action: history.current.length > 0 ? { label: 'Undo', onClick: undo } : undefined });
  const undo = (event: { preventDefault: () => void }) => {
    // The toast stays, to say what happened and to go further back.
    event.preventDefault();
    const last = history.current.pop();
    if (!last) return;
    show(last.plan);
    last.undone?.();
    say('Change undone');
  };

  const change = (day: number, next: TripDay, text: string, undone?: () => void) => {
    const old = now.current;
    if (!old) return;
    setBefore((b) => (b.has(day) ? b : new Map(b).set(day, old)));
    history.current.push({ plan: old, undone });
    show(putDay(old, next));
    say(text);
  };

  const startEditing = (day: number, on: boolean) => {
    setEditing(on ? day : null);
    if (!on || lookedUp.current || !plan || !trip) return;
    lookedUp.current = true;
    const key = keyRef.current;
    findTowns(plan, trip).then((found) => { if (keyRef.current === key) setTowns(found); }).catch(() => { lookedUp.current = false; });
  };

  const troubles = useMemo(() => {
    const found = new Map<number, string[]>();
    if (!plan || !trip) return found;
    for (const [day, old] of before) {
      found.set(day, newTroubles(old, plan, day, trip, towns).filter((t) => !kept.includes(`${day} ${t}`)));
    }
    return found;
  }, [plan, trip, before, towns, kept]);

  const fix = async (day: TripDay) => {
    const old = now.current;
    if (!old || !trip || fixing !== null) return;
    setFixing(day.day);
    try {
      const picked = day.items.filter((i) => marks.has(i)).map(nameOf).filter(Boolean);
      const repaired = await repairDay(trip, old, day, picked);
      // Undone, closed or planned again in the meantime.
      if (now.current !== old) return;
      const { day: next, changed } = mergeRepair(day, repaired);
      for (const item of changed) marks.set(item, marks.get(item) ?? 'changed');
      change(day.day, next, `Day ${day.day} fixed`);
      track('trip_day_edited', { action: 'fix' });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not fix this day. Try again.');
    } finally {
      setFixing(null);
    }
  };

  const forDay = (day: TripDay): DayEditor => ({
    editing: editing === day.day,
    setEditing: (on) => startEditing(day.day, on),
    busy: fixing !== null,
    fixing: fixing === day.day,
    swap: (item) => setOpen({ what: 'swap', day, item }),
    move: (item) => setOpen({ what: 'move', day, item }),
    remove: (item) => {
      change(day.day, removeItem(day, item), `${nameOf(item)} removed`);
      track('trip_day_edited', { action: 'remove' });
    },
    markOf: (item) => marks.get(item),
    troubles: troubles.get(day.day) ?? [],
    fix: () => void fix(day),
    keep: () => setKept((k) => [...k, ...(troubles.get(day.day) ?? []).map((t) => `${day.day} ${t}`)]),
  });

  return {
    forDay,
    open,
    close: () => setOpen(null),
    onSwap: (place) => {
      if (!open) return;
      const { day, item } = swapItem(open.day, open.item, place);
      marks.set(item, 'changed');
      setOpen(null);
      change(day.day, day, `${place.name} is in your plan`, recordSwap(savedId, open.item, place));
      track('trip_day_edited', { action: 'swap', pin: Boolean(place.pinId) });
    },
    onMove: (time) => {
      if (!open) return;
      setOpen(null);
      if (time === open.item.time) return;
      const { day, item } = moveItem(open.day, open.item, time);
      marks.set(item, marks.get(open.item) ?? `moved from ${open.item.time}`);
      change(day.day, day, `${placeName(item)} moved to ${time}`);
      track('trip_day_edited', { action: 'move' });
    },
    busy: fixing !== null,
    forget: (day) => {
      setBefore((b) => new Map([...b].filter(([d]) => d !== day)));
      history.current = [];
      toast.dismiss(TOAST);
    },
  };
}

/** What the swap sheet asks for: everything in the trip already, and what is around this moment. */
export function aroundItem(plan: TripPlan, day: TripDay, item: Movable) {
  const others = day.items.filter((i) => i.type !== 'hop');
  const index = others.indexOf(item);
  return {
    near: [others[index - 1], others[index + 1]].flatMap((i) => (i ? [nameOf(i)] : [])),
    used: placesOf(plan),
  };
}

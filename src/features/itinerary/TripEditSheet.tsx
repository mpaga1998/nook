import { useEffect, useId, useState, type FormEvent } from 'react';
import { MapPin, X } from '@phosphor-icons/react';
import type { TripPlan } from '../../../api/lib/tripPlan';
import { formatPrice } from '../../../api/lib/tripPlanText';
import { placeName, type NewPlace } from '../../../api/lib/tripEdit';
import { Button } from '../../components/ui/Button';
import { IconButton } from '../../components/ui/IconButton';
import { Input } from '../../components/ui/fields';
import { Modal } from '../../components/ui/Modal';
import { findSwaps } from './itineraryApi';
import { aroundItem, type TripEditor } from './useTripEditor';
import type { ItineraryInput } from './types';

const SHOWN = 3;

type Option = NewPlace & { second?: boolean };

/** Picks another place, or another time, for one item of a day. */
export function TripEditSheet({ editor, plan, trip }: { editor: TripEditor; plan: TripPlan; trip: ItineraryInput }) {
  const { open } = editor;
  if (!open) return null;
  return open.what === 'move'
    ? <MoveSheet key="move" editor={editor} open={open} />
    : <SwapSheet key="swap" editor={editor} open={open} plan={plan} trip={trip} />;
}

type Open = NonNullable<TripEditor['open']>;
const PANEL = 'w-full max-w-md max-h-[85vh] overflow-y-auto p-4 flex flex-col gap-3 text-ink';
const isPhone = () => window.innerWidth < 768;

function MoveSheet({ editor, open }: { editor: TripEditor; open: Open }) {
  const titleId = useId();
  const [time, setTime] = useState(open.item.time);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (/^\d{2}:\d{2}/.test(time)) editor.onMove(time.slice(0, 5));
  };
  return (
    <Modal onClose={editor.close} labelledBy={titleId} sheet={isPhone()} zClassName="z-[2000]" panelClassName={PANEL} as="form" onSubmit={submit}>
      <h3 id={titleId} className="m-0 text-lg leading-snug font-bold break-words">Move {placeName(open.item)}</h3>
      <label className="text-sm font-semibold flex flex-col gap-1">
        New time
        <Input className="font-normal" type="time" required autoFocus value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
      <div className="flex gap-2 justify-end">
        <Button variant="secondary" onClick={editor.close}>Cancel</Button>
        <Button variant="primary" type="submit">Move</Button>
      </div>
    </Modal>
  );
}

function SwapSheet({ editor, open, plan, trip }: { editor: TripEditor; open: Open; plan: TripPlan; trip: ItineraryInput }) {
  const { item, day } = open;
  const titleId = useId();
  const [draft, setDraft] = useState('');
  const [wish, setWish] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [options, setOptions] = useState<Option[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    setOptions(null);
    setError(null);
    const second: Option[] = item.type === 'meal' && item.second && !wish ? [{ ...item.second, second: true }] : [];
    const { near, used } = aroundItem(plan, day, item);
    findSwaps({
      trip, near, used: [...used, ...second.map((s) => s.name)], currency: plan.currency, wish: wish || undefined,
      town: item.town, date: day.date, time: item.time, name: placeName(item),
      ...(item.type === 'meal' ? { meal: item.meal } : { kind: item.kind }),
    }, stop.signal)
      .then(({ pins, ideas }) => {
        // Never only pins and the second choice: there is always something new.
        const found = [...pins.slice(0, second.length > 0 ? 1 : 2), ...second, ...ideas, ...pins.slice(second.length > 0 ? 1 : 2)].slice(0, SHOWN);
        setOptions(found);
        if (found.length === 0) setError("Couldn't find a place that fits. Try saying what you want.");
      })
      .catch((err) => {
        if (stop.signal.aborted) return;
        setOptions(second);
        setError(err instanceof Error ? err.message : 'Could not find other places. Try again.');
      });
    return () => stop.abort();
    // The sheet covers the trip, so nothing but the wish can change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wish, attempt]);

  const ask = (e: FormEvent) => {
    e.preventDefault();
    setWish(draft.trim());
    setAttempt((n) => n + 1);
  };
  const when = item.type === 'meal' ? `${item.meal.charAt(0).toUpperCase()}${item.meal.slice(1)} at ${item.time}` : `At ${item.time}`;

  return (
    <Modal onClose={editor.close} labelledBy={titleId} sheet={isPhone()} zClassName="z-[2000]" panelClassName={PANEL}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="m-0 text-lg leading-snug font-bold break-words">Instead of {placeName(item)}</h3>
          <p className="m-0 text-[13px] text-muted">{when} in {item.town}</p>
        </div>
        <IconButton label="Close" onClick={editor.close}><X size={20} /></IconButton>
      </div>

      {!options && <p role="status" className="m-0 py-6 text-center text-sm text-muted">Looking for places that fit…</p>}
      {options && options.length > 0 && (
        <ul className="m-0 p-0 list-none flex flex-col gap-2">
          {options.map((o) => (
            <li key={o.name}>
              <button
                type="button"
                onClick={() => editor.onSwap({ name: o.name, why: o.why, price: o.price, pinId: o.pinId, kind: o.kind })}
                className="w-full !block text-left px-3.5 py-3 rounded-2xl border border-sand-200 bg-white hover:bg-sand-50 text-ink cursor-pointer"
              >
                <span className="block text-[15px] font-bold break-words">{o.name}</span>
                <span className="block text-[13px] font-normal text-muted">
                  {o.pinId && <span className="font-semibold text-brand-800"><MapPin size={14} weight="fill" className="inline align-[-2px]" aria-hidden="true" /> nook pin</span>}
                  {[o.second && "Your plan's second choice", o.why, o.price === 0 ? 'free' : o.price !== undefined && `about ${formatPrice(o.price, plan.currency)}`]
                    .filter(Boolean).map((fact, i) => <span key={i}>{(i > 0 || o.pinId) && ' · '}{fact}</span>)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="m-0 text-[13px] font-medium text-peach-800">{error}</p>}

      <form onSubmit={ask} className="flex items-end gap-2">
        <label className="flex-1 min-w-0 text-[13px] font-semibold flex flex-col gap-1">
          Or tell nook what you want
          <Input className="font-normal" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={200} placeholder="vegetarian, by the river…" />
        </label>
        <Button variant="secondary" type="submit" disabled={!options}>Find</Button>
      </form>
    </Modal>
  );
}

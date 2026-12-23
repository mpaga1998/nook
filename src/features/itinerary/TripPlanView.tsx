import { useId, useState, type ReactNode } from 'react';
import { CaretDown, CaretRight, Lightbulb, Star } from '@phosphor-icons/react';
import type { TripDay, TripPlan } from '../../../api/lib/tripPlan';
import { dayCost, formatCost, formatDay } from '../../../api/lib/tripPlanText';
import { PlannerBadge } from './PlannerStatus';
import { TripDayCards, type StarProps, type TripDayCardsProps } from './TripDayCards';
import { hasTips, highlightOf } from './tripHighlight';
import { useAddToMyMap } from './useAddToMyMap';
import type { DayEditor, TripEditor } from './useTripEditor';

/** "Day 4 · Monday, April 19 · sleep in Kraków". A day without a title already has its number above. */
function dayLine(day: TripDay): string {
  return [day.title && `Day ${day.day}`, formatDay(day.date), day.sleepIn && `sleep in ${day.sleepIn}`].filter(Boolean).join(' · ');
}

function DayCost({ day, currency }: { day: TripDay; currency: string }) {
  const { total, more } = dayCost(day);
  const text = total === 0 ? undefined : formatCost(total, more.total, currency, 'about ');
  if (!text) return null;
  return (
    <span className="shrink-0 px-2.5 py-1 rounded-full bg-brand-50 text-brand-800 text-[13px] font-semibold whitespace-nowrap">
      {text}
    </span>
  );
}

/** The end of a trip: the one place not to miss, and the tips. */
export function TripTips({ plan }: { plan: TripPlan }) {
  const best = highlightOf(plan);
  return (
    <div className="flex flex-col gap-3">
      {best && (
        <section className="px-3.5 py-3 rounded-2xl bg-brand-50">
          <h3 className="m-0 flex items-center gap-1.5 text-[15px] font-bold text-brand-800">
            <Star size={16} weight="fill" aria-hidden="true" />Don't miss {best.item.name}
          </h3>
          <p className="m-0 mt-0.5 text-[13.5px]">{best.item.why && `${best.item.why} `}(day {best.day})</p>
        </section>
      )}
      {plan.tips.length > 0 && (
        <section className="px-3.5 py-3 rounded-2xl bg-sand-100">
          <h3 className="m-0 flex items-center gap-1.5 text-[15px] font-bold"><Lightbulb size={16} aria-hidden="true" />Smart tips</h3>
          <ul className="m-0 mt-1 pl-5 list-disc text-[13.5px] leading-snug">
            {plan.tips.map((tip, i) => <li key={i} className="mt-1">{tip}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}

/** One day with its title, for the trip page. */
export function TripDayPage({ plan, day, editor, ...star }: { plan: TripPlan; day: TripDay; editor?: DayEditor } & StarProps) {
  return (
    <section aria-label={`Day ${day.day}`}>
      <div className="flex items-start justify-between gap-3 mb-2.5">
        <div className="min-w-0">
          <h2 className="m-0 text-lg leading-snug font-bold">{day.title || `Day ${day.day}`}</h2>
          <p className="m-0 text-[13px] text-muted">{dayLine(day)}</p>
        </div>
        <DayCost day={day} currency={plan.currency} />
      </div>
      <TripDayCards day={day} currency={plan.currency} editor={editor} {...star} />
    </section>
  );
}

/** One day that folds open. */
export function DayFold({ open, onToggle, children, ...cards }: { open: boolean; onToggle: () => void; children?: ReactNode } & TripDayCardsProps) {
  const { day, currency, regenerating = false } = cards;
  const panelId = useId();
  const expanded = regenerating || open;
  const Caret = expanded ? CaretDown : CaretRight;
  return (
    <section className="rounded-2xl border border-sand-200 bg-white">
      <h3 className="m-0">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={expanded ? panelId : undefined}
          className="w-full !justify-between flex items-center gap-3 px-3.5 py-3 border-none bg-transparent text-left text-ink cursor-pointer"
        >
          <span className="min-w-0">
            <span className="block text-[15px] leading-snug font-bold">{day.title || `Day ${day.day}`}</span>
            <span className="block text-[13px] font-normal text-muted">{dayLine(day)}</span>
          </span>
          <span className="shrink-0 flex items-center gap-2">
            <DayCost day={day} currency={currency} />
            <Caret size={18} aria-hidden="true" />
          </span>
        </button>
      </h3>
      {expanded && (
        <div id={panelId} className="px-3 pb-3">
          <TripDayCards {...cards} />
          {children}
        </div>
      )}
    </section>
  );
}

export interface TripPlanViewProps {
  plan: TripPlan;
  /** The trip is still being written. */
  isStreaming?: boolean;
  /** How many days it will have. */
  totalDays?: number;
  onRegenerateDay?: (day: number) => void;
  regeneratingDay?: number | null;
  dayError?: string | null;
  editor?: TripEditor;
}

/** A whole trip as days that fold open. Days can be read while later ones are being written. */
export function TripPlanView({
  plan, isStreaming = false, totalDays = plan.days.length, onRegenerateDay, regeneratingDay = null, dayError = null, editor,
}: TripPlanViewProps) {
  const star = useAddToMyMap();
  const [open, setOpen] = useState<Set<number>>(() => new Set([1]));
  const allOpen = plan.days.every((d) => open.has(d.day));
  const waiting = isStreaming ? Math.max(0, totalDays - plan.days.length) : 0;
  const toggle = (day: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(day)) next.add(day);
      return next;
    });

  return (
    <div className="text-sm text-ink pb-3">
      {plan.planner && <PlannerBadge planner={plan.planner} className="mb-2" />}
      <h2 className="m-0 font-display text-xl leading-tight">{plan.title}</h2>
      {plan.summary && <p className="m-0 mt-1 mb-3">{plan.summary}</p>}

      {isStreaming && (
        <div role="status" className="flex items-center gap-3 px-3.5 py-3 my-3 rounded-2xl bg-brand-50 text-brand-800">
          <span className="w-[18px] h-[18px] shrink-0 rounded-full border-[2.5px] border-brand-200 border-t-brand-700 animate-spin" aria-hidden="true" />
          <span>
            <span className="block text-[15px] font-bold">
              {waiting > 0 ? `Planning day ${plan.days.length + 1} of ${totalDays}` : 'Adding the last tips'}
            </span>
            {plan.days.length > 0 && <span className="block text-[13px] text-muted">You can start reading while it writes.</span>}
          </span>
        </div>
      )}

      {!isStreaming && plan.days.length > 1 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setOpen(new Set(allOpen ? [] : plan.days.map((d) => d.day)))}
            className="border-none bg-transparent text-brand-700 text-[13px] font-semibold cursor-pointer min-h-[44px] px-1"
          >
            {allOpen ? 'Collapse all days' : 'Expand all days'}
          </button>
        </div>
      )}

      {dayError && (
        <div role="alert" className="px-3.5 py-2.5 mb-3 rounded-lg bg-red-100 text-red-900 text-[13px] border border-red-200">{dayError}</div>
      )}

      <div className="flex flex-col gap-2">
        {plan.days.map((day) => (
          <DayFold
            key={day.day}
            day={day}
            currency={plan.currency}
            open={open.has(day.day)}
            onToggle={() => toggle(day.day)}
            onRegenerate={onRegenerateDay && !isStreaming ? () => onRegenerateDay(day.day) : undefined}
            regenerating={regeneratingDay === day.day}
            busy={regeneratingDay !== null}
            editor={isStreaming ? undefined : editor?.forDay(day)}
            {...star}
          />
        ))}
        {Array.from({ length: Math.min(waiting, 2) }, (_, i) => (
          <div key={`waiting-${i}`} aria-hidden="true" className="rounded-2xl border border-sand-200 bg-white px-3.5 py-4">
            <span className="block h-3.5 w-36 rounded-md bg-sand-100 animate-pulse" />
            <span className="block h-2.5 w-24 mt-2 rounded-md bg-sand-100 animate-pulse" />
          </div>
        ))}
      </div>

      {!isStreaming && hasTips(plan) && <div className="mt-4"><TripTips plan={plan} /></div>}
    </div>
  );
}

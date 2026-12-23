import { Crown, Sparkle } from '@phosphor-icons/react';
import type { PlannerAllowance } from '../../../api/lib/plannerAllowance';
import type { Planner } from '../../../api/lib/tripPlan';

/** Says which planner writes, or wrote, a trip. */
export function PlannerBadge({ planner, className = '' }: { planner: Planner; className?: string }) {
  const premium = planner === 'premium';
  const Icon = premium ? Crown : Sparkle;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
        premium ? 'bg-dusk-700 text-white' : 'bg-sand-100 text-ink border border-sand-200'
      } ${className}`}
    >
      <Icon size={14} weight="fill" className={premium ? 'text-peach' : 'text-brand-700'} aria-hidden="true" />
      {premium ? 'Premium Planner' : 'Standard planner'}
    </span>
  );
}

const trips = (n: number) => `${n} ${n === 1 ? 'trip' : 'trips'}`;

function statusText({ member, next, premiumLeft, standardLeft, resetsOn }: PlannerAllowance): { title: string; more: string } {
  const reset = new Date(`${resetsOn}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  if (!next) return { title: 'No trips left this month', more: `You can plan new ones from ${reset}.` };
  if (member) return { title: `${trips(premiumLeft)} left this month`, more: 'Every trip is written by our best planner.' };
  if (next === 'premium') {
    return { title: `${trips(premiumLeft)} left on our best planner`, more: `These are your first trips. After that, you get ${trips(standardLeft)} a month on the standard planner.` };
  }
  return { title: `${trips(standardLeft)} left this month`, more: `Your count starts again on ${reset}.` };
}

/** Which planner writes your next trip, and how many trips you have left. */
export function PlannerStatus({ allowance, className = '' }: { allowance: PlannerAllowance; className?: string }) {
  const planner = allowance.next ?? (allowance.member ? 'premium' : 'standard');
  const { title, more } = statusText(allowance);
  return (
    <section
      aria-label="Your planner"
      className={`rounded-2xl border px-3.5 py-3 ${planner === 'premium' ? 'border-dusk-300 bg-brand-50' : 'border-sand-200 bg-sand-50'} ${className}`}
    >
      <PlannerBadge planner={planner} />
      <p className="m-0 mt-2 text-[15px] font-semibold text-ink">{title}</p>
      <p className="m-0 mt-0.5 text-[13px] text-muted">{more}</p>
    </section>
  );
}

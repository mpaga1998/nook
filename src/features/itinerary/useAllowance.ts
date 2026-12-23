import { useEffect, useState } from 'react';
import type { PlannerAllowance } from '../../../api/lib/plannerAllowance';
import { fetchAllowance } from './itineraryApi';

/**
 * What you can still plan, or null while it's unknown. Guests and people who
 * are offline see nothing about it. A new `refresh` value counts again.
 */
export function useAllowance(active: boolean, refresh: number): PlannerAllowance | null {
  const [allowance, setAllowance] = useState<PlannerAllowance | null>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    fetchAllowance()
      .then((a) => { if (!cancelled) setAllowance(a); })
      .catch(() => { if (!cancelled) setAllowance(null); });
    return () => { cancelled = true; };
  }, [active, refresh]);
  return allowance;
}

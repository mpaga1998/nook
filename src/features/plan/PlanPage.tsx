import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Sparkle } from "@phosphor-icons/react";
import { Button, PageHeader } from "../../components/ui";
import { FeatureErrorBoundary } from "../../components/FeatureErrorBoundary";
import { PlannerStatus } from "../itinerary/PlannerStatus";
import { TRIP_SAVED_EVENT } from "../itinerary/hooks/useItineraryDraft";
import { useAllowance } from "../itinerary/useAllowance";
import { SavedItinerariesTab } from "../profile/tabs/SavedItinerariesTab";

const ItineraryModal = lazy(() =>
  import("../itinerary/ItineraryModal").then((m) => ({ default: m.ItineraryModal })),
);

/** Router state for /plan: open the planner straight away, optionally with places. */
export type PlanRouteState = { openPlanner?: boolean; attractions?: string[] };

/** The Plan tab: start a new trip, and the trips you already saved. */
export function PlanPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const state = (location.state as PlanRouteState | null) ?? null;
  const [plannerOpen, setPlannerOpen] = useState(!!state?.openPlanner);
  const [attractions] = useState(state?.attractions);
  // Bumped when the planner closes so a trip saved there shows up in the list.
  const [listKey, setListKey] = useState(0);
  const allowance = useAllowance(true, listKey);
  // A trip that was still being written when the planner closed.
  useEffect(() => {
    const refresh = () => setListKey((k) => k + 1);
    window.addEventListener(TRIP_SAVED_EVENT, refresh);
    return () => window.removeEventListener(TRIP_SAVED_EVENT, refresh);
  }, []);

  return (
    <div className="min-h-full bg-lace text-ink">
      <PageHeader title="Plan a trip" />
      <div className="max-w-2xl mx-auto px-4 pt-4 pb-8 flex flex-col gap-2">
        <section className="bg-surface rounded-card shadow-card p-5 flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
              <Sparkle size={24} weight="fill" aria-hidden="true" />
            </span>
            <h2 className="m-0 font-display text-xl">Where are you going?</h2>
          </div>
          <p className="m-0 text-sm text-muted">
            Tell nook where and for how long. The plan is built from corners other travelers pinned.
          </p>
          {allowance && <PlannerStatus allowance={allowance} />}
          <Button size="lg" disabled={allowance?.next === null} className="!rounded-full self-start" onClick={() => setPlannerOpen(true)}>
            Start a new plan
          </Button>
        </section>

        <SavedItinerariesTab key={listKey} />
      </div>

      {plannerOpen && (
        <FeatureErrorBoundary featureName="Itinerary">
          <Suspense fallback={null}>
            <ItineraryModal
              open
              initialAttractions={attractions}
              onClose={() => {
                setPlannerOpen(false);
                setListKey((k) => k + 1);
                // Drop the one-off router state so a reload doesn't reopen the planner.
                if (state) navigate(location.pathname, { replace: true, state: null });
              }}
            />
          </Suspense>
        </FeatureErrorBoundary>
      )}
    </div>
  );
}

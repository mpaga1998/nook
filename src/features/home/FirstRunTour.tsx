import { useState, type ReactNode } from "react";
import { MapTrifold, Sparkle, Star } from "@phosphor-icons/react";
import { markTourDone } from "./tour";

type Step = { icon: ReactNode; title: string; body: string; cta: string };

const STEPS: Step[] = [
  {
    icon: <MapTrifold size={20} aria-hidden="true" />,
    title: "Browse the map",
    body: "Every pin is a corner a traveler actually went to. Tap one for tips, photos and how to get there.",
    cta: "Start exploring",
  },
  {
    icon: <Star size={20} aria-hidden="true" />,
    title: "Save what you like",
    body: "Star pins to keep them on My Map, or import a screenshot of a TikTok or Instagram post to pull the place in.",
    cta: "Next",
  },
  {
    icon: <Sparkle size={20} aria-hidden="true" />,
    title: "Plan a trip",
    body: "Tell nook where and how long. The plan uses the corners other travelers pinned.",
    cta: "Plan a trip",
  },
];

/**
 * First-run tour on home: three short cards for the map, saving and the
 * planner. Steps 1 and 3 jump straight into the feature; Skip ends it.
 */
export function FirstRunTour({
  onOpenMap,
  onPlanTrip,
  onDone,
}: {
  onOpenMap: () => void;
  onPlanTrip: () => void;
  onDone: () => void;
}) {
  const [step, setStep] = useState(0);
  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  function finish(action?: () => void) {
    markTourDone();
    onDone();
    action?.();
  }

  return (
    <section
      aria-label="Getting started"
      className="w-full max-w-[380px] bg-white border border-dusk/10 rounded-2xl shadow-card p-4 flex flex-col gap-2"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-dusk">
          Getting started · {step + 1} of {STEPS.length}
        </span>
        <button
          type="button"
          onClick={() => finish()}
          className="bg-transparent border-0 p-0 text-xs font-semibold text-dusk underline underline-offset-2 cursor-pointer"
        >
          Skip
        </button>
      </div>
      <h2 className="m-0 text-base font-bold text-dusk">
        <span className="mr-1.5 inline-flex align-[-3px] text-brand-700">{s.icon}</span>
        {s.title}
      </h2>
      <p className="m-0 text-sm text-dusk/80 leading-snug">{s.body}</p>
      <div className="flex items-center justify-between mt-1">
        <div className="flex gap-1.5" aria-hidden="true">
          {STEPS.map((_, i) => (
            <span key={i} className={`w-2 h-2 rounded-full ${i === step ? "bg-brand-700" : "bg-dusk/20"}`} />
          ))}
        </div>
        <div className="flex gap-2">
          {step === 0 && (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-3.5 py-1.5 rounded-xl border border-dusk/15 bg-white text-dusk text-sm font-semibold cursor-pointer"
            >
              Next
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (step === 0) finish(onOpenMap);
              else if (last) finish(onPlanTrip);
              else setStep(step + 1);
            }}
            className="px-3.5 py-1.5 rounded-xl bg-brand-700 text-white text-sm font-semibold cursor-pointer active:scale-[0.98] transition-transform"
          >
            {s.cta}
          </button>
        </div>
      </div>
    </section>
  );
}

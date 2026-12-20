import type { TripList } from "./tripListsApi";
import { PencilSimple, Sparkle, Trash } from "@phosphor-icons/react";

type Props = {
  lists: ReadonlyArray<TripList>;
  /** How many saved places each list holds, by list id. */
  counts: ReadonlyMap<string, number>;
  totalCount: number;
  selectedListId: string | null;
  onSelect: (listId: string | null) => void;
  onCreate: () => void;
  onRename: (list: TripList) => void;
  onDelete: (list: TripList) => void;
  onPlanTrip: (list: TripList) => void;
};

const chip =
  "shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full border text-[13px] font-semibold cursor-pointer whitespace-nowrap min-h-[34px] shadow-[0_2px_8px_rgba(0,0,0,0.08)]";

/**
 * Batch 10: My Map's trip lists ("Lisbon, March"). Picking a list shows only
 * its places on the map and offers to plan a trip from them.
 */
export function TripListBar({
  lists,
  counts,
  totalCount,
  selectedListId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  onPlanTrip,
}: Props) {
  const selected = lists.find((l) => l.id === selectedListId) ?? null;
  const selectedCount = selected ? counts.get(selected.id) ?? 0 : 0;

  const pill = (active: boolean) =>
    `${chip} ${active ? "bg-brand-700 border-brand-700 text-white" : "bg-white border-black/[0.12] text-ink"}`;

  return (
    <div className="absolute top-3 left-3 right-16 z-10 flex flex-col gap-2 pointer-events-none">
      <div
        role="group"
        aria-label="Trip lists"
        className="flex gap-2 overflow-x-auto pb-1 pointer-events-auto [scrollbar-width:none]"
      >
        <button type="button" aria-pressed={selectedListId === null} onClick={() => onSelect(null)} className={pill(selectedListId === null)}>
          All · {totalCount}
        </button>
        {lists.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={l.id === selectedListId}
            onClick={() => onSelect(l.id === selectedListId ? null : l.id)}
            className={pill(l.id === selectedListId)}
          >
            {l.name} · {counts.get(l.id) ?? 0}
          </button>
        ))}
        <button type="button" onClick={onCreate} className={`${chip} bg-white/95 border-dashed border-black/[0.25] text-sand-700`}>
          ＋ New list
        </button>
      </div>

      {selected && (
        <div className="flex gap-2 flex-wrap pointer-events-auto">
          <button
            type="button"
            onClick={() => onPlanTrip(selected)}
            disabled={selectedCount === 0}
            aria-label={`Plan a trip from ${selected.name}`}
            className={`${chip} bg-white border-brand text-ink disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            <Sparkle size={14} aria-hidden="true" /> Plan a trip
          </button>
          <button type="button" onClick={() => onRename(selected)} className={pill(false)} aria-label={`Rename ${selected.name}`}>
            <PencilSimple size={14} aria-hidden="true" /> Rename
          </button>
          <button type="button" onClick={() => onDelete(selected)} className={pill(false)} aria-label={`Delete ${selected.name}`}>
            <Trash size={14} aria-hidden="true" /> Delete
          </button>
        </div>
      )}

      {selected && selectedCount === 0 && (
        <p className="m-0 self-start px-3 py-2 rounded-xl bg-white/95 text-xs text-sand-700 shadow-[0_2px_8px_rgba(0,0,0,0.08)] pointer-events-auto">
          This list is empty. Open a saved place, or save a pin, and pick “{selected.name}” in its trip list menu.
        </p>
      )}
    </div>
  );
}

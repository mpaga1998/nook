import { useEffect, useId, useState } from 'react';
import { Camera, X } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { Button, CategoryIcon, IconButton, Input, Modal, Select, Textarea } from '../../components/ui';
import { validateImageFile } from '../../lib/imageCompress';
import { PIN_CATEGORIES } from '../pins/categories';
import type { PinCategory } from '../pins/pinTypes';
import type { SavedPlace } from './savedPlacesApi';
import { creditLine, draftFor, publishPlace, PublishRejectedError, type PublishDraft } from './publishPlaces';

const MAX_IMAGES = 5;

type Row = { place: SavedPlace; draft: PublishDraft; selected: boolean; error: string | null };

/**
 * Review step between My Map and the public map: every place starts filled in
 * from what was saved, can be changed on the spot, and one button publishes
 * all the ticked ones. Places that fail stay in the list with the reason.
 */
export function PublishPlaces({
  places,
  startSelected = true,
  onPublished,
  onDone,
  onCancel,
  onBusyChange,
}: {
  places: SavedPlace[];
  /** False when the list is everything on My Map, so nothing goes out by accident. */
  startSelected?: boolean;
  onPublished: (placeId: string, pinId: string) => void;
  /** Every ticked place is public. */
  onDone: (count: number) => void;
  onCancel: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    places.map((place) => ({ place, draft: draftFor(place), selected: startSelected, error: null })),
  );
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [publishedCount, setPublishedCount] = useState(0);

  const patchRow = (id: string, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r) => (r.place.id === id ? { ...r, ...patch } : r)));

  const selected = rows.filter((r) => r.selected);
  const ready = selected.length > 0 && selected.every((r) => r.draft.title.trim());
  const busy = progress !== null;

  const publish = async () => {
    onBusyChange?.(true);
    let done = 0;
    for (const [i, row] of selected.entries()) {
      setProgress({ done: i, total: selected.length });
      patchRow(row.place.id, { error: null });
      try {
        const pinId = await publishPlace(row.place, row.draft);
        done += 1;
        onPublished(row.place.id, pinId);
        setRows((prev) => prev.filter((r) => r.place.id !== row.place.id));
      } catch (e) {
        console.error('publish failed:', e);
        patchRow(row.place.id, {
          error: e instanceof PublishRejectedError ? e.message : "Couldn't publish this one. Try again in a moment.",
        });
      }
    }
    setProgress(null);
    onBusyChange?.(false);
    const total = publishedCount + done;
    setPublishedCount(total);
    if (done === selected.length) onDone(total);
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-sand-600 m-0">
        Everyone on nook will see these. Change anything you like first.
      </p>
      {publishedCount > 0 && !busy && (
        <p role="status" className="text-sm font-semibold text-emerald-700 m-0">
          {publishedCount} published. The rest need another look.
        </p>
      )}
      <ul className="list-none m-0 p-0 flex flex-col gap-2.5">
        {rows.map((row) => (
          <PlaceRow
            key={row.place.id}
            row={row}
            canUntick={rows.length > 1}
            disabled={busy}
            onToggle={() => patchRow(row.place.id, { selected: !row.selected })}
            onChange={(patch) => patchRow(row.place.id, { draft: { ...row.draft, ...patch }, error: null })}
          />
        ))}
      </ul>
      <div className="sticky bottom-0 bg-surface pt-2 pb-1 flex gap-3">
        <Button variant="secondary" size="lg" className="flex-1" onClick={onCancel} disabled={busy}>
          Not now
        </Button>
        <Button size="lg" className="flex-1" onClick={() => void publish()} disabled={busy || !ready}>
          {progress
            ? `Publishing ${progress.done + 1} of ${progress.total}…`
            : selected.length > 1
              ? `Publish ${selected.length} pins`
              : 'Publish pin'}
        </Button>
      </div>
    </div>
  );
}

function PlaceRow({
  row: { place, draft, selected, error },
  canUntick,
  disabled,
  onToggle,
  onChange,
}: {
  row: Row;
  canUntick: boolean;
  disabled: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<PublishDraft>) => void;
}) {
  const id = useId();
  const credit = creditLine(place);

  const addPhotos = (picked: File[]) => {
    const valid = picked.filter((f) => {
      const problem = validateImageFile(f);
      if (problem) toast.error(`${f.name}: ${problem}`);
      return !problem;
    });
    onChange({ images: [...draft.images, ...valid].slice(0, MAX_IMAGES) });
  };

  return (
    <li className={`rounded-xl border p-3 flex flex-col gap-2.5 ${selected ? 'border-brand-300' : 'border-black/[0.12]'}`}>
      {(canUntick || !selected) && (
        <label className="flex items-center gap-2.5 min-h-[32px] cursor-pointer text-sm font-semibold text-ink">
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggle}
            disabled={disabled}
            className="w-5 h-5 shrink-0 accent-brand-700"
          />
          <CategoryIcon category={draft.category} size={16} className="text-brand-700 shrink-0" />
          <span className="min-w-0 truncate">{place.title}</span>
          {place.city && <span className="ml-auto shrink-0 text-xs font-normal text-sand-600">{place.city}</span>}
        </label>
      )}

      {selected && (
        <fieldset disabled={disabled} className="border-none m-0 p-0 min-w-0 grid gap-2.5" aria-label={place.title}>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Input
              aria-label="Name"
              value={draft.title}
              onChange={(e) => onChange({ title: e.target.value })}
              placeholder="Name (required)"
            />
            <Select
              aria-label="Category"
              value={draft.category}
              onChange={(e) => onChange({ category: e.target.value as PinCategory })}
            >
              {PIN_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </Select>
          </div>
          <Textarea
            aria-label="Why go?"
            value={draft.description}
            onChange={(e) => onChange({ description: e.target.value })}
            placeholder="Why go? One line is enough."
            rows={2}
          />
          <div className="flex items-center gap-2 flex-wrap">
            {draft.images.map((file, i) => (
              <Thumb
                key={`${file.name}-${file.lastModified}-${i}`}
                file={file}
                onRemove={() => onChange({ images: draft.images.filter((f) => f !== file) })}
              />
            ))}
            {draft.images.length < MAX_IMAGES && (
              <label
                htmlFor={`${id}-photos`}
                className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-field border border-dashed border-black/[0.25] bg-sand-50 text-sm font-semibold text-sand-800 cursor-pointer hover:bg-sand-100 focus-within:ring-2 focus-within:ring-brand/40"
              >
                <Camera size={18} aria-hidden="true" /> Add photo
                <input
                  id={`${id}-photos`}
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    addPhotos(Array.from(e.target.files ?? []));
                    e.target.value = '';
                  }}
                />
              </label>
            )}
            {credit && <span className="ml-auto text-xs text-sand-600">Credits {credit}</span>}
          </div>
        </fieldset>
      )}
      {error && <p role="alert" className="m-0 text-xs text-red-700">{error}</p>}
    </li>
  );
}

function Thumb({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-sand-100 shrink-0">
      {src && <img src={src} alt={file.name} className="w-full h-full object-cover" />}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${file.name}`}
        className="absolute top-0 right-0 w-6 h-6 !p-0 rounded-full bg-black/60 text-white border-none cursor-pointer flex items-center justify-center"
      >
        <X size={12} weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}

/** PublishPlaces in its own dialog, for My Map and My places. */
export function PublishPlacesModal({
  places,
  startSelected,
  isMobile,
  onPublished,
  onClose,
}: {
  places: SavedPlace[];
  startSelected?: boolean;
  isMobile: boolean;
  onPublished: (placeId: string, pinId: string) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const close = () => { if (!busy) onClose(); };
  return (
    <Modal
      onClose={close}
      label="Make public"
      sheet={isMobile}
      zClassName="z-[1002]"
      panelClassName={isMobile ? 'p-4' : 'w-[min(520px,100%)] max-h-[85vh] overflow-auto p-5'}
    >
      <div className="flex items-center justify-between mb-2">
        <h2 className="m-0 font-display text-xl text-ink">Make public</h2>
        <IconButton label="Close" onClick={close} disabled={busy}>
          <X size={20} aria-hidden="true" />
        </IconButton>
      </div>
      <PublishPlaces
        places={places}
        startSelected={startSelected}
        onPublished={onPublished}
        onBusyChange={setBusy}
        onCancel={onClose}
        onDone={(count) => {
          toast.success(count === 1 ? 'Your pin is on the public map.' : `${count} pins are on the public map.`);
          onClose();
        }}
      />
    </Modal>
  );
}

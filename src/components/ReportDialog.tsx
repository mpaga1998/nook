import { useRef, useState } from "react";
import { useFocusTrap } from "./ui/useFocusTrap";

/**
 * Report form used for pins, comments and profiles. Self-contained (no
 * context providers needed), so it also works inside PinPopup's isolated
 * React tree, which PinLayer mounts with createRoot.
 */
export function ReportDialog({
  onSubmit,
  onCancel,
  title = "Report this pin",
  message = "Tell us what's wrong — this helps keep the map safe for everyone.",
  placeholder = "e.g. Spam, inaccurate location, inappropriate content…",
  requireReason = false,
}: {
  onSubmit: (reason: string) => void | Promise<void>;
  onCancel: () => void;
  title?: string;
  message?: string;
  placeholder?: string;
  /** Disable "Submit report" until a reason is typed. */
  requireReason?: boolean;
}) {
  const [reason, setReason] = useState("");
  // F21: keep Tab inside the report form (Escape is handled on the overlay).
  const formRef = useRef<HTMLFormElement>(null);
  useFocusTrap(formRef);

  const trimmed = reason.trim();
  const blocked = requireReason && trimmed.length === 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    onSubmit(trimmed);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onCancel}
      onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}
      className="fixed inset-0 flex items-center justify-center z-[9999] p-4"
    >
      <form
        ref={formRef}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-[0_18px_48px_rgba(0,0,0,0.22)] max-w-md w-full p-5 flex flex-col gap-3"
      >
        <h3 className="text-lg font-bold text-slate-900 m-0">{title}</h3>
        <p className="text-sm text-slate-600 m-0">{message}</p>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={placeholder}
          aria-label="Reason"
          maxLength={500}
          rows={3}
          className="px-3 py-2 rounded-lg border border-black/[0.18] text-sm text-slate-900 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 resize-none"
        />
        <div className="flex gap-2 justify-end mt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg border border-black/[0.18] bg-white hover:bg-gray-100 text-slate-900 font-semibold text-sm min-h-[40px] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={blocked}
            className="px-4 py-2 rounded-lg bg-peach-700 hover:bg-peach-800 text-white font-semibold text-sm min-h-[40px] cursor-pointer border-none disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Submit report
          </button>
        </div>
      </form>
    </div>
  );
}

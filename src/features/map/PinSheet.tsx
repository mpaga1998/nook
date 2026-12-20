import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "@phosphor-icons/react";
import { IconButton } from "../../components/ui";
import { useIsMobile } from "./hooks/useIsMobile";

/** How far (px) a downward drag on the handle has to go to close the sheet. */
const DRAG_CLOSE_PX = 90;

/**
 * Holds the open pin: a bottom sheet on phones (drag the handle down or tap
 * Close), a panel on the right of the map on wider screens. Escape closes it.
 * It sits over the map, not over the page, so the map stays usable above it.
 */
export function PinSheet({
  label,
  onClose,
  children,
}: {
  /** Accessible name of the sheet (the pin's title). */
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const isMobile = useIsMobile();
  const [dragY, setDragY] = useState(0);
  const dragStart = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <section
      aria-label={label}
      onClick={stop}
      onMouseDown={stop}
      onTouchStart={stop}
      onWheel={stop}
      style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
      className={
        isMobile
          ? "pin-sheet-up absolute inset-x-0 bottom-0 z-40 max-h-[72%] flex flex-col bg-surface text-ink rounded-t-[20px] shadow-[0_-8px_30px_rgba(0,0,0,0.18)]"
          : "pin-sheet-in absolute top-3 right-3 bottom-3 z-40 w-[400px] max-w-[calc(100%-24px)] flex flex-col bg-surface text-ink rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.2)]"
      }
    >
      <div
        className={`relative shrink-0 h-11 flex items-center justify-center ${isMobile ? "touch-none cursor-grab" : ""}`}
        onPointerDown={(e) => {
          if (!isMobile || (e.target as HTMLElement).closest("button")) return;
          dragStart.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (dragStart.current === null) return;
          setDragY(Math.max(0, e.clientY - dragStart.current));
        }}
        onPointerUp={() => {
          if (dragStart.current === null) return;
          dragStart.current = null;
          if (dragY > DRAG_CLOSE_PX) onClose();
          setDragY(0);
        }}
        onPointerCancel={() => {
          dragStart.current = null;
          setDragY(0);
        }}
      >
        {isMobile && <span className="w-10 h-1.5 rounded-full bg-sand-300" aria-hidden="true" />}
        <IconButton label="Close" className="!absolute right-1 top-0" onClick={onClose}>
          <X size={20} weight="bold" aria-hidden="true" />
        </IconButton>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{children}</div>
    </section>
  );
}

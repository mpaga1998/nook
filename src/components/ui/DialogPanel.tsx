import { useRef, type ReactNode } from 'react';
import { useFocusTrap } from './useFocusTrap';

/**
 * F21: the white panel of a hand-rolled dialog (the backdrop stays with the
 * caller). Adds role="dialog", Escape-to-close, a Tab focus trap and focus
 * restore. Prefer <Modal> for new dialogs.
 */
export function DialogPanel({
  onClose,
  labelledBy,
  className,
  children,
}: {
  onClose: () => void;
  labelledBy: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      tabIndex={-1}
      className={className}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

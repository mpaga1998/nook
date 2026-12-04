import type { ReactNode } from 'react';

/**
 * Labeled input wrapper used throughout ProfileInfoTab. A <label> wraps the
 * control so screen readers announce the field name (F21).
 */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-xs opacity-80">{label}</span>
      {children}
    </label>
  );
}

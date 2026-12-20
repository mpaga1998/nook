import type { ButtonHTMLAttributes, ReactNode } from 'react';

/**
 * Round icon-only button (44px touch target). Always pass `label`: it becomes
 * the accessible name and the tooltip.
 */
export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string;
  children: ReactNode;
  variant?: 'plain' | 'surface' | 'primary';
}

const VARIANT = {
  plain: 'bg-transparent hover:bg-dusk/[0.08] text-ink border-none',
  surface: 'bg-surface hover:bg-sand-50 text-ink border border-black/[0.08] shadow-card',
  primary: 'bg-brand-700 hover:bg-brand-800 text-white border-none',
} as const;

export function IconButton({ label, children, variant = 'plain', className = '', type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`w-11 h-11 !p-0 shrink-0 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

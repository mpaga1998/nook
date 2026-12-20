import type { ReactNode } from 'react';
import { ArrowLeft } from '@phosphor-icons/react';
import { IconButton } from './IconButton';
import { Wordmark } from './LogoMark';

/**
 * The one top bar for full-screen pages: back button, title (or the nook
 * wordmark when there is no title) and an optional right-hand slot.
 */
export interface PageHeaderProps {
  onBack?: () => void;
  title?: ReactNode;
  /** Small line under the title (dates, place). */
  subtitle?: ReactNode;
  right?: ReactNode;
  /** Default true: sticks to the top while the page scrolls. */
  sticky?: boolean;
  className?: string;
}

export function PageHeader({ onBack, title, subtitle, right, sticky = true, className = '' }: PageHeaderProps) {
  return (
    <header
      className={`${sticky ? 'sticky top-0 z-10' : ''} flex items-center gap-2 px-2 sm:px-4 py-2 min-h-[60px] bg-surface/95 backdrop-blur border-b border-black/[0.06] text-ink ${className}`}
    >
      {onBack ? (
        <IconButton label="Back" onClick={onBack}>
          <ArrowLeft size={22} weight="bold" />
        </IconButton>
      ) : (
        <span className="w-2" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        {title ? (
          <>
            <h1 className="m-0 font-display text-xl leading-tight truncate">{title}</h1>
            {subtitle && <p className="m-0 text-xs text-muted truncate">{subtitle}</p>}
          </>
        ) : (
          <Wordmark />
        )}
      </div>
      {right && <div className="flex items-center gap-1 shrink-0">{right}</div>}
    </header>
  );
}

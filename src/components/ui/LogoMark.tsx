import { LOGO_PATHS, LOGO_VIEWBOX } from '../../theme/logo';

/** The nook pin mark, in the current text colour (brand teal by default). */
export function LogoMark({ className = 'h-6 w-auto text-brand' }: { className?: string }) {
  return (
    <svg viewBox={LOGO_VIEWBOX} className={className} aria-hidden="true" focusable="false">
      {LOGO_PATHS.map((d) => (
        <path key={d.slice(0, 12)} fill="currentColor" d={d} />
      ))}
    </svg>
  );
}

/** Logo mark + "nook" wordmark, for headers. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 font-bold text-lg tracking-tight text-brand-700 ${className}`}>
      <LogoMark className="h-6 w-auto text-brand" />
      nook
    </span>
  );
}

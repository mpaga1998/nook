/**
 * F20: shown instead of an empty state when a list failed to load, so a
 * network error never reads as "you have nothing here".
 */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="bg-white rounded-2xl border border-black/[0.08] p-8 text-center">
      <div className="text-4xl mb-3" aria-hidden="true">📡</div>
      <h2 className="text-lg font-bold mb-2">Couldn&apos;t load this</h2>
      <p className="text-sm text-gray-600 mb-5 max-w-sm mx-auto">
        Check your connection and try again. ({message})
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="px-5 py-2 rounded-full bg-brand-700 text-white text-sm font-semibold hover:bg-brand-800"
      >
        Try again
      </button>
    </div>
  );
}

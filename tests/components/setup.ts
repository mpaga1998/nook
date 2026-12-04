// Component-test setup (F26). Harmless for the Node unit tests: jest-dom only
// extends expect, and cleanup only runs when a DOM exists.
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

afterEach(async () => {
  if (typeof document === 'undefined') return;
  const { cleanup } = await import('@testing-library/react');
  cleanup();
});

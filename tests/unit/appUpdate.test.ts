import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let events: Record<string, () => void>;
const update = vi.fn(async () => {});

async function start(controller: object | null) {
  vi.resetModules();
  events = {};
  vi.stubGlobal('navigator', { serviceWorker: {
    controller, getRegistration: async () => ({ update }),
    addEventListener: (name: string, fn: () => void) => { events[name] = fn; },
  } });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: (name: string, fn: () => void) => { events[name] = fn; } });
  const app = await import('../../src/lib/appUpdate');
  app.watchForUpdates();
  return app;
}

beforeEach(() => { vi.useFakeTimers(); update.mockClear(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('app updates', () => {
  it('reports a new version once', async () => {
    const app = await start({});
    expect(app.takeUpdate()).toBe(false);
    events.controllerchange();
    expect(app.takeUpdate()).toBe(true);
    expect(app.takeUpdate()).toBe(false);
  });

  it('is not misled by the first install', async () => {
    const app = await start(null);
    events.controllerchange();
    expect(app.takeUpdate()).toBe(false);
    events.controllerchange();
    expect(app.takeUpdate()).toBe(true);
  });

  it('looks for a new version when the app comes back, at most every 10 minutes', async () => {
    await start({});
    events.visibilitychange();
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    events.visibilitychange();
    events.visibilitychange();
    await vi.advanceTimersByTimeAsync(0);
    expect(update).toHaveBeenCalledTimes(1);
  });
});

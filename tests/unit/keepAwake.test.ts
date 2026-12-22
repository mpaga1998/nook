import { describe, it, expect, vi, beforeEach } from 'vitest';
import vercelConfig from '../../vercel.json';

const state = vi.hoisted(() => ({ read: [] as string[], failOn: null as string | null }));

vi.mock('../../api/lib/supabaseServer.js', () => ({
  initSupabase: () => ({
    from: (table: string) => ({
      select: () => ({
        limit: async () => {
          state.read.push(table);
          return { data: [], error: table === state.failOn ? { message: 'fetch failed' } : null };
        },
      }),
    }),
  }),
}));
vi.mock('../../api/lib/sentryServer.js', () => ({ captureApiError: vi.fn(), flushApiErrors: vi.fn(async () => {}) }));

import { POST } from '../../api/schedules/keep-awake';
import { captureApiError, flushApiErrors } from '../../api/lib/sentryServer.js';

const NAME = 'keep-database-awake';

function scheduledRun(): Request {
  return new Request('https://nook.test/api/schedules/keep-awake', {
    method: 'POST',
    headers: {
      'ce-specversion': '1.0',
      'ce-type': 'com.vercel.schedule.v1beta',
      'ce-source': `/schedule/default/${NAME}`,
      'ce-id': 'exec_1',
      'ce-vssscheduleid': 'sch_1',
      'ce-vssschedulename': NAME,
      'ce-vssnamespace': 'default',
      'ce-vssscheduledat': '2026-12-22T06:00:00.000Z',
      'ce-vssschedulesource': 'static',
      'ce-vssexpression': vercelConfig.schedules[NAME].schedule,
    },
  });
}

describe('keep-database-awake schedule', () => {
  beforeEach(() => {
    state.read = [];
    state.failOn = null;
    vi.clearAllMocks();
  });

  it('reads from the database on a scheduled run', async () => {
    const res = await POST(scheduledRun());
    expect(res.status).toBe(200);
    expect(state.read).toEqual(['pins', 'profiles', 'itineraries']);
    expect(captureApiError).not.toHaveBeenCalled();
  });

  it('reports a failed read and marks the run as failed', async () => {
    state.failOn = 'pins';
    const failed = await POST(scheduledRun()).then((r) => r.status >= 500, () => true);
    expect(failed).toBe(true);
    expect(captureApiError).toHaveBeenCalledOnce();
    expect(flushApiErrors).toHaveBeenCalledOnce();
  });

  it('ignores requests that are not schedule runs', async () => {
    const res = await POST(new Request('https://nook.test/', { method: 'POST' }));
    expect(res.status).toBe(400);
    expect(state.read).toEqual([]);
  });
});

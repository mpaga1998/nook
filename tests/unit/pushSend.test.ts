import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

// Batch 11: /api/push/send against a fake Supabase and a fake web-push.

const NID = '22222222-2222-4222-8222-222222222222';

const state = vi.hoisted(() => ({
  notification: null as Record<string, unknown> | null,
  settings: null as Record<string, unknown> | null,
  devices: [] as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>,
  deleted: [] as string[],
  sent: [] as Array<{ endpoint: string; payload: string }>,
  failWith: {} as Record<string, number>,
}));

vi.mock('../../api/lib/supabaseServer.js', () => ({
  initSupabase: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({
          data: table === 'notifications' ? state.notification : table === 'notification_settings' ? state.settings : null,
          error: null,
        }),
        then: (resolve: (v: unknown) => void) => resolve({ data: table === 'push_subscriptions' ? state.devices : [], error: null }),
        delete: () => ({
          in: async (_c: string, ids: string[]) => { state.deleted.push(...ids); return { error: null }; },
        }),
      };
      return q;
    },
  }),
}));
vi.mock('web-push', () => ({
  default: {
    setVapidDetails: vi.fn(),
    sendNotification: vi.fn(async (sub: { endpoint: string }, payload: string) => {
      const code = state.failWith[sub.endpoint];
      if (code) throw Object.assign(new Error('push failed'), { statusCode: code });
      state.sent.push({ endpoint: sub.endpoint, payload });
      return {};
    }),
  },
}));
vi.mock('../../api/lib/sentryServer.js', () => ({ captureApiError: vi.fn() }));

import handler from '../../api/push/send';

function call(body: unknown, secret = 'shh') {
  const res = { statusCode: 0, body: undefined as unknown } as { statusCode: number; body: unknown };
  const r = {
    status(code: number) { res.statusCode = code; return r; },
    json(b: unknown) { res.body = b; return r; },
    end() { return r; },
  };
  const req = { method: 'POST', headers: { 'x-push-secret': secret }, body } as unknown as VercelRequest;
  return handler(req, r as unknown as VercelResponse).then(() => res);
}

describe('/api/push/send', () => {
  beforeEach(() => {
    process.env.PUSH_WEBHOOK_SECRET = 'shh';
    process.env.VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_PRIVATE_KEY = 'priv';
    process.env.VAPID_SUBJECT = 'mailto:test@example.com';
    state.notification = { id: NID, kind: 'like', recipient_id: 'u2', pin_id: 'p1', actor: { username: 'ana', handle: 'ana' }, pin: { title: 'LX Factory' } };
    state.settings = null;
    state.devices = [
      { id: 'd1', endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' },
      { id: 'd2', endpoint: 'https://push.example.com/gone', p256dh: 'k', auth: 'a' },
    ];
    state.deleted = [];
    state.sent = [];
    state.failWith = { 'https://push.example.com/gone': 410 };
  });

  it('refuses calls without the shared secret', async () => {
    expect((await call({ notification_id: NID }, 'wrong')).statusCode).toBe(401);
    expect(state.sent).toHaveLength(0);
  });

  it('sends to every device and forgets the ones that are gone', async () => {
    const res = await call({ notification_id: NID });
    expect(res.statusCode).toBe(200);
    expect(state.sent).toHaveLength(1);
    expect(JSON.parse(state.sent[0].payload)).toMatchObject({ body: '@ana liked LX Factory', url: '/map?pin=p1' });
    expect(state.deleted).toEqual(['d2']);
  });

  it('respects a turned-off kind', async () => {
    state.settings = { push_like: false, push_bookmark: true, push_comment: true, push_follow: true };
    await call({ notification_id: NID });
    expect(state.sent).toHaveLength(0);
  });

  it('does nothing until VAPID keys are set', async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    const res = await call({ notification_id: NID });
    expect(res.statusCode).toBe(200);
    expect(state.sent).toHaveLength(0);
  });
});

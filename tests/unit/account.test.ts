import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

// F11: /api/account/delete and /api/account/export against a fake Supabase.

const UID = '11111111-1111-1111-1111-111111111111';

const fake = vi.hoisted(() => {
  const state = {
    tables: {} as Record<string, Record<string, unknown>[]>,
    files: {} as Record<string, string[]>, // bucket -> paths
    removeError: null as string | null,
    deleteUserError: null as string | null,
    deletedUsers: [] as string[],
    calls: [] as string[],
  };

  function query(table: string) {
    let rows = () => state.tables[table] ?? [];
    let op: 'select' | 'delete' = 'select';
    const q: Record<string, unknown> = {
      select: () => q,
      delete: () => { op = 'delete'; return q; },
      eq: (col: string, val: unknown) => {
        const prev = rows;
        rows = () => prev().filter((r) => r[col] === val);
        if (op === 'delete') {
          state.calls.push(`delete ${table}`);
          const keep = (state.tables[table] ?? []).filter((r) => r[col] !== val);
          state.tables[table] = keep;
          return Promise.resolve({ error: null });
        }
        return q;
      },
      in: (col: string, vals: unknown[]) => {
        const prev = rows;
        rows = () => prev().filter((r) => vals.includes(r[col]));
        return q;
      },
      range: (from: number, to: number) =>
        Promise.resolve({ data: rows().slice(from, to + 1), error: null }),
      lte: () => q,
      gte: () => q,
      order: () => Promise.resolve({ data: [], error: null }),
      insert: () => Promise.resolve({ error: null }),
    };
    return q;
  }

  const client = {
    from: (t: string) => query(t),
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string, opts: { search?: string; offset?: number }) => {
          if ((opts.offset ?? 0) > 0) return { data: [], error: null };
          const all = state.files[bucket] ?? [];
          const items = prefix
            ? all.filter((p) => p.startsWith(`${prefix}/`)).map((p) => p.slice(prefix.length + 1))
            : all.filter((p) => !p.includes('/') && p.includes(opts.search ?? ''));
          return { data: items.map((name) => ({ id: `id-${name}`, name })), error: null };
        },
        remove: async (paths: string[]) => {
          state.calls.push(`remove ${bucket}`);
          if (state.removeError) return { data: null, error: { message: state.removeError } };
          state.files[bucket] = (state.files[bucket] ?? []).filter((p) => !paths.includes(p));
          return { data: [], error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn/${bucket}/${path}` } }),
      }),
    },
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          state.calls.push('deleteUser');
          if (state.deleteUserError) return { error: { message: state.deleteUserError } };
          state.deletedUsers.push(id);
          return { error: null };
        },
        getUserById: async (id: string) => ({
          data: { user: { id, email: 'me@example.com', created_at: '2026-01-01T00:00:00Z' } },
        }),
      },
    },
  };

  return { state, client };
});

vi.mock('../../api/lib/supabaseServer.js', () => ({ initSupabase: () => fake.client }));
vi.mock('../../api/lib/requireAuth.js', () => ({ requireAuth: async () => ({ id: UID }) }));
vi.mock('../../api/lib/sentryServer.js', () => ({ captureApiError: vi.fn() }));
vi.mock('../../api/lib/rateLimit.js', () => ({
  enforceRateLimit: async () => true,
  ACCOUNT_EXPORT_RATE_LIMIT: {},
}));

import deleteHandler from '../../api/account/delete.js';
import exportHandler from '../../api/account/export.js';

function req(method: string, body?: unknown): VercelRequest {
  return { method, headers: { authorization: 'Bearer t' }, body } as unknown as VercelRequest;
}

function res() {
  const r = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(k: string, v: string) { r.headers[k.toLowerCase()] = v; return r; },
    status(c: number) { r.statusCode = c; return r; },
    json(b: unknown) { r.body = b; return r; },
    send(b: unknown) { r.body = b; return r; },
    end() { return r; },
  };
  return r;
}

beforeEach(() => {
  fake.state.tables = {
    profiles: [{ id: UID, username: 'me', dob: '1998-01-01' }, { id: 'other', username: 'them' }],
    pins: [{ id: 'p1', created_by: UID }, { id: 'p2', created_by: 'other' }],
    pin_likes: [{ pin_id: 'p2', user_id: UID }, { pin_id: 'p1', user_id: 'other' }],
    itineraries: [{ id: 'i1', user_id: UID }],
    itinerary_places: [{ id: 'ip1', itinerary_id: 'i1' }, { id: 'ip2', itinerary_id: 'i9' }],
    follows: [{ follower_id: UID, followee_id: 'other' }],
  };
  fake.state.files = {
    'pin-images': [`${UID}/1.jpg`, `${UID}/2.jpg`, 'other/3.jpg'],
    avatars: [`${UID}.png`, 'other.png', `x${UID}.png`],
  };
  fake.state.removeError = null;
  fake.state.deleteUserError = null;
  fake.state.deletedUsers = [];
  fake.state.calls = [];
});

describe('POST /api/account/delete', () => {
  it('refuses without the confirmation string', async () => {
    const r = res();
    await deleteHandler(req('POST', {}), r as unknown as VercelResponse);
    expect(r.statusCode).toBe(400);
    expect(fake.state.deletedUsers).toEqual([]);
  });

  it('deletes legacy likes and the auth user, then only the user\'s files', async () => {
    const r = res();
    await deleteHandler(req('POST', { confirm: 'DELETE' }), r as unknown as VercelResponse);
    expect(r.statusCode).toBe(200);
    expect(fake.state.files['pin-images']).toEqual(['other/3.jpg']);
    expect(fake.state.files.avatars).toEqual(['other.png', `x${UID}.png`]);
    expect(fake.state.tables.pin_likes).toEqual([{ pin_id: 'p1', user_id: 'other' }]);
    expect(fake.state.deletedUsers).toEqual([UID]);
    expect(fake.state.calls).toEqual(['delete pin_likes', 'deleteUser', 'remove pin-images', 'remove avatars']);
  });

  it('keeps every file if the auth delete fails (it rolls back)', async () => {
    fake.state.deleteUserError = 'Database error deleting user';
    const r = res();
    await deleteHandler(req('POST', { confirm: 'DELETE' }), r as unknown as VercelResponse);
    expect(r.statusCode).toBe(500);
    expect(fake.state.files['pin-images']).toHaveLength(3);
    expect(fake.state.files.avatars).toHaveLength(3);
    expect(fake.state.calls).not.toContain('remove pin-images');
  });

  it('still reports success if Storage cleanup fails after the account is gone', async () => {
    fake.state.removeError = 'boom';
    const r = res();
    await deleteHandler(req('POST', { confirm: 'DELETE' }), r as unknown as VercelResponse);
    expect(r.statusCode).toBe(200);
    expect(fake.state.deletedUsers).toEqual([UID]);
  });
});

describe('GET /api/account/export', () => {
  it('returns only the caller\'s rows and files as a JSON attachment', async () => {
    const r = res();
    await exportHandler(req('GET'), r as unknown as VercelResponse);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-disposition']).toMatch(/attachment; filename="nook-data-/);
    const out = JSON.parse(r.body as string);
    expect(out.account).toMatchObject({ id: UID, email: 'me@example.com' });
    expect(out.profile).toMatchObject({ id: UID, dob: '1998-01-01' });
    expect(out.pins).toEqual([{ id: 'p1', created_by: UID }]);
    expect(out.legacy_likes).toEqual([{ pin_id: 'p2', user_id: UID }]);
    expect(out.following).toHaveLength(1);
    expect(out.followers).toHaveLength(0);
    expect(out.itinerary_places).toEqual([{ id: 'ip1', itinerary_id: 'i1' }]);
    expect(out.files.map((f: { path: string }) => f.path).sort()).toEqual(
      [`${UID}.png`, `${UID}/1.jpg`, `${UID}/2.jpg`].sort()
    );
  });

  it('rejects non-GET', async () => {
    const r = res();
    await exportHandler(req('POST'), r as unknown as VercelResponse);
    expect(r.statusCode).toBe(405);
  });
});

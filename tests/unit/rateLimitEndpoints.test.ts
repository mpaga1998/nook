import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

// F8: /api/itinerary/extract and /api/moderate must return 429 once a user
// is over their limit, before doing any OpenAI or Mapbox work.

const USER_ID = '00000000-0000-0000-0000-000000000001';

// In-memory stand-in for the rate_limits table.
type Row = { user_id: string; bucket: string; created_at: string };
const store = vi.hoisted(() => ({ rows: [] as { user_id: string; bucket: string; created_at: string }[] }));

function rateLimitsQuery() {
  const filters: Record<string, string> = {};
  let since = '';
  const q = {
    select: () => q,
    eq: (col: string, val: string) => { filters[col] = val; return q; },
    gte: (_col: string, val: string) => { since = val; return q; },
    order: async () => ({
      data: store.rows
        .filter((r: Row) => r.user_id === filters.user_id && r.bucket === filters.bucket && r.created_at >= since)
        .sort((a: Row, b: Row) => a.created_at.localeCompare(b.created_at)),
      error: null,
    }),
    insert: async (row: { user_id: string; bucket: string }) => {
      store.rows.push({ ...row, created_at: new Date().toISOString() });
      return { error: null };
    },
  };
  return q;
}

vi.mock('../../api/lib/supabaseServer.js', () => ({
  initSupabase: () => ({
    from: (table: string) => {
      if (table !== 'rate_limits') throw new Error(`unexpected table ${table}`);
      return rateLimitsQuery();
    },
  }),
}));

vi.mock('../../api/lib/requireAuth.js', () => ({
  requireAuth: async () => ({ id: USER_ID }),
}));

const { moderateText, extractPlacesOnly } = vi.hoisted(() => ({
  moderateText: vi.fn(async () => ({ flagged: false, categories: [] as string[] })),
  extractPlacesOnly: vi.fn(async () => [] as unknown[]),
}));
vi.mock('../../api/lib/moderation.js', () => ({ moderateText }));

vi.mock('../../api/lib/extractPlaces.js', () => ({
  extractPlacesOnly,
  extractAndPersistPlaces: vi.fn(async () => []),
}));

vi.mock('../../api/lib/sentryServer.js', () => ({ captureApiError: vi.fn() }));

import moderateHandler from '../../api/moderate.js';
import extractHandler from '../../api/itinerary/extract.js';
import { EXTRACT_RATE_LIMIT, MODERATE_RATE_LIMIT } from '../../api/lib/rateLimit.js';

function makeReq(body: unknown): VercelRequest {
  return {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-length': '50' },
    body,
  } as unknown as VercelRequest;
}

function makeRes() {
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(k: string, v: string) { res.headers[k.toLowerCase()] = v; return res; },
    status(code: number) { res.statusCode = code; return res; },
    json(b: unknown) { res.body = b; return res; },
    end() { return res; },
  };
  return res;
}

function fill(bucket: string, n: number) {
  const now = Date.now();
  for (let i = 0; i < n; i++) {
    store.rows.push({ user_id: USER_ID, bucket, created_at: new Date(now - (n - i) * 1000).toISOString() });
  }
}

beforeEach(() => {
  store.rows = [];
  moderateText.mockClear();
  extractPlacesOnly.mockClear();
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
});

describe('F8 rate limits', () => {
  it('moderate: allows a call under the limit', async () => {
    const res = makeRes();
    await moderateHandler(makeReq({ text: 'hello' }), res as unknown as VercelResponse);
    expect(res.statusCode).toBe(200);
    expect(moderateText).toHaveBeenCalledOnce();
    expect(res.headers['x-ratelimit-remaining']).toBe(String(MODERATE_RATE_LIMIT.limit - 1));
  });

  it('moderate: returns 429 with Retry-After once over the limit', async () => {
    fill(MODERATE_RATE_LIMIT.bucket, MODERATE_RATE_LIMIT.limit);
    const res = makeRes();
    await moderateHandler(makeReq({ text: 'hello' }), res as unknown as VercelResponse);
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(moderateText).not.toHaveBeenCalled();
  });

  it('extract: allows a call under the limit', async () => {
    const res = makeRes();
    await extractHandler(
      makeReq({ markdown: '# Day 1\nColosseum', arrivalLocation: 'Rome' }),
      res as unknown as VercelResponse
    );
    expect(res.statusCode).toBe(200);
    expect(extractPlacesOnly).toHaveBeenCalledOnce();
  });

  it('extract: returns 429 once over the limit, before any LLM work', async () => {
    fill(EXTRACT_RATE_LIMIT.bucket, EXTRACT_RATE_LIMIT.limit);
    const res = makeRes();
    await extractHandler(
      makeReq({ markdown: '# Day 1\nColosseum', arrivalLocation: 'Rome' }),
      res as unknown as VercelResponse
    );
    expect(res.statusCode).toBe(429);
    expect(extractPlacesOnly).not.toHaveBeenCalled();
  });

  it('limits are per bucket: a full moderate bucket does not block extract', async () => {
    fill(MODERATE_RATE_LIMIT.bucket, MODERATE_RATE_LIMIT.limit);
    const res = makeRes();
    await extractHandler(
      makeReq({ markdown: '# Day 1\nColosseum', arrivalLocation: 'Rome' }),
      res as unknown as VercelResponse
    );
    expect(res.statusCode).toBe(200);
  });
});

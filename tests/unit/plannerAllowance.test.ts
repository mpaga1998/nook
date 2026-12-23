import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ rpc: vi.fn(), remove: vi.fn(), rate: vi.fn() }));
vi.mock('../../api/lib/supabaseServer.js', () => ({
  initSupabase: () => ({
    rpc: (name: string, args: object) => ({ single: () => m.rpc(name, args) }),
    from: () => ({ delete: () => ({ eq: m.remove }) }),
  }),
}));
vi.mock('../../api/lib/rateLimit.js', () => ({ checkRateLimit: m.rate }));

import { claimTrip, getAllowance, plannerForRewrite, resetsOn, returnTrip } from '../../api/lib/plannerAllowance.js';

const left = (member: boolean, premium_left: number, standard_left: number) =>
  m.rpc.mockResolvedValue({ data: { member, premium_left, standard_left }, error: null });

beforeEach(() => {
  vi.resetAllMocks();
  m.rate.mockResolvedValue({ ok: true });
  m.remove.mockResolvedValue({ error: null });
});

describe('allowance', () => {
  it.each([[2, 5, 'premium'], [0, 5, 'standard'], [0, 0, null]])('%i premium and %i standard left: next is %s', async (p, s, next) => {
    left(false, p, s);
    expect(await getAllowance('u1')).toMatchObject({ premiumLeft: p, standardLeft: s, next });
  });

  it('starts again on the first of next month', () => {
    expect(resetsOn(new Date('2026-12-23T10:00:00Z'))).toBe('2027-01-01');
  });
});

describe('claimTrip', () => {
  it('refuses when none are left', async () => {
    m.rpc.mockResolvedValue({ data: { trip: null, planner: null }, error: null });
    expect(await claimTrip('u1')).toEqual({ planner: null });
  });

  it('plans on the cheaper planner when the count is unavailable, with nothing to give back', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: 'no such function' } });
    const claim = await claimTrip('u1');
    expect(claim).toEqual({ planner: 'standard', trip: null });
    await returnTrip(claim);
    expect(m.remove).not.toHaveBeenCalled();
  });
});

describe('plannerForRewrite', () => {
  it.each([
    ['a member', true, 30, undefined, 'premium'],
    ['a first trip', false, 1, 'premium', 'premium'],
    ['a standard trip', false, 1, 'standard', 'standard'],
    ['someone who never had a Premium trip', false, 2, 'premium', 'standard'],
  ] as const)('%s', async (_, member, premiumLeft, wrote, wanted) => {
    left(member, premiumLeft, 5);
    expect(await plannerForRewrite('u1', wrote)).toBe(wanted);
  });

  it('goes to the standard planner after many rewrites', async () => {
    left(true, 30, 0);
    m.rate.mockResolvedValue({ ok: false });
    expect(await plannerForRewrite('u1', 'premium')).toBe('standard');
  });
});

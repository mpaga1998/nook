// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest';
import { isReportAction, isUuid, mapContentReport, type DbContentReportRow } from '../../api/lib/contentReports';
import { cleanReportReason, reportErrorMessage } from '../../src/features/profile/safetyApi';
import { CONSENT_KEY, getConsent, hasMeasurementConsent, onConsentChange, setConsent } from '../../src/lib/consent';

const base: DbContentReportRow = {
  id: 'r1',
  target_type: 'comment',
  reason: 'spam',
  created_at: '2026-12-05T10:00:00Z',
  comment_id: 'c1',
  profile_id: null,
  reporter: { username: 'Ana', handle: 'ana' },
  profile: null,
  comment: {
    body: 'buy now',
    user_id: 'u2',
    pin_id: 'p1',
    author: { username: 'Ben', handle: null },
    pin: { title: 'Miradouro' },
  },
};

describe('mapContentReport', () => {
  it('maps a comment report to its author and pin', () => {
    expect(mapContentReport(base)).toMatchObject({
      targetType: 'comment',
      commentId: 'c1',
      commentBody: 'buy now',
      pinTitle: 'Miradouro',
      targetUserId: 'u2',
      targetUserLabel: 'Ben',
      reporterLabel: '@ana',
    });
  });

  it('maps a profile report to the profile', () => {
    const r = mapContentReport({
      ...base,
      target_type: 'profile',
      comment_id: null,
      profile_id: 'u3',
      comment: null,
      profile: { username: 'Cy', handle: 'cy' },
    });
    expect(r).toMatchObject({ targetType: 'profile', commentId: null, pinId: null, targetUserId: 'u3', targetUserLabel: '@cy' });
  });
});

describe('report action input', () => {
  it('accepts only known actions and uuids', () => {
    expect(isReportAction('dismiss')).toBe(true);
    expect(isReportAction('delete')).toBe(false);
    expect(isUuid('5eed0000-0000-4000-8000-000000000001')).toBe(true);
    expect(isUuid('nope')).toBe(false);
  });
});

describe('report reasons', () => {
  it('trims, clips and rejects empty reasons', () => {
    expect(cleanReportReason('  rude  ')).toBe('rude');
    expect(cleanReportReason('   ')).toBeNull();
    expect(cleanReportReason('x'.repeat(600))).toHaveLength(500);
  });
  it('explains a duplicate report', () => {
    expect(reportErrorMessage({ code: '23505' })).toMatch(/already reported/);
  });
});

describe('consent', () => {
  beforeEach(() => localStorage.clear());
  it('starts unset and blocks measurement', () => {
    expect(getConsent()).toBeNull();
    expect(hasMeasurementConsent()).toBe(false);
  });
  it('stores the choice and tells listeners', () => {
    const seen: unknown[] = [];
    const off = onConsentChange((c) => seen.push(c));
    setConsent('all');
    expect(localStorage.getItem(CONSENT_KEY)).toBe('all');
    expect(hasMeasurementConsent()).toBe(true);
    setConsent(null);
    expect(getConsent()).toBeNull();
    off();
    expect(seen).toEqual(['all', null]);
  });
});

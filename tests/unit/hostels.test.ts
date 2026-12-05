import { describe, expect, it } from 'vitest';
import { normalizeUrl, validateHostelApplication } from '../../src/features/hostels/hostelApi';
import { cleanReviewNote, isHostelDecision, mapHostelApplication } from '../../api/lib/hostelApplications';

describe('hostel application form', () => {
  it('adds https:// and rejects things that are not web addresses', () => {
    expect(normalizeUrl('sunhostel.pt')).toBe('https://sunhostel.pt');
    expect(normalizeUrl('http://sun.pt/en')).toBe('http://sun.pt/en');
    expect(normalizeUrl('sun hostel')).toBeNull();
    expect(normalizeUrl('')).toBeNull();
  });

  it('reports each missing field', () => {
    const e = validateHostelApplication({ hostelName: 'S', city: ' ', websiteUrl: 'nope', bookingUrl: 'bad link' });
    expect(Object.keys(e).sort()).toEqual(['bookingUrl', 'city', 'hostelName', 'websiteUrl']);
  });

  it('accepts a complete application', () => {
    expect(validateHostelApplication({ hostelName: 'Sun Hostel', city: 'Lisbon', websiteUrl: 'sunhostel.pt' })).toEqual({});
  });
});

describe('admin hostel decisions', () => {
  it('accepts only approve and reject', () => {
    expect(isHostelDecision('approve')).toBe(true);
    expect(isHostelDecision('delete')).toBe(false);
  });
  it('cleans the reviewer note', () => {
    expect(cleanReviewNote('  ')).toBeNull();
    expect(cleanReviewNote(42)).toBeNull();
    expect(cleanReviewNote('x'.repeat(600))).toHaveLength(500);
  });
  it('labels the applicant by handle', () => {
    const a = mapHostelApplication({
      id: 'a', user_id: 'u', hostel_name: 'Sun', city: 'Lisbon', website_url: 'https://sun.pt',
      booking_url: null, message: null, created_at: '2026-12-05', applicant: { username: 'Ana', handle: 'ana' },
    });
    expect(a.applicantLabel).toBe('@ana');
  });
});

import { describe, it, expect } from 'vitest';
import { pushMessage, wantsPush, DEFAULT_PUSH_SETTINGS } from '../../api/lib/pushMessage';
import { urlBase64ToUint8Array } from '../../src/features/notifications/pushApi';

describe('pushMessage', () => {
  it('says who liked which pin and opens it on the map', () => {
    expect(pushMessage({ kind: 'like', actorName: '@ana', pinId: 'p1', pinTitle: 'LX Factory' })).toEqual({
      title: 'nook',
      body: '@ana liked LX Factory',
      url: '/map?pin=p1',
      tag: 'like:p1',
    });
  });
  it('opens the follower profile for a follow', () => {
    const msg = pushMessage({ kind: 'follow', actorName: '@ben', actorHandle: 'ben' });
    expect(msg.body).toBe('@ben started following you');
    expect(msg.url).toBe('/u/ben');
  });
  it('shortens long names and titles', () => {
    const msg = pushMessage({ kind: 'comment', actorName: 'a'.repeat(80), pinId: 'p', pinTitle: 'b'.repeat(200) });
    expect(msg.body.length).toBeLessThan(130);
    expect(msg.body).toContain('…');
  });
});

describe('wantsPush', () => {
  it('defaults to every kind when nothing is set', () => {
    expect(wantsPush('comment', null)).toBe(true);
  });
  it('respects a turned-off kind', () => {
    expect(wantsPush('like', { ...DEFAULT_PUSH_SETTINGS, push_like: false })).toBe(false);
    expect(wantsPush('follow', { ...DEFAULT_PUSH_SETTINGS, push_like: false })).toBe(true);
  });
  it('ignores unknown kinds', () => {
    expect(wantsPush('report', null)).toBe(false);
  });
});

describe('urlBase64ToUint8Array', () => {
  it('decodes URL-safe base64 without padding', () => {
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([251, 255]);
  });
});

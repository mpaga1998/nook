import { describe, it, expect } from 'vitest';
import { findSharedLink, importMapPath, shareTargetDestination } from '../../src/features/import/shareTarget';
import { parseShareForm, shareRedirectPath } from '../../api/lib/sharePage';
import { isValidImageDataUrl, parseScreenshotReading, profileUrl } from '../../api/lib/screenshotRead';
import { fitWithin, isImageFile } from '../../src/features/import/screenshotImage';
import { isIosSafari } from '../../src/lib/installHint';

describe('findSharedLink', () => {
  it('prefers the url field', () => {
    expect(findSharedLink({ url: 'https://vm.tiktok.com/abc/', text: 'look https://x.com' })).toBe('https://vm.tiktok.com/abc/');
  });
  it('finds a link inside shared text and trims punctuation', () => {
    expect(findSharedLink({ text: 'Best tarts in Lisbon! https://www.tiktok.com/@ana/video/1).' })).toBe('https://www.tiktok.com/@ana/video/1');
  });
  it('returns null when nothing is a link', () => {
    expect(findSharedLink({ title: 'Lisbon', text: 'no link here' })).toBeNull();
  });
});

describe('shareTargetDestination', () => {
  it('opens the screenshot import for a shared image', () => {
    expect(shareTargetDestination(new URLSearchParams('image=1'))).toBe('/map?import=screenshot');
  });
  it('opens the link import for shared text', () => {
    expect(shareTargetDestination(new URLSearchParams({ text: 'see https://pin.it/xyz' }))).toBe(importMapPath('https://pin.it/xyz'));
  });
  it('opens an empty dialog when nothing usable was shared', () => {
    expect(shareTargetDestination(new URLSearchParams())).toBe('/map?import=');
  });
});

describe('parseShareForm (no service worker fallback)', () => {
  const boundary = '----nook123';
  const body = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="title"',
    '',
    'Café Lisboa ☕',
    `--${boundary}`,
    'Content-Disposition: form-data; name="url"',
    '',
    'https://www.tiktok.com/@ana/video/1',
    `--${boundary}`,
    'Content-Disposition: form-data; name="image"; filename="a.png"',
    'Content-Type: image/png',
    '',
    'PNGDATA',
    `--${boundary}--`,
    '',
  ].join('\r\n');
  const raw = Buffer.from(body, 'utf8').toString('latin1');

  it('reads text fields, keeps UTF-8, skips files', () => {
    const fields = parseShareForm(raw, `multipart/form-data; boundary=${boundary}`);
    expect(fields).toEqual({ title: 'Café Lisboa ☕', url: 'https://www.tiktok.com/@ana/video/1' });
  });
  it('reads urlencoded forms', () => {
    expect(parseShareForm('text=hi+there&url=https%3A%2F%2Fpin.it%2Fa', 'application/x-www-form-urlencoded')).toEqual({
      text: 'hi there',
      url: 'https://pin.it/a',
    });
  });
  it('builds the /share redirect', () => {
    expect(shareRedirectPath({ url: 'https://pin.it/a' })).toBe('/share?url=https%3A%2F%2Fpin.it%2Fa');
    expect(shareRedirectPath({})).toBe('/share');
  });
});

describe('screenshot reading', () => {
  it('accepts small base64 images only', () => {
    expect(isValidImageDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toBe(true);
    expect(isValidImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isValidImageDataUrl('https://example.com/a.jpg')).toBe(false);
    expect(isValidImageDataUrl('data:image/png;base64,' + 'A'.repeat(1_600_000))).toBe(false);
  });
  it('parses the model reply', () => {
    expect(parseScreenshotReading('```json\n{"app":"instagram","author":"@ana.eats","text":"📍 Time Out Market"}\n```')).toEqual({
      app: 'instagram',
      author: 'ana.eats',
      text: '📍 Time Out Market',
    });
    expect(parseScreenshotReading('{"app":"snapchat","author":null,"text":""}')).toEqual({ app: 'other', author: undefined, text: '' });
    expect(parseScreenshotReading('not json')).toBeNull();
  });
  it('links the poster profile only for safe handles', () => {
    expect(profileUrl('instagram', 'ana.eats')).toBe('https://www.instagram.com/ana.eats/');
    expect(profileUrl('tiktok', 'ana')).toBe('https://www.tiktok.com/@ana');
    expect(profileUrl('instagram', 'ana/../x')).toBe('');
    expect(profileUrl('other', 'ana')).toBe('');
  });
});

describe('screenshot resizing', () => {
  it('fits the long side in 1600 px and never upsizes', () => {
    expect(fitWithin(1170, 2532)).toEqual({ width: 739, height: 1600 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it('accepts images up to 20 MB', () => {
    expect(isImageFile({ type: 'image/heic', size: 3_000_000 })).toBe(true);
    expect(isImageFile({ type: 'application/pdf', size: 1000 })).toBe(false);
    expect(isImageFile({ type: 'image/png', size: 0 })).toBe(false);
  });
});

describe('isIosSafari', () => {
  it('spots iPhone Safari but not Chrome on iOS', () => {
    const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const chrome = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
    expect(isIosSafari(safari)).toBe(true);
    expect(isIosSafari(chrome)).toBe(false);
  });
  it('treats an iPad that reports as a Mac as iOS', () => {
    const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    expect(isIosSafari(ipad, 5)).toBe(true);
    expect(isIosSafari(ipad, 0)).toBe(false);
  });
});

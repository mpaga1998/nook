import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSocialMetadata, PlatformUnavailableError } from '../../api/lib/socialFetch.js';

const LINK = 'https://vm.tiktok.com/abc/';

function stubReply(body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => body }));
}

describe('fetchSocialMetadata — TikTok', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for a screenshot when TikTok sends no caption', async () => {
    stubReply({ type: 'video', embed_type: 'video', html: '<iframe></iframe>' });
    const err = await fetchSocialMetadata(LINK).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PlatformUnavailableError);
    expect((err as Error).message).toMatch(/screenshot/i);
  });

  it('uses the caption when there is one', async () => {
    stubReply({ title: 'Bar Basso, Milano', author_name: 'ana' });
    expect(await fetchSocialMetadata(LINK)).toMatchObject({ platform: 'tiktok', caption: 'Bar Basso, Milano', author: 'ana' });
  });
});

describe('fetchSocialMetadata — Pinterest', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks the JSON endpoint', async () => {
    stubReply({ title: 'Next stop: Porto', author_name: 'Kent' });
    expect(await fetchSocialMetadata('https://www.pinterest.com/pin/1/')).toMatchObject({ caption: 'Next stop: Porto' });
    expect(vi.mocked(fetch).mock.calls[0][0]).toContain('https://www.pinterest.com/oembed.json?url=');
  });
});

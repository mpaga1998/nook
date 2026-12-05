import { describe, expect, it } from 'vitest';
import { escapeHtml, renderPinSharePage } from '../../api/lib/sharePage';

const pin = {
  id: '5eed0000-0000-4000-8000-000000000001',
  title: 'Miradouro <de> "Santa" Luzia',
  description: 'A quiet viewpoint over Alfama. '.repeat(10),
  imageUrls: ['http://insecure.example/a.jpg', 'https://commons.example/b.jpg'],
};

describe('renderPinSharePage', () => {
  it('builds a preview for the pin and redirects to it on the map', () => {
    const html = renderPinSharePage(pin, 'https://nook.example');
    expect(html).toContain('<meta property="og:title" content="Miradouro &lt;de&gt; &quot;Santa&quot; Luzia · nook" />');
    expect(html).toContain('content="https://commons.example/b.jpg"');
    expect(html).toContain(`content="https://nook.example/p/${pin.id}"`);
    expect(html).toContain(`url=/map?pin=${pin.id}`);
    expect(html).toContain(`location.replace("/map?pin=${pin.id}")`);
    expect(html).not.toContain('<de>');
  });

  it('shortens long descriptions to 160 characters', () => {
    const html = renderPinSharePage(pin);
    const m = html.match(/og:description" content="([^"]*)"/);
    expect(m?.[1].length).toBeLessThanOrEqual(160);
    expect(m?.[1].endsWith('…')).toBe(true);
  });

  it('falls back to the generic card for a missing pin', () => {
    const html = renderPinSharePage(null);
    expect(html).toContain('og-image.png');
    expect(html).toContain('location.replace("/map")');
  });

  it('escapes every HTML special character', () => {
    expect(escapeHtml(`<a href='x'>&"`)).toBe('&lt;a href=&#39;x&#39;&gt;&amp;&quot;');
  });
});

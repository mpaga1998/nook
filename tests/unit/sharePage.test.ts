import { describe, expect, it } from 'vitest';
import { escapeHtml, renderPinSharePage, renderTripSharePage, tripSummary, tripDayCount } from '../../api/lib/sharePage';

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

describe('renderTripSharePage', () => {
  const trip = {
    id: '5eed0000-0000-4000-8000-0000000000aa',
    title: 'Lisbon <long> weekend',
    markdown: '# 🇵🇹 Lisbon weekend\nThree **slow** days by [the river](mapbox:Tagus|Lisbon).\n\n## Day 1 — May 1\n- x',
    arrivalLocation: 'Lisbon, Portugal',
    startDate: '2027-05-01',
    endDate: '2027-05-03',
  };

  it('previews the trip and sends people to the trip page', () => {
    const html = renderTripSharePage(trip, 'https://nook.example');
    expect(html).toContain('<meta property="og:title" content="Lisbon &lt;long&gt; weekend · nook" />');
    expect(html).toContain('content="3-day trip in Lisbon. Three slow days by the river."');
    expect(html).toContain(`content="https://nook.example/t/${trip.id}"`);
    expect(html).toContain(`location.replace("/trip/${trip.id}")`);
  });

  it('falls back to the generic card for a private or missing trip', () => {
    const html = renderTripSharePage(null, 'https://nook.example');
    expect(html).toContain('nook · trip plans from real travelers');
    expect(html).toContain('location.replace("/")');
  });

  it('reads the summary and day count', () => {
    expect(tripSummary(trip.markdown)).toBe('Three slow days by the river.');
    expect(tripSummary('## Day 1\n- x')).toBe('');
    expect(tripDayCount('2027-05-01', '2027-05-01')).toBe(1);
    expect(tripDayCount(null, '2027-05-01')).toBeNull();
    expect(tripDayCount('2027-05-03', '2027-05-01')).toBeNull();
  });
});

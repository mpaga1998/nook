import { describe, it, expect } from 'vitest';
import {
  splitItinerary,
  daySection,
  venueNames,
  dayNumber,
} from '../../src/features/itinerary/itinerarySections';

const MD = `# 🇵🇹 Lisbon long weekend (May 1 – May 3)
Three slow days by the river.

## Day 1 — Friday, May 1 · Alfama
- **15:00** [Miradouro de Santa Luzia](mapbox:Miradouro%20de%20Santa%20Luzia|Lisbon) — quiet view
- **20:00** Dinner: [A Baiuca](mapbox:A%20Baiuca|Lisbon) (~€15, fado) or [Tasca do Chico](mapbox:Tasca%20do%20Chico|Lisbon) (~€20)

| Food | Transport | Activities | Day total |
|------|-----------|-----------|-----------|
| ~€30 | ~€3 | ~€0 | **~€33** |

## Day 2 — Saturday, May 2 · Belém
- **10:00** [LX Factory](mapbox:LX%20Factory|Lisbon) — markets

## 📅 Day 3 — Sunday, May 3 · Departure
- **09:00** [Time Out Market](mapbox:Time%20Out%20Market|Lisbon)

## Smart tips
- Buy a Viva Viagem card.
`;

describe('itinerarySections', () => {
  it('splits the intro, each day and Smart tips', () => {
    const { intro, sections } = splitItinerary(MD);
    expect(intro).toMatch(/^# 🇵🇹 Lisbon/);
    expect(sections.map((s) => s.day)).toEqual([1, 2, 3, null]);
    expect(sections[0].heading).toBe('Day 1 — Friday, May 1 · Alfama');
    expect(sections[0].body).toContain('| ~€30');
    expect(sections[3].heading).toBe('Smart tips');
  });

  it('reads day numbers behind an emoji and ignores other headings', () => {
    expect(dayNumber('📅 Day 12 — Monday')).toBe(12);
    expect(dayNumber('Smart tips')).toBeNull();
    expect(dayNumber('Holiday notes')).toBeNull();
  });

  it('does not treat ### or fenced ## as sections', () => {
    const { sections } = splitItinerary('## Day 1\n### Morning\n```\n## not a day\n```\ntext');
    expect(sections).toHaveLength(1);
    expect(sections[0].body).toContain('### Morning');
  });

  it('returns one day with its header', () => {
    expect(daySection(MD, 2)).toBe('## Day 2 — Saturday, May 2 · Belém\n\n- **10:00** [LX Factory](mapbox:LX%20Factory|Lisbon) — markets');
    expect(daySection(MD, 9)).toBeNull();
  });

  it('lists venue names, optionally skipping a day', () => {
    expect(venueNames(MD)).toEqual([
      'Miradouro de Santa Luzia', 'A Baiuca', 'Tasca do Chico', 'LX Factory', 'Time Out Market',
    ]);
    expect(venueNames(MD, 2)).not.toContain('LX Factory');
  });
});

import { describe, it, expect } from 'vitest';
import {
  splitItinerary,
  joinItinerary,
  daySection,
  cleanDayReply,
  replaceDay,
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

  it('round-trips through join', () => {
    expect(splitItinerary(joinItinerary(splitItinerary(MD)))).toEqual(splitItinerary(MD));
  });

  it('returns one day with its header', () => {
    expect(daySection(MD, 2)).toBe('## Day 2 — Saturday, May 2 · Belém\n\n- **10:00** [LX Factory](mapbox:LX%20Factory|Lisbon) — markets');
    expect(daySection(MD, 9)).toBeNull();
  });

  it('keeps only the day from a model reply', () => {
    const reply = 'Sure! Here is the new day:\n\n## Day 2 — Saturday, May 2 · Graça\n- **10:00** [Feira da Ladra](mapbox:Feira%20da%20Ladra|Lisbon)\n\n## Smart tips\n- extra';
    expect(cleanDayReply(reply, 2)).toBe('## Day 2 — Saturday, May 2 · Graça\n\n- **10:00** [Feira da Ladra](mapbox:Feira%20da%20Ladra|Lisbon)');
    expect(cleanDayReply('Writing your new', 2)).toBe('');
  });

  it('swaps one day and leaves the rest alone', () => {
    const next = replaceDay(MD, 2, '## Day 2 — Saturday, May 2 · Graça\n- **10:00** [Feira da Ladra](mapbox:Feira%20da%20Ladra|Lisbon)');
    const { sections } = splitItinerary(next);
    expect(sections.map((s) => s.day)).toEqual([1, 2, 3, null]);
    expect(sections[1].heading).toContain('Graça');
    expect(next).not.toContain('LX Factory');
    expect(next).toContain('Tasca do Chico');
    expect(next).toContain('Viva Viagem');
  });

  it('leaves the itinerary alone when the day or reply is missing', () => {
    expect(replaceDay(MD, 7, '## Day 7\n- x')).toBe(MD);
    expect(replaceDay(MD, 2, '   ')).toBe(MD);
  });

  it('lists venue names, optionally skipping a day', () => {
    expect(venueNames(MD)).toEqual([
      'Miradouro de Santa Luzia', 'A Baiuca', 'Tasca do Chico', 'LX Factory', 'Time Out Market',
    ]);
    expect(venueNames(MD, 2)).not.toContain('LX Factory');
  });
});

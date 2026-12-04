import { describe, expect, it } from 'vitest';
import { distanceKm, parseTripPlaces, tripDays } from '../../src/features/itinerary/itineraryPlaces';
import { safeNextPath } from '../../src/lib/guest';

const md = `# 3 days in Lisbon

Arrive and drop bags at [Lost Inn](mapbox:Lost%20Inn%20Lisbon|Lisbon).

## Day 1 — Thursday, April 30 (Alfama)
- Morning: coffee at **[Fábrica Coffee](mapbox:F%C3%A1brica%20Coffee%20Roasters|Lisbon)**, then [Miradouro de Santa Luzia](mapbox:Miradouro%20de%20Santa%20Luzia|Lisbon).
- Dinner: [Taberna da Rua das Flores](mapbox:Taberna%20da%20Rua%20das%20Flores|Lisbon)

📅 Day 2 — Friday, May 1
- Day trip to [Palácio da Pena](mapbox:Pal%C3%A1cio%20da%20Pena|Sintra)
- Back for a drink at [Fábrica again](mapbox:F%C3%A1brica%20Coffee%20Roasters|Lisbon)

### Day 3: departure
- Broken link [Bad](mapbox:%E0%A4%A|Lisbon)
`;

describe('parseTripPlaces', () => {
  const places = parseTripPlaces(md);

  it('reads every mapbox: venue once, in order of appearance', () => {
    expect(places.map((p) => p.venue)).toEqual([
      'Lost Inn Lisbon',
      'Fábrica Coffee Roasters',
      'Miradouro de Santa Luzia',
      'Taberna da Rua das Flores',
      'Palácio da Pena',
      '%E0%A4%A',
    ]);
  });

  it('assigns each venue the day header above it', () => {
    expect(places.map((p) => p.day)).toEqual([0, 1, 1, 1, 2, 3]);
    expect(tripDays(places)).toEqual([0, 1, 2, 3]);
  });

  it('keeps the city hint, label and a plain-text context line', () => {
    const pena = places.find((p) => p.venue === 'Palácio da Pena')!;
    expect(pena.city).toBe('Sintra');
    expect(pena.label).toBe('Palácio da Pena');
    expect(pena.context).toBe('Day trip to Palácio da Pena');
  });

  it('returns nothing for text without venue links', () => {
    expect(parseTripPlaces('## Day 1\nJust walk around.')).toEqual([]);
  });
});

describe('distanceKm', () => {
  it('measures Lisbon to Sintra at about 25 km', () => {
    const d = distanceKm({ lat: 38.7223, lng: -9.1393 }, { lat: 38.7876, lng: -9.3904 });
    expect(d).toBeGreaterThan(20);
    expect(d).toBeLessThan(30);
  });
});

describe('safeNextPath', () => {
  it('keeps same-site paths', () => {
    expect(safeNextPath('/map')).toBe('/map');
    expect(safeNextPath('/trip/abc?x=1')).toBe('/trip/abc?x=1');
  });
  it('rejects other sites and loops', () => {
    expect(safeNextPath('https://evil.example')).toBe('/');
    expect(safeNextPath('//evil.example')).toBe('/');
    expect(safeNextPath('/\\evil.example')).toBe('/');
    expect(safeNextPath('/signin?next=/map')).toBe('/');
    expect(safeNextPath(null)).toBe('/');
  });
});

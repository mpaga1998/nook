import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PIN_CATEGORIES, categoryEmoji, toPinCategory } from '../../src/features/pins/categories';

describe('pin categories', () => {
  it('has 10 categories with unique values and emoji', () => {
    expect(PIN_CATEGORIES).toHaveLength(10);
    expect(new Set(PIN_CATEGORIES.map((c) => c.value)).size).toBe(10);
    expect(new Set(PIN_CATEGORIES.map((c) => c.emoji)).size).toBe(10);
  });

  it('reads unknown values as other', () => {
    expect(toPinCategory('museum')).toBe('other');
    expect(toPinCategory(null)).toBe('other');
    expect(categoryEmoji('cafe')).toBe('☕');
    expect(categoryEmoji('nope')).toBe('📍');
  });

  it('matches the database check constraint', () => {
    const sql = readFileSync('supabase/migrations/20261205110000_pin_categories_and_details.sql', 'utf8');
    const block = sql.slice(sql.indexOf('array['), sql.indexOf('])'));
    const dbValues = [...block.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort();
    expect(dbValues).toEqual(PIN_CATEGORIES.map((c) => c.value).sort());
  });
});

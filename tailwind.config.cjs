/** @type {import('tailwindcss').Config} */

// B1: design tokens. The single source of truth for nook's palette is
// src/theme/palette.json (read here and by the Mapbox theme).
// Raw hex is BANNED in src/ outside that file and the documented exceptions
// (see scripts/check-hex.mjs). Use the semantic names below in components:
//   bg-brand / text-ink / bg-surface / text-muted / bg-lace / text-peach …
//
// Canonical palette (docs/STRATEGY.md + brand Figma):
//   Brand Teal  #45B4B9  primary interactive color
//   Dusk Blue   #304D6D  headings / dark text
//   Pacific     #1B9AAA  secondary accent
//   Burnt Peach #DB7F67  warm CTA / accent
//   Old Lace    #F5F1E3  background / surface tint

const { map: _mapOnly, ...brandColors } = require('./src/theme/palette.json');

module.exports = {
  content: [
    './index.html',
    './src/**/*.{ts,tsx,js,jsx}',
  ],
  theme: {
    extend: {
      // Palette values live in src/theme/palette.json so TypeScript (the Mapbox
      // style in src/features/map/mapTheme.ts) reads the same numbers.
      colors: brandColors,
      borderRadius: {
        card: '16px',
        field: '12px',
      },
      boxShadow: {
        card: '0 2px 8px rgba(48, 77, 109, 0.08)',
        modal: '0 18px 48px rgba(48, 77, 109, 0.22)',
      },
      fontFamily: {
        // B4: DM Sans for UI text, Lora for display lines (both loaded in index.html).
        sans: ['"DM Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Lora', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};

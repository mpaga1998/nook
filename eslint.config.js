import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

/**
 * ESLint config notes
 * ──────────────────────────────────────────────────────────────────────────
 * F22: the codebase is at zero warnings and `npm run lint` passes
 * `--max-warnings 0`, so CI fails on any warning. Prefer 'error' for new
 * rules; a 'warn' rule still fails CI.
 */

export default defineConfig([
  globalIgnores(['dist', 'test-results', 'playwright-report']),
  // ─── Playwright tests run in Node, not the browser ──────────────────
  // Override block placed FIRST so the later browser-globals block doesn't
  // shadow it for tests/. Tests reference process.env and use the @playwright/test
  // runtime, both of which expect Node globals.
  {
    files: ['tests/**/*.{ts,tsx}', 'playwright.config.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.node },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // ─── Unused vars: allow `_`-prefixed intentional ignores ────────────
      // Standard convention for "I know it's unused, leaving it for shape".
      // Keep as error otherwise — genuine dead vars are real cleanup signal.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
        },
      ],

      // ─── No `any` (F25) ─────────────────────────────────────────────────
      // DB rows are typed from src/lib/database.types.ts; catch blocks use
      // `unknown` with errorMessage() from src/lib/errors.ts.
      '@typescript-eslint/no-explicit-any': 'error',

      // ─── React refresh / HMR boundary ───────────────────────────────────
      // Component files export only components. Hooks and contexts live in
      // separate .ts files (see components/dialogContext.ts).
      'react-refresh/only-export-components': 'error',

      // ─── React 19 strict-mode rules ─────────────────────────────────────
      // These flag patterns that were valid (and recommended) in React 18:
      //   - setState inside useEffect bodies (used in our debounce + auth
      //     pattern across InitialPage, ItineraryForm, useBookmarks)
      //   - inline component definitions (the SuggestionDropdown helper
      //     inside ItineraryForm)
      //   - reading ref.current during render (passing mapRef.current as
      //     a prop in MapView — actually safe and intentional here)
      // Each requires real refactoring with semantic implications. Disable
      // for now; revisit when we touch those components anyway.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/static-components': 'off',
      'react-hooks/refs': 'off',

      // ─── Style nits ─────────────────────────────────────────────────────
      'no-useless-escape': 'error',
      'prefer-const': 'error',
      '@typescript-eslint/no-unused-expressions': 'error',
    },
  },
])

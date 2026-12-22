/**
 * Which model each provider uses. Set OPENAI_FALLBACK_MODEL / ANTHROPIC_MODEL
 * to override. A name the provider has shut down is ignored, because a stale
 * setting would otherwise make every request fail.
 */

import { logger } from './log.js';

const DEFAULT_OPENAI = 'gpt-5.4-mini';
const DEFAULT_ANTHROPIC = 'claude-haiku-5-5';

const SHUT_DOWN = new Set([
  'gpt-4o-mini', // ends 2027-01-14
  'gpt-4o-mini-2024-07-18',
  'claude-3-5-haiku-20241022',
  'claude-3-5-haiku-latest',
  'claude-3-5-sonnet-20241022',
  'claude-3-5-sonnet-latest',
]);

function pick(envName: string, fallback: string): string {
  const wanted = process.env[envName]?.trim();
  if (!wanted) return fallback;
  if (SHUT_DOWN.has(wanted)) {
    logger.warn({ envName, wanted, using: fallback }, 'MODELS: configured model is shut down');
    return fallback;
  }
  return wanted;
}

export const openaiModel = (): string => pick('OPENAI_FALLBACK_MODEL', DEFAULT_OPENAI);
export const anthropicModel = (): string => pick('ANTHROPIC_MODEL', DEFAULT_ANTHROPIC);

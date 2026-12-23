/**
 * Which model each provider uses. Set OPENAI_FALLBACK_MODEL / ANTHROPIC_MODEL
 * to override. A name the provider has shut down is ignored, because a stale
 * setting would otherwise make every request fail.
 */

import { logger } from './log.js';
import type { Planner } from './tripPlan.js';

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

/**
 * nook's two planners. PREMIUM_PLANNER_MODEL and STANDARD_PLANNER_MODEL
 * override the OpenAI model. The Anthropic one takes over when OpenAI is down.
 */
const PLANNER_MODELS: Record<Planner, { env: string; openai: string; anthropic: string }> = {
  premium: { env: 'PREMIUM_PLANNER_MODEL', openai: 'gpt-6.1-terra', anthropic: 'claude-sonnet-5-6' },
  standard: { env: 'STANDARD_PLANNER_MODEL', openai: 'gpt-6-luna', anthropic: DEFAULT_ANTHROPIC },
};

/** Without a planner: the model for everything else, such as reading a screenshot. */
export const openaiModel = (planner?: Planner): string =>
  (planner ? pick(PLANNER_MODELS[planner].env, PLANNER_MODELS[planner].openai) : pick('OPENAI_FALLBACK_MODEL', DEFAULT_OPENAI));
export const anthropicModel = (planner?: Planner): string =>
  (planner ? PLANNER_MODELS[planner].anthropic : pick('ANTHROPIC_MODEL', DEFAULT_ANTHROPIC));

/** Providers that speak OpenAI's chat format at their own address. */
export type CompatibleProvider = 'gemini' | 'deepseek' | 'mistral' | 'meta';

interface CompatibleSettings {
  baseURL: string;
  /** The names of the settings that hold the key, and that override the model and how long it thinks. */
  keyEnv: string;
  modelEnv: string;
  effortEnv: string;
  model: string;
  /** The least thinking that every model there accepts. */
  effort: string;
  tokensField: 'max_tokens' | 'max_completion_tokens';
  /** "prompt": it can only promise JSON, so the schema goes into the instructions. */
  schema: 'strict' | 'prompt';
}

const COMPATIBLE: Record<CompatibleProvider, CompatibleSettings> = {
  gemini: {
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/', keyEnv: 'GEMINI_API_KEY', modelEnv: 'GEMINI_MODEL', effortEnv: 'GEMINI_REASONING_EFFORT',
    model: 'gemini-3.5-flash-lite', effort: 'minimal', tokensField: 'max_tokens', schema: 'strict',
  },
  deepseek: {
    baseURL: 'https://api.deepseek.com', keyEnv: 'DEEPSEEK_API_KEY', modelEnv: 'DEEPSEEK_MODEL', effortEnv: 'DEEPSEEK_REASONING_EFFORT',
    model: 'deepseek-flash', effort: 'none', tokensField: 'max_tokens', schema: 'prompt',
  },
  mistral: {
    baseURL: 'https://api.mistral.ai/v1', keyEnv: 'MISTRAL_API_KEY', modelEnv: 'MISTRAL_MODEL', effortEnv: 'MISTRAL_REASONING_EFFORT',
    model: 'mistral-5-flash', effort: 'low', tokensField: 'max_tokens', schema: 'strict',
  },
  meta: {
    baseURL: 'https://api.meta.ai/v1', keyEnv: 'META_API_KEY', modelEnv: 'META_MODEL', effortEnv: 'META_REASONING_EFFORT',
    model: 'muse-ember-1.1', effort: 'minimal', tokensField: 'max_completion_tokens', schema: 'strict',
  },
};

export const isCompatible = (name: string): name is CompatibleProvider => name in COMPATIBLE;

export function compatible(name: CompatibleProvider): CompatibleSettings {
  const settings = COMPATIBLE[name];
  return { ...settings, model: pick(settings.modelEnv, settings.model), effort: process.env[settings.effortEnv]?.trim() || settings.effort };
}

type Effort = 'none' | 'low' | 'medium' | 'high';

/**
 * How long OpenAI models think before answering. GPT-6 models default to
 * "medium", which is slow, spends the token limit on thinking, and refuses a
 * custom temperature. Set OPENAI_REASONING_EFFORT to override.
 */
export function openaiEffort(): Effort {
  const wanted = process.env.OPENAI_REASONING_EFFORT?.trim();
  return wanted === 'low' || wanted === 'medium' || wanted === 'high' ? wanted : 'none';
}

/**
 * The fast tier costs more per token and makes a trip a third quicker on
 * gpt-6-luna (20 seconds instead of 29). OPENAI_SERVICE_TIER=default turns it off.
 */
export function openaiTier(model = openaiModel()): 'fast' | undefined {
  const wanted = process.env.OPENAI_SERVICE_TIER?.trim() || (model.startsWith('gpt-6') ? 'fast' : '');
  return wanted === 'fast' ? 'fast' : undefined;
}

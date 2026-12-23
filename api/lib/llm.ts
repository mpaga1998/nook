/**
 * LLM abstraction layer (A4.1)
 *
 * Single entry point for all streaming text generation.
 * Supports OpenAI and Anthropic, and for comparing models also Gemini,
 * DeepSeek, Mistral and Meta (settings in models.ts).
 *
 * Env vars:
 *   LLM_PROVIDER            "openai" | "anthropic" | "gemini" | "deepseek" | "mistral" | "meta"
 *                           — primary provider (default: openai)
 *   LLM_FALLBACK_PROVIDER   "openai" | "anthropic" | "none"
 *                           — fallback on retriable errors (default: the other provider,
 *                             auto-detected from which API key is present; "none" disables)
 *
 *   OPENAI_API_KEY          required when provider is openai
 *   OPENAI_FALLBACK_MODEL   model name for OpenAI (default: see models.ts)
 *
 *   PREMIUM_PLANNER_MODEL   OpenAI models of the two trip planners (see models.ts).
 *   STANDARD_PLANNER_MODEL  They ignore LLM_PROVIDER: each planner is one chosen model.
 *
 *   ANTHROPIC_API_KEY       required when provider is anthropic
 *   ANTHROPIC_MODEL         model name for Anthropic (default: see models.ts)
 *
 * Switching primary provider: set LLM_PROVIDER=anthropic in Vercel.
 * Disabling fallback:         set LLM_FALLBACK_PROVIDER=none.
 *
 * The abstraction is transparent to callers — streamCompletion() always yields
 * plain string chunks regardless of which provider is active.
 */

import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { logger } from './log.js';
import type { Planner } from './tripPlan.js';
import { anthropicModel, compatible, isCompatible, type CompatibleProvider, openaiEffort, openaiModel, openaiTier } from './models.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamOptions {
  maxTokens: number;
  temperature?: number;
  /** Which of nook's planners is asking. It decides the model. */
  planner?: Planner;
  /** Hold the answer to this JSON schema. The caller still has to check it. */
  schema?: { name: string; schema: Record<string, unknown> };
}

// ---------------------------------------------------------------------------
// Provider resolution
// ---------------------------------------------------------------------------

type Provider = 'openai' | 'anthropic' | CompatibleProvider;

function resolvePrimary(): Provider {
  const wanted = process.env.LLM_PROVIDER?.trim().toLowerCase() ?? '';
  return wanted === 'anthropic' || isCompatible(wanted) ? wanted : 'openai';
}

function resolveFallback(primary: Provider): Provider | null {
  const val = process.env.LLM_FALLBACK_PROVIDER?.toLowerCase();
  if (val === 'none') return null;
  if (val === 'openai') return 'openai';
  if (val === 'anthropic') return 'anthropic';
  // Auto: use the other provider — but only if its API key is present.
  if (primary === 'openai' && process.env.ANTHROPIC_API_KEY) return 'anthropic';
  if (primary !== 'openai' && process.env.OPENAI_API_KEY) return 'openai';
  return null;
}

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

/** Rate limited, or the model no longer exists (404): the other provider can still answer. */
const SWITCH_ON = new Set([404, 429]);

/** True for errors that are safe to retry on a different provider. */
function isRetriable(err: unknown): boolean {
  if (err instanceof OpenAI.APIError) {
    return SWITCH_ON.has(err.status ?? 0) || (err.status ?? 0) >= 500;
  }
  if (err instanceof Anthropic.APIError) {
    return SWITCH_ON.has(err.status ?? 0) || (err.status ?? 0) >= 500;
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return msg.includes('econnrefused') || msg.includes('timeout') || msg.includes('etimedout');
  }
  return false;
}

// ---------------------------------------------------------------------------
// Provider-specific stream initiators
// ---------------------------------------------------------------------------

/**
 * Eagerly initiates an OpenAI streaming request (HTTP call happens here).
 * Returns an AsyncIterable<string> of text chunks.
 * Throws on auth / rate-limit / server errors before any chunk is yielded.
 */
async function initiateOpenAI(
  messages: LLMMessage[],
  options: StreamOptions,
): Promise<AsyncIterable<string>> {
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const model = openaiModel(options.planner);
  const effort = openaiEffort();
  // Thinking counts toward the limit, so leave room for it on top of the answer.
  const maxTokens = options.maxTokens + (effort === 'none' ? 0 : 8000);

  logger.info({ provider: 'openai', model, effort, maxTokens }, 'LLM: initiating stream');

  const stream = await client.chat.completions.create({
    model,
    stream: true,
    // P1: the final chunk carries token usage when include_usage is set.
    stream_options: { include_usage: true },
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    max_completion_tokens: maxTokens,
    reasoning_effort: effort,
    ...(openaiTier(model) && { service_tier: openaiTier(model) }),
    // A model that thinks first refuses a custom temperature.
    ...(effort === 'none' && options.temperature !== undefined && { temperature: options.temperature }),
    ...(options.schema && {
      response_format: { type: 'json_schema' as const, json_schema: { ...options.schema, strict: true } },
    }),
  });

  return (async function* () {
    let usage: OpenAI.CompletionUsage | undefined;
    let finishReason: string | null = null;
    let tier: string | null = null;
    for await (const chunk of stream) {
      if (chunk.usage) usage = chunk.usage;
      if (chunk.service_tier) tier = chunk.service_tier;
      if (chunk.choices[0]?.finish_reason) finishReason = chunk.choices[0].finish_reason;
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) yield delta;
    }
    // P1: unit-economics source of truth — € per itinerary derives from this line.
    // finishReason 'length' = output truncated at max_tokens: full cost, broken result.
    logger.info(
      {
        provider: 'openai',
        model,
        tier,
        promptTokens: usage?.prompt_tokens ?? null,
        completionTokens: usage?.completion_tokens ?? null,
        totalTokens: usage?.total_tokens ?? null,
        finishReason,
      },
      'LLM: usage',
    );
  })();
}

/**
 * Eagerly initiates an Anthropic streaming request (HTTP call happens here).
 * Anthropic separates the system prompt from the messages array.
 * Returns an AsyncIterable<string> of text chunks.
 * Throws on auth / rate-limit / server errors before any chunk is yielded.
 */
async function initiateAnthropic(
  messages: LLMMessage[],
  options: StreamOptions,
): Promise<AsyncIterable<string>> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const model = anthropicModel(options.planner);

  // Thinking counts toward max_tokens, so leave room for it on top of the answer.
  const maxTokens = options.maxTokens + 4000;

  logger.info({ provider: 'anthropic', model, maxTokens }, 'LLM: initiating stream');

  const systemContent = messages.find((m) => m.role === 'system')?.content;
  const userMessages = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  const stream = await client.messages.create({
    model,
    max_tokens: maxTokens,
    ...(systemContent && { system: systemContent }),
    messages: userMessages,
    // Even at low effort, Haiku can think until no room is left for the trip. Opus and Sonnet can't turn it off.
    ...(model.startsWith('claude-haiku-') && { thinking: { type: 'disabled' as const } }),
    // Current Claude models refuse a custom temperature. Low effort keeps the
    // wait short: the traveler is watching the text arrive.
    output_config: {
      effort: 'low',
      ...(options.schema && { format: { type: 'json_schema' as const, schema: options.schema.schema } }),
    },
    stream: true,
  });

  return (async function* () {
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;
    let stopReason: string | null = null;
    for await (const event of stream) {
      if (event.type === 'message_start') {
        inputTokens = event.message.usage.input_tokens;
      }
      if (event.type === 'message_delta') {
        if (event.usage) outputTokens = event.usage.output_tokens; // cumulative — last one wins
        if (event.delta.stop_reason) stopReason = event.delta.stop_reason;
      }
      if (
        event.type === 'content_block_delta' &&
        event.delta.type === 'text_delta'
      ) {
        yield event.delta.text;
      }
    }
    // P1: unit-economics source of truth — € per itinerary derives from this line.
    // finishReason 'max_tokens' = output truncated: full cost, broken result.
    logger.info(
      {
        provider: 'anthropic',
        model,
        promptTokens: inputTokens,
        completionTokens: outputTokens,
        totalTokens: inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null,
        finishReason: stopReason,
      },
      'LLM: usage',
    );
    if (stopReason === 'refusal') throw new Error('The model declined this request');
  })();
}

/** The same for a provider that copies OpenAI's chat format. */
async function initiateCompatible(provider: CompatibleProvider, messages: LLMMessage[], options: StreamOptions): Promise<AsyncIterable<string>> {
  const { baseURL, keyEnv, model, effort, tokensField, schema } = compatible(provider);
  const client = new OpenAI({ apiKey: process.env[keyEnv], baseURL });
  const maxTokens = options.maxTokens + (effort === 'none' ? 0 : 8000);
  logger.info({ provider, model, effort, maxTokens }, 'LLM: initiating stream');

  const asked = options.schema && schema === 'prompt'
    ? messages.map((m, i) => (i === 0 ? { ...m, content: `${m.content}\n\nThe JSON object must match this schema:\n${JSON.stringify(options.schema!.schema)}` } : m))
    : messages;
  const stream = await client.chat.completions.create({
    model,
    stream: true,
    stream_options: { include_usage: true },
    messages: asked,
    [tokensField]: maxTokens,
    // Each has its own list of levels, some of which OpenAI doesn't know.
    reasoning_effort: effort as OpenAI.ReasoningEffort,
    ...(options.schema && {
      response_format: schema === 'strict'
        ? { type: 'json_schema' as const, json_schema: { ...options.schema, strict: true } }
        : { type: 'json_object' as const },
    }),
  } as OpenAI.ChatCompletionCreateParamsStreaming);

  return (async function* () {
    let usage: OpenAI.CompletionUsage | undefined;
    let finishReason: string | null = null;
    for await (const chunk of stream) {
      if (chunk.usage) usage = chunk.usage;
      if (chunk.choices[0]?.finish_reason) finishReason = chunk.choices[0].finish_reason;
      const delta: unknown = chunk.choices[0]?.delta?.content;
      // Mistral sends its thinking as a list.
      if (typeof delta === 'string' && delta) yield delta;
    }
    logger.info({
      provider, model, finishReason,
      promptTokens: usage?.prompt_tokens ?? null, completionTokens: usage?.completion_tokens ?? null, totalTokens: usage?.total_tokens ?? null,
    }, 'LLM: usage');
  })();
}

const initiate = (provider: Provider, messages: LLMMessage[], options: StreamOptions) =>
  (provider === 'openai' ? initiateOpenAI(messages, options)
    : provider === 'anthropic' ? initiateAnthropic(messages, options)
      : initiateCompatible(provider, messages, options));

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Unified streaming completion.
 *
 * Yields plain string chunks as they arrive from the active provider.
 * On a retriable error (rate-limit / 5xx / network), automatically falls back
 * to the secondary provider and logs which one was ultimately used.
 * Non-retriable errors (bad request, auth) are re-thrown immediately.
 */
export async function* streamCompletion(
  messages: LLMMessage[],
  options: StreamOptions,
): AsyncGenerator<string> {
  // The two planners were chosen by model, so LLM_PROVIDER can't swap them.
  const primary = options.planner && process.env.OPENAI_API_KEY ? 'openai' : resolvePrimary();
  const wanted = resolveFallback(primary);
  const fallback = wanted === primary ? (primary === 'openai' ? 'anthropic' : 'openai') : wanted;

  let source: AsyncIterable<string>;
  let usedProvider = primary;

  try {
    source = await initiate(primary, messages, options);
  } catch (err) {
    if (!fallback || !isRetriable(err)) {
      logger.error(
        { provider: primary, err: err instanceof Error ? err.message : err },
        'LLM: primary failed, no retriable fallback available',
      );
      throw err;
    }
    logger.warn(
      {
        primaryProvider: primary,
        fallbackProvider: fallback,
        err: err instanceof Error ? err.message : err,
      },
      'LLM: primary stream failed — switching to fallback provider',
    );
    source = await initiate(fallback, messages, options);
    usedProvider = fallback;
  }

  logger.info({ provider: usedProvider }, 'LLM: stream started');

  yield* source;

  logger.info({ provider: usedProvider }, 'LLM: stream completed');
}

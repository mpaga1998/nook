import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { openaiCreate, anthropicCreate, FakeAPIError } = vi.hoisted(() => {
  class FakeAPIError extends Error {
    status: number;
    constructor(status: number) {
      super(`status ${status}`);
      this.status = status;
    }
  }
  return { openaiCreate: vi.fn(), anthropicCreate: vi.fn(), FakeAPIError };
});
vi.mock('openai', () => ({
  default: class {
    static APIError = FakeAPIError;
    chat = { completions: { create: openaiCreate } };
  },
}));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    static APIError = class extends Error {};
    messages = { create: anthropicCreate };
  },
}));
vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { streamCompletion } from '../../api/lib/llm.js';
import { anthropicModel, openaiModel } from '../../api/lib/models.js';

async function* events(stopReason: string) {
  yield { type: 'message_start', message: { usage: { input_tokens: 1 } } };
  if (stopReason === 'end_turn') yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Day 1' } };
  yield { type: 'message_delta', usage: { output_tokens: 1 }, delta: { stop_reason: stopReason } };
}

async function run(): Promise<string> {
  let out = '';
  for await (const chunk of streamCompletion([{ role: 'user', content: 'plan' }], { maxTokens: 7000, temperature: 0.7 })) out += chunk;
  return out;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('LLM_PROVIDER', 'openai');
  vi.stubEnv('LLM_FALLBACK_PROVIDER', 'anthropic');
  vi.stubEnv('OPENAI_FALLBACK_MODEL', '');
  vi.stubEnv('ANTHROPIC_MODEL', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('model choice', () => {
  it('ignores a configured model that is shut down, and keeps a working one', () => {
    vi.stubEnv('OPENAI_FALLBACK_MODEL', 'gpt-4o-mini');
    vi.stubEnv('ANTHROPIC_MODEL', 'claude-3-5-haiku-20241022');
    expect(openaiModel()).toBe('gpt-5.4-mini');
    expect(anthropicModel()).toBe('claude-haiku-5-5');
    vi.stubEnv('ANTHROPIC_MODEL', 'claude-sonnet-5-6');
    expect(anthropicModel()).toBe('claude-sonnet-5-6');
  });
});

describe('the two planners', () => {
  it.each([
    ['premium', 'gpt-6.1-terra', 'claude-sonnet-5-6'],
    ['standard', 'gpt-6-luna', 'claude-haiku-5-5'],
  ] as const)('%s writes with %s, and %s when that is down', async (planner, first, backup) => {
    vi.stubEnv('OPENAI_FALLBACK_MODEL', 'gpt-5.4-mini');
    openaiCreate.mockRejectedValue(new FakeAPIError(503));
    anthropicCreate.mockResolvedValue(events('end_turn'));
    for await (const _ of streamCompletion([{ role: 'user', content: 'plan' }], { maxTokens: 100, planner })) void _;
    expect(openaiCreate.mock.calls[0][0]).toMatchObject({ model: first, service_tier: 'fast' });
    expect(anthropicCreate.mock.calls[0][0].model).toBe(backup);
  });

  // Production had LLM_PROVIDER=anthropic, so Sonnet wrote the Premium Planner's trips.
  it('keep their model when another provider is set for the rest', async () => {
    vi.stubEnv('LLM_PROVIDER', 'anthropic');
    vi.stubEnv('LLM_FALLBACK_PROVIDER', 'openai');
    vi.stubEnv('OPENAI_API_KEY', 'k');
    openaiCreate.mockRejectedValue(new FakeAPIError(503));
    anthropicCreate.mockResolvedValue(events('end_turn'));
    for await (const _ of streamCompletion([{ role: 'user', content: 'plan' }], { maxTokens: 100, planner: 'premium' })) void _;
    expect(openaiCreate.mock.calls[0][0].model).toBe('gpt-6.1-terra');
    expect(anthropicCreate.mock.calls[0][0].model).toBe('claude-sonnet-5-6');
  });
});

describe('OpenAI thinking', () => {
  // GPT-6 models think by default, and then answer 400 to a custom temperature.
  it.each([
    ['', { reasoning_effort: 'none', temperature: 0.7, max_completion_tokens: 7000 }],
    ['low', { reasoning_effort: 'low', max_completion_tokens: 15000 }],
  ])('effort "%s" sends a request the model accepts', async (setting, wanted) => {
    vi.stubEnv('OPENAI_REASONING_EFFORT', setting);
    openaiCreate.mockResolvedValue((async function* () {})());
    await run();
    const { reasoning_effort, temperature, max_completion_tokens } = openaiCreate.mock.calls[0][0];
    expect(openaiCreate.mock.calls[0][0]).not.toHaveProperty('service_tier');
    expect(JSON.parse(JSON.stringify({ reasoning_effort, temperature, max_completion_tokens }))).toEqual(wanted);
  });
});

it.each([
  ['gpt-6-luna', '', 'fast'],
  ['gpt-6-luna', 'default', undefined],
  ['gpt-5.4-mini', '', undefined],
])('%s with tier setting "%s" uses %s', async (model, setting, tier) => {
  vi.stubEnv('OPENAI_FALLBACK_MODEL', model);
  vi.stubEnv('OPENAI_SERVICE_TIER', setting);
  openaiCreate.mockResolvedValue((async function* () {})());
  await run();
  expect(openaiCreate.mock.calls[0][0].service_tier).toBe(tier);
});

it.each([
  ['gemini', { model: 'gemini-3.5-flash-lite', reasoning_effort: 'minimal', max_tokens: 8100 }, 'json_schema'],
  ['deepseek', { model: 'deepseek-flash', reasoning_effort: 'none', max_tokens: 100 }, 'json_object'],
  ['meta', { model: 'muse-ember-1.1', reasoning_effort: 'minimal', max_completion_tokens: 8100 }, 'json_schema'],
])('asks %s in the way it understands', async (provider, wanted, format) => {
  vi.stubEnv('LLM_PROVIDER', provider);
  openaiCreate.mockResolvedValue((async function* () { yield { choices: [{ delta: { content: 'Day 1' } }] }; })());
  const schema = { name: 'day', schema: { type: 'object' } };
  let out = '';
  for await (const chunk of streamCompletion([{ role: 'system', content: 'Rules.' }, { role: 'user', content: 'plan' }], { maxTokens: 100, temperature: 0.7, schema })) out += chunk;
  expect(out).toBe('Day 1');
  const request = openaiCreate.mock.calls[0][0];
  expect(request).toMatchObject({ ...wanted, response_format: { type: format } });
  expect(request.messages[0].content.includes('"type":"object"')).toBe(format === 'json_object');
});

describe('streamCompletion backup', () => {
  it.each([404, 429, 503])('uses the backup when the main provider answers %i', async (status) => {
    openaiCreate.mockRejectedValue(new FakeAPIError(status));
    anthropicCreate.mockResolvedValue(events('end_turn'));
    expect(await run()).toBe('Day 1');
    const request = anthropicCreate.mock.calls[0][0];
    // Current Claude models answer 400 to a custom temperature.
    expect(request).not.toHaveProperty('temperature');
    expect(request.max_tokens).toBeGreaterThan(7000);
  });

  it.each([['claude-haiku-5-5', { type: 'disabled' }], ['claude-sonnet-5-6', undefined]])('%s gets thinking %o', async (model, thinking) => {
    vi.stubEnv('LLM_PROVIDER', 'anthropic');
    vi.stubEnv('ANTHROPIC_MODEL', model);
    anthropicCreate.mockResolvedValue(events('end_turn'));
    await run();
    expect(anthropicCreate.mock.calls[0][0].thinking).toEqual(thinking);
  });

  it('holds both providers to the schema', async () => {
    const schema = { name: 'day', schema: { type: 'object' } };
    openaiCreate.mockRejectedValue(new FakeAPIError(503));
    anthropicCreate.mockResolvedValue(events('end_turn'));
    for await (const _ of streamCompletion([{ role: 'user', content: 'plan' }], { maxTokens: 100, schema })) void _;
    expect(openaiCreate.mock.calls[0][0].response_format).toEqual({
      type: 'json_schema', json_schema: { ...schema, strict: true },
    });
    expect(anthropicCreate.mock.calls[0][0].output_config.format).toEqual({ type: 'json_schema', schema: schema.schema });
  });

  it('does not switch on a bad request', async () => {
    openaiCreate.mockRejectedValue(new FakeAPIError(400));
    await expect(run()).rejects.toThrow('status 400');
    expect(anthropicCreate).not.toHaveBeenCalled();
  });

  it('reports a refusal instead of an empty trip', async () => {
    openaiCreate.mockRejectedValue(new FakeAPIError(503));
    anthropicCreate.mockResolvedValue(events('refusal'));
    await expect(run()).rejects.toThrow('declined');
  });
});

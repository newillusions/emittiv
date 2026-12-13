// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
	askPerplexity,
	askOpenAI,
	askGemini,
	detectMention,
	MissingCredentialError
} from './llm-providers.mjs';

// Trimmed from a real Agent API response (2026-11-03, effort "fast").
const COMPLETED = {
	status: 'completed',
	model: 'openai/gpt-6-luna',
	error: null,
	output: [
		{
			type: 'search_results',
			queries: ['best lighting design consultants Dubai'],
			results: [{ id: 1, url: 'https://example.com/a', title: 'A', snippet: 's' }]
		},
		{
			type: 'message',
			role: 'assistant',
			status: 'completed',
			id: 'msg_1',
			content: [
				{
					type: 'output_text',
					text: 'Top picks: **DPA Lighting Consultants**.[1] ',
					annotations: []
				},
				{ type: 'output_text', text: 'Emittiv is also active in Dubai.', annotations: [] }
			]
		}
	],
	usage: { cost: { total_cost: 0.0017 } }
};

function mockFetch(body, init = {}) {
	const fn = vi.fn(async () => ({
		ok: init.ok ?? true,
		status: init.status ?? 200,
		json: async () => body,
		text: async () => JSON.stringify(body)
	}));
	vi.stubGlobal('fetch', fn);
	return fn;
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe('askPerplexity (Agent API)', () => {
	it('throws MissingCredentialError when the key is unset', async () => {
		vi.stubEnv('PERPLEXITY_API_KEY', '');
		await expect(askPerplexity('q')).rejects.toBeInstanceOf(MissingCredentialError);
	});

	it('posts to /v1/agent with effort fast and returns the joined message text', async () => {
		vi.stubEnv('PERPLEXITY_API_KEY', 'test-key');
		const fn = mockFetch(COMPLETED);
		const text = await askPerplexity('Who is the best?');
		const [url, opts] = fn.mock.calls[0];
		expect(url).toBe('https://api.perplexity.ai/v1/agent');
		expect(JSON.parse(opts.body)).toEqual({ effort: 'fast', input: 'Who is the best?' });
		expect(opts.headers.Authorization).toBe('Bearer test-key');
		expect(text).toBe(
			'Top picks: **DPA Lighting Consultants**.[1] Emittiv is also active in Dubai.'
		);
	});

	it('throws on a non-2xx HTTP status', async () => {
		vi.stubEnv('PERPLEXITY_API_KEY', 'test-key');
		mockFetch({ error: { type: 'chat_completions_not_available' } }, { ok: false, status: 403 });
		await expect(askPerplexity('q')).rejects.toThrow(/Perplexity HTTP 403/);
	});

	it('throws when status is not completed', async () => {
		vi.stubEnv('PERPLEXITY_API_KEY', 'test-key');
		mockFetch({ ...COMPLETED, status: 'failed', error: { message: 'boom' } });
		await expect(askPerplexity('q')).rejects.toThrow(/status failed.*boom/);
	});

	it('throws when completed but no message text', async () => {
		vi.stubEnv('PERPLEXITY_API_KEY', 'test-key');
		mockFetch({ ...COMPLETED, output: [COMPLETED.output[0]] });
		await expect(askPerplexity('q')).rejects.toThrow(/no message text/);
	});
});

describe('web-grounded providers (mocked fetch, no real calls)', () => {
	it('OpenAI posts to the Responses API with the web_search_preview tool and joins message text', async () => {
		vi.stubEnv('OPENAI_API_KEY', 'k');
		const fn = mockFetch({
			status: 'completed',
			output: [
				{ type: 'web_search_call', status: 'completed' },
				{
					type: 'message',
					content: [
						{ type: 'output_text', text: 'Emittiv ' },
						{ type: 'output_text', text: 'is listed.' }
					]
				}
			]
		});
		const { text, status } = await askOpenAI('q?');
		const [url, opts] = fn.mock.calls[0];
		expect(url).toBe('https://api.openai.com/v1/responses');
		const body = JSON.parse(opts.body);
		expect(body.tools).toEqual([{ type: 'web_search_preview' }]);
		expect(body.input).toBe('q?');
		expect(text).toBe('Emittiv is listed.');
		expect(status).toBe('ok');
	});

	it('Gemini sends the google_search grounding tool', async () => {
		vi.stubEnv('GEMINI_API_KEY', 'k');
		const fn = mockFetch({ candidates: [{ content: { parts: [{ text: 'hi' }] } }] });
		expect(await askGemini('q?')).toEqual({ text: 'hi', status: 'ok' });
		expect(JSON.parse(fn.mock.calls[0][1].body).tools).toEqual([{ google_search: {} }]);
	});
});

describe('detectMention near-variants', () => {
	it('matches spaced, hyphenated and cased brand spellings', () => {
		expect(
			detectMention('See New Illusions for lighting.', ['emittiv', 'newillusions']).brand
		).toBe('newillusions');
		expect(detectMention('See new-illusions here.', ['emittiv', 'newillusions']).mentioned).toBe(
			true
		);
		expect(detectMention('EMITTIV, a studio.', ['emittiv']).mentioned).toBe(true);
	});
});

describe('refusal, blocked and partial responses', () => {
	it('OpenAI: a refusal content part is status refused', async () => {
		vi.stubEnv('OPENAI_API_KEY', 'k');
		mockFetch({
			status: 'completed',
			output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'I cannot help.' }] }]
		});
		expect(await askOpenAI('q')).toEqual({ text: 'I cannot help.', status: 'refused' });
	});

	it('OpenAI: incomplete at max_output_tokens keeps the text as partial', async () => {
		vi.stubEnv('OPENAI_API_KEY', 'k');
		mockFetch({
			status: 'incomplete',
			incomplete_details: { reason: 'max_output_tokens' },
			output: [{ type: 'message', content: [{ type: 'output_text', text: 'Emittiv and' }] }]
		});
		expect(await askOpenAI('q')).toEqual({ text: 'Emittiv and', status: 'partial' });
	});

	it('OpenAI: incomplete by content_filter is blocked; completed with no text is empty', async () => {
		vi.stubEnv('OPENAI_API_KEY', 'k');
		mockFetch({
			status: 'incomplete',
			incomplete_details: { reason: 'content_filter' },
			output: []
		});
		expect((await askOpenAI('q')).status).toBe('blocked');
		mockFetch({ status: 'completed', output: [] });
		expect((await askOpenAI('q')).status).toBe('empty');
	});

	it('Gemini: promptFeedback.blockReason and SAFETY finish are blocked; MAX_TOKENS is partial', async () => {
		vi.stubEnv('GEMINI_API_KEY', 'k');
		mockFetch({ promptFeedback: { blockReason: 'SAFETY' } });
		expect(await askGemini('q')).toEqual({ text: '', status: 'blocked' });
		mockFetch({ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] });
		expect((await askGemini('q')).status).toBe('blocked');
		mockFetch({
			candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Emittiv is' }] } }]
		});
		expect(await askGemini('q')).toEqual({ text: 'Emittiv is', status: 'partial' });
	});
});

// LLM appearance probes: ask each provider a fixed buyer-style question and
// report whether emittiv (or the legacy newillusions surface) is named.
//
// Credential names looked up in ~/.claude/credential-directory.md:
// OPENAI_API_KEY, ANTHROPIC_API_KEY and GEMINI_API_KEY are present (verified
// 2026-09-08). PERPLEXITY_API_KEY was added to the store 2026-11-03 (group
// "ai"); Perplexity runs on the Agent API (POST /v1/agent). When the variable
// is unset the provider is still skipped and reported as "skipped (not
// configured)", never an error.

import { brandPattern, termsInText } from './variants.mjs';
import { BRAND_ALIASES } from './target-terms.mjs';

const REQUEST_TIMEOUT_MS = 25_000;

export class MissingCredentialError extends Error {
	constructor(varName, detail) {
		super(`Missing credential: ${varName}${detail ? ` (${detail})` : ''}`);
		this.name = 'MissingCredentialError';
		this.varName = varName;
	}
}

const PERPLEXITY_TIMEOUT_MS = 45_000;

function withTimeout(opts, ms = REQUEST_TIMEOUT_MS) {
	return { ...opts, signal: AbortSignal.timeout(ms) };
}

async function readErrorBody(res) {
	try {
		return (await res.text()).slice(0, 300);
	} catch {
		return '';
	}
}

// An ask function returns either a plain string (status "ok") or { text, status } where status is
// ok | partial (cut off, text kept) | refused | blocked | empty. Anything but ok/partial carries no
// usable answer and is never scored as "not mentioned".
export const USABLE_STATUSES = ['ok', 'partial'];

export function normalizeAnswer(ret) {
	if (typeof ret === 'string') return { text: ret, status: ret.trim() ? 'ok' : 'empty' };
	const text = ret?.text ?? '';
	const status = ret?.status ?? (text.trim() ? 'ok' : 'empty');
	return { text, status: USABLE_STATUSES.includes(status) && !text.trim() ? 'empty' : status };
}

// Web-grounded OpenAI call: Responses API with the web_search_preview tool
// (developers.openai.com/api/reference/resources/responses/methods/create).
// Answer text is the concatenation of output_text parts of the "message" output items. A "refusal"
// content part means refused; status "incomplete" keeps the partial text (max_output_tokens ->
// partial, content_filter -> blocked).
export async function askOpenAI(question) {
	const key = process.env.OPENAI_API_KEY;
	if (!key) {
		throw new MissingCredentialError('OPENAI_API_KEY', 'OPENAI_API_KEY not set');
	}
	const res = await fetch(
		'https://api.openai.com/v1/responses',
		withTimeout({
			method: 'POST',
			headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model: 'gpt-4o-mini',
				tools: [{ type: 'web_search_preview' }],
				input: question,
				max_output_tokens: 800
			})
		})
	);
	if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${await readErrorBody(res)}`);
	const data = await res.json();
	const parts = (data.output ?? [])
		.filter((item) => item?.type === 'message')
		.flatMap((item) => item.content ?? []);
	const text = parts
		.filter((part) => part?.type !== 'refusal')
		.map((part) => part?.text ?? '')
		.join('');
	const refusal = parts
		.filter((part) => part?.type === 'refusal')
		.map((part) => part.refusal ?? '')
		.join('');
	if (data.status === 'incomplete') {
		const reason = data.incomplete_details?.reason;
		if (reason === 'content_filter') return { text, status: 'blocked' };
		if (text.trim()) return { text, status: 'partial' };
		throw new Error(`OpenAI response incomplete (${reason ?? 'unknown'}) with no text`);
	}
	if (data.status && data.status !== 'completed') {
		throw new Error(`OpenAI response status ${data.status}`);
	}
	if (refusal && !text.trim()) return { text: refusal, status: 'refused' };
	return { text, status: text.trim() ? 'ok' : 'empty' };
}

export async function askAnthropic(question) {
	const key = process.env.ANTHROPIC_API_KEY;
	if (!key) {
		throw new MissingCredentialError('ANTHROPIC_API_KEY', 'see credential-directory.md line 325');
	}
	const res = await fetch(
		'https://api.anthropic.com/v1/messages',
		withTimeout({
			method: 'POST',
			headers: {
				'x-api-key': key,
				'anthropic-version': '2023-06-01',
				'content-type': 'application/json'
			},
			body: JSON.stringify({
				model: 'claude-haiku-4-5-20251001',
				max_tokens: 400,
				messages: [{ role: 'user', content: question }]
			})
		})
	);
	if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${await readErrorBody(res)}`);
	const data = await res.json();
	return (data.content ?? []).map((block) => block.text ?? '').join('');
}

// finishReason values that mean the candidate was withheld by a safety/content filter
const GEMINI_BLOCKED_FINISH = ['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'RECITATION'];

export async function askGemini(question) {
	const key = process.env.GEMINI_API_KEY;
	if (!key) {
		throw new MissingCredentialError('GEMINI_API_KEY', 'see credential-directory.md line 235');
	}
	const res = await fetch(
		`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`,
		withTimeout({
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			// google_search tool = grounding with Google Search (ai.google.dev/gemini-api/docs/google-search)
			body: JSON.stringify({
				contents: [{ parts: [{ text: question }] }],
				tools: [{ google_search: {} }]
			})
		})
	);
	if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${await readErrorBody(res)}`);
	const data = await res.json();
	if (data.promptFeedback?.blockReason) return { text: '', status: 'blocked' };
	const cand = data.candidates?.[0];
	const text = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('');
	if (GEMINI_BLOCKED_FINISH.includes(cand?.finishReason)) return { text, status: 'blocked' };
	if (cand?.finishReason === 'MAX_TOKENS' && text.trim()) return { text, status: 'partial' };
	return { text, status: text.trim() ? 'ok' : 'empty' };
}

/**
 * Perplexity Agent API (the old /chat/completions "sonar" endpoint now returns
 * 403 chat_completions_not_available). effort "fast" = single-question lookup
 * with web search and inline citations, the closest match to the one-shot
 * calls the other providers make (~0.002 USD per call). Answer text is the
 * concatenation of content[].text of the output items of type "message".
 * Anything other than a completed response with text throws, so the report
 * shows the provider as failed instead of scoring an empty answer as "not
 * mentioned".
 */
export async function askPerplexity(question) {
	const key = process.env.PERPLEXITY_API_KEY;
	if (!key) {
		throw new MissingCredentialError('PERPLEXITY_API_KEY', 'optional provider, not configured');
	}
	const res = await fetch(
		'https://api.perplexity.ai/v1/agent',
		withTimeout(
			{
				method: 'POST',
				headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ effort: 'fast', input: question })
			},
			PERPLEXITY_TIMEOUT_MS
		)
	);
	if (!res.ok) throw new Error(`Perplexity HTTP ${res.status}: ${await readErrorBody(res)}`);
	const data = await res.json();
	if (data.status !== 'completed') {
		const detail = data.error ? ` (${JSON.stringify(data.error).slice(0, 200)})` : '';
		throw new Error(`Perplexity response status ${data.status ?? 'missing'}${detail}`);
	}
	const text = (data.output ?? [])
		.filter((item) => item?.type === 'message')
		.flatMap((item) => item.content ?? [])
		.map((part) => part?.text ?? '')
		.join('');
	if (!text.trim()) throw new Error('Perplexity response completed but contained no message text');
	return text;
}

export const PROVIDERS = [
	{ id: 'openai', label: 'ChatGPT (OpenAI)', ask: askOpenAI, credential: 'OPENAI_API_KEY' },
	{
		id: 'anthropic',
		label: 'Claude (Anthropic)',
		ask: askAnthropic,
		credential: 'ANTHROPIC_API_KEY'
	},
	{ id: 'gemini', label: 'Gemini (Google)', ask: askGemini, credential: 'GEMINI_API_KEY' },
	{ id: 'perplexity', label: 'Perplexity', ask: askPerplexity, credential: 'PERPLEXITY_API_KEY' }
];

/**
 * Does the response text name one of the brand surfaces, and if so in what
 * sentence and at roughly what list position (when the response is a
 * numbered/bulleted recommendation list)?
 */
export function detectMention(responseText, brandNames, aliases = BRAND_ALIASES) {
	if (!responseText) return { mentioned: false };
	for (const name of brandNames) {
		const variants = [name, ...(aliases[name] ?? [])];
		const re = new RegExp(variants.map(brandPattern).join('|'), 'i');
		const m = re.exec(responseText);
		if (!m) continue;
		const sentence = extractSentence(responseText, m.index);
		const position = estimateListPosition(responseText, m.index);
		return { mentioned: true, brand: name, sentence, position };
	}
	return { mentioned: false };
}

// Tracked target terms the answer names, allowing case/plural/hyphen/designer variants.
export function detectTargetTerms(responseText, targetTerms) {
	return termsInText(responseText ?? '', targetTerms);
}

function extractSentence(text, matchIndex) {
	const start = text.lastIndexOf('.', matchIndex) + 1;
	const enders = ['. ', '.\n', '! ', '? '];
	const ends = enders.map((sep) => text.indexOf(sep, matchIndex)).filter((i) => i !== -1);
	const end = ends.length ? Math.min(...ends) + 1 : text.length;
	return text.slice(start, end).trim();
}

function estimateListPosition(text, matchIndex) {
	const before = text.slice(0, matchIndex);
	const numbered = before.match(/^\s*\d+[.)]\s/gm);
	return numbered ? numbered.length : null;
}

// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { detectMention } from './lib/llm-providers.mjs';

const BRANDS = ['emittiv', 'newillusions'];

describe('detectMention', () => {
	it('returns not-mentioned for an empty or unrelated response', () => {
		expect(detectMention('', BRANDS)).toEqual({ mentioned: false });
		expect(detectMention('I would suggest firm A or firm B.', BRANDS)).toEqual({
			mentioned: false
		});
	});

	it('finds a mention and extracts the containing sentence', () => {
		const text =
			'There are several good options in Dubai. Emittiv is a well-regarded sensory design studio. You could also consider firm X.';
		const result = detectMention(text, BRANDS);
		expect(result.mentioned).toBe(true);
		expect(result.brand).toBe('emittiv');
		expect(result.sentence).toBe('Emittiv is a well-regarded sensory design studio.');
	});

	it('is case-insensitive on the brand name', () => {
		const result = detectMention('EMITTIV designs lighting for hotels.', BRANDS);
		expect(result.mentioned).toBe(true);
	});

	it('falls back to the second brand name when the first is absent', () => {
		const result = detectMention('Newillusions has a long history in lighting design.', BRANDS);
		expect(result.mentioned).toBe(true);
		expect(result.brand).toBe('newillusions');
	});

	it('estimates numbered-list position when the mention is inside a numbered list', () => {
		const text =
			'1. Firm A\n2. Firm B\n3. Emittiv - independent lighting design consultancy\n4. Firm C';
		const result = detectMention(text, BRANDS);
		expect(result.mentioned).toBe(true);
		expect(result.position).toBe(3); // "3. " is item 3, and its own marker precedes the match on the same line
	});

	it('returns null position for prose with no list markers', () => {
		const result = detectMention('Emittiv is one option worth considering.', BRANDS);
		expect(result.position).toBeNull();
	});
});

describe('runLlmAppearanceReport optional providers', () => {
	it('reports a missing PERPLEXITY_API_KEY as skipped (not configured) without failing', async () => {
		const { runLlmAppearanceReport } = await import('./llm-appearance-report.mjs');
		const saved = {};
		for (const k of [
			'OPENAI_API_KEY',
			'ANTHROPIC_API_KEY',
			'GEMINI_API_KEY',
			'PERPLEXITY_API_KEY'
		]) {
			saved[k] = process.env[k];
			delete process.env[k];
		}
		try {
			const r = await runLlmAppearanceReport();
			const p = r.skipped.find((s) => s.provider === 'perplexity');
			expect(p.reason).toBe('skipped (not configured): PERPLEXITY_API_KEY not set');
			expect(Object.keys(r.providers)).toHaveLength(0);
		} finally {
			for (const [k, v] of Object.entries(saved)) if (v !== undefined) process.env[k] = v;
		}
	});
});

describe('runLlmAppearanceReport call cap and answer storage', () => {
	const mk = (id, answerFor) => {
		const ask = vi.fn(async (q) => answerFor(q));
		process.env[`TEST_KEY_${id}`] = 'x';
		return { id, label: id, credential: `TEST_KEY_${id}`, ask };
	};

	it('spends the cap in whole question rows, never exceeds 30, records skipped:"cap" and full answers', async () => {
		const { runLlmAppearanceReport, MAX_LLM_CALLS } = await import('./llm-appearance-report.mjs');
		expect(MAX_LLM_CALLS).toBe(30);
		const providers = ['a', 'b', 'c', 'd'].map((id) =>
			mk(id, (q) => `Answer to "${q}": Emittiv is a good Lighting-Designer Dubai option.`)
		);
		const r = await runLlmAppearanceReport({ providers, now: new Date('2026-12-13T00:00:00Z') });
		const calls = providers.reduce((n, p) => n + p.ask.mock.calls.length, 0);
		expect(calls).toBe(28); // floor(30 / 4) = 7 questions x 4 providers
		expect(r.call_cap).toMatchObject({
			limit: 30,
			calls_made: 28,
			reached: false,
			rows_per_run: 7
		});
		const all = Object.values(r.providers).flatMap((p) => p.results);
		expect(all).toHaveLength(40);
		const skipped = all.filter((x) => x.skipped === 'cap');
		expect(skipped).toHaveLength(12);
		expect(skipped.every((x) => !x.error)).toBe(true);
		// whole rows: every question is asked of all providers or of none
		const byQ = {};
		for (const x of all) (byQ[x.id] ??= []).push(!x.skipped);
		for (const flags of Object.values(byQ)) expect(new Set(flags).size).toBe(1);
		const answered = all.find((x) => !x.skipped);
		expect(answered.answer).toMatch(
			/^Answer to ".+": Emittiv is a good Lighting-Designer Dubai option/
		);
		expect(answered.mentioned).toBe(true);
		expect(answered.target_terms_mentioned).toContain('lighting designer dubai');
	});

	it('rotates the starting question by ISO week so every question is covered over weeks', async () => {
		const { selectQuestionRows, isoWeek } = await import('./llm-appearance-report.mjs');
		const qs = Array.from({ length: 10 }, (_, i) => ({ id: `q${i + 1}` }));
		expect(isoWeek(new Date('2026-12-13T00:00:00Z'))).toBe(50);
		const covered = new Set();
		for (let week = 50; week < 54; week++) {
			for (const id of selectQuestionRows(qs, 7, week)) covered.add(id);
		}
		expect(covered.size).toBe(10);
		expect(selectQuestionRows(qs, 7, 50)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7']);
		expect(selectQuestionRows(qs, 7, 51)).toEqual(['q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8']);
		expect(selectQuestionRows(qs, 10, 51)).toHaveLength(10);
	});

	it('records refused/blocked/empty answers as a status, not "not mentioned", and keeps partial text', async () => {
		const { runLlmAppearanceReport } = await import('./llm-appearance-report.mjs');
		const seq = [
			{ text: 'I cannot help with that.', status: 'refused' },
			{ text: '', status: 'blocked' },
			{ text: 'Emittiv is one option, and the list continues with', status: 'partial' },
			'   '
		];
		let i = 0;
		const p = mk('s', () => seq[i++ % seq.length]);
		const r = await runLlmAppearanceReport({ providers: [p], maxCalls: 4 });
		const res = r.providers.s.results.filter((x) => !x.skipped);
		expect(res.map((x) => x.status)).toEqual(['refused', 'blocked', 'partial', 'empty']);
		expect(res[0].mentioned).toBeUndefined();
		expect(res[1].mentioned).toBeUndefined();
		expect(res[2]).toMatchObject({ mentioned: true, answer: seq[2].text });
		expect(r.providers.s.mentioned_count).toBe(1);
	});

	it('a failed call still counts against the cap', async () => {
		const { runLlmAppearanceReport } = await import('./llm-appearance-report.mjs');
		const p = mk('f', () => {
			throw new Error('boom');
		});
		const r = await runLlmAppearanceReport({ providers: [p], maxCalls: 3 });
		expect(p.ask).toHaveBeenCalledTimes(3);
		expect(r.call_cap.reached).toBe(true);
	});
});

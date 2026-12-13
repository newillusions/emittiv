// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { buildMarkdownReport, buildSubject, isUnchanged } from './lib/report-format.mjs';

function gscFixture(overrides = {}) {
	return {
		generated_at: '2026-09-07T05:00:00.000Z',
		site: 'sc-domain:emittiv.com',
		windows: {
			'7d': {
				startDate: '2026-08-28',
				endDate: '2026-09-04',
				totals: { clicks: 15, impressions: 200 },
				by_query: [],
				by_page: [],
				target_terms: [
					{
						term: 'lighting design consultant dubai',
						found: true,
						clicks: 4,
						impressions: 62,
						ctr: 0.0645,
						position: 8.3
					},
					{
						term: 'sensory design studio dubai',
						found: false,
						clicks: 0,
						impressions: 0,
						ctr: 0,
						position: null
					}
				]
			},
			'28d': {
				startDate: '2026-08-10',
				endDate: '2026-09-04',
				totals: { clicks: 60, impressions: 900 },
				by_query: [],
				by_page: [],
				target_terms: []
			}
		},
		...overrides
	};
}

function llmFixture(overrides = {}) {
	return {
		generated_at: '2026-09-07T05:00:00.000Z',
		brands: ['emittiv', 'newillusions'],
		providers: {
			anthropic: {
				provider: 'anthropic',
				label: 'Claude (Anthropic)',
				mentioned_count: 1,
				total_questions: 2,
				results: [
					{
						id: 'q1',
						question: 'Who are the best architectural lighting design consultants in Dubai?',
						mentioned: true,
						brand: 'emittiv',
						sentence: 'Emittiv is a well-regarded sensory design studio in Dubai.',
						position: 1
					},
					{ id: 'q2', question: 'Who provides show control in the GCC?', mentioned: false }
				]
			}
		},
		skipped: [
			{
				provider: 'openai',
				label: 'ChatGPT (OpenAI)',
				reason: 'skipped (not configured): OPENAI_API_KEY not set'
			}
		],
		...overrides
	};
}

describe('buildMarkdownReport', () => {
	it('includes a headline, why-it-matters line, and both tables', () => {
		const md = buildMarkdownReport({ gsc: gscFixture(), prevGsc: null, llm: llmFixture() });
		expect(md).toContain('**Headline:**');
		expect(md).toContain('**Why it matters:**');
		expect(md).toContain('## Search positions');
		expect(md).toContain('## LLM appearance panel');
	});

	it('caps bullets at 5', () => {
		const md = buildMarkdownReport({ gsc: gscFixture(), prevGsc: null, llm: llmFixture() });
		const bulletLines = md.split('\n').filter((l) => l.startsWith('- '));
		expect(bulletLines.length).toBeLessThanOrEqual(5);
	});

	it('lists every tracked target term in the positions table, found or not', () => {
		const md = buildMarkdownReport({ gsc: gscFixture(), prevGsc: null, llm: llmFixture() });
		expect(md).toContain('lighting design consultant dubai');
		expect(md).toContain('sensory design studio dubai');
	});

	it('reports skipped providers by name', () => {
		const md = buildMarkdownReport({ gsc: gscFixture(), prevGsc: null, llm: llmFixture() });
		expect(md).toContain('ChatGPT (OpenAI)');
		expect(md).toContain('not configured, not an error');
	});

	it('degrades gracefully when GSC failed entirely', () => {
		const gsc = {
			generated_at: 'x',
			site: 'sc-domain:emittiv.com',
			error: {
				type: 'missing_credential',
				message: 'Missing credential: GOOGLE_APPLICATION_CREDENTIALS'
			}
		};
		const md = buildMarkdownReport({ gsc, prevGsc: null, llm: llmFixture() });
		expect(md).toContain('Search Console data unavailable');
		expect(md).not.toMatch(/undefined/);
	});

	it('shows a week-over-week delta arrow when a previous report improved position', () => {
		const prevGsc = gscFixture({
			windows: {
				'7d': {
					...gscFixture().windows['7d'],
					target_terms: [
						{
							term: 'lighting design consultant dubai',
							found: true,
							clicks: 2,
							impressions: 40,
							ctr: 0.05,
							position: 12.0
						}
					]
				}
			}
		});
		const md = buildMarkdownReport({ gsc: gscFixture(), prevGsc, llm: llmFixture() });
		// current position 8.3 vs previous 12.0 -> improved (lower is better) -> up arrow
		expect(md).toContain('▲');
	});
});

describe('compact mail body', () => {
	it('drops zero-impression rows and the term list, keeps a count', () => {
		const md = buildMarkdownReport(
			{ gsc: gscFixture(), prevGsc: null, llm: llmFixture() },
			{ compact: true }
		);
		expect(md).toContain('lighting design consultant dubai');
		expect(md).not.toContain('sensory design studio dubai');
		expect(md).toContain('1 of 2 tracked terms');
		expect(md).not.toContain('No impressions yet for');
	});

	it('shows only named LLM answers and counts the rest', () => {
		const md = buildMarkdownReport(
			{ gsc: gscFixture(), prevGsc: null, llm: llmFixture() },
			{ compact: true }
		);
		expect(md).toContain('Emittiv is a well-regarded');
		expect(md).not.toContain('Who provides show control in the GCC?');
		expect(md).toContain('1 other answer(s) did not name emittiv');
	});

	it('the default (attached) report still lists every term', () => {
		const md = buildMarkdownReport({ gsc: gscFixture(), prevGsc: null, llm: llmFixture() });
		expect(md).toContain('sensory design studio dubai');
		expect(md).toContain('Who provides show control in the GCC?');
	});
});

describe('buildSubject', () => {
	it('states clicks and AI mentions', () => {
		expect(buildSubject({ gsc: gscFixture(), llm: llmFixture() })).toBe(
			'Website weekly: 15 clicks, 1 AI mention of 2 answered'
		);
	});
	it('names a missing half instead of printing undefined', () => {
		const gsc = { error: { message: 'x' } };
		expect(buildSubject({ gsc, llm: null })).toBe(
			'Website weekly: Search Console unavailable, AI check did not run'
		);
	});
});

describe('isUnchanged', () => {
	it('is true only when every shown number matches last week', () => {
		const a = {
			gsc: gscFixture(),
			prevGsc: gscFixture(),
			llm: llmFixture(),
			prevLlm: llmFixture()
		};
		expect(isUnchanged(a)).toBe(true);
		const moved = gscFixture();
		moved.windows['7d'].target_terms[0].position = 7.9;
		expect(isUnchanged({ ...a, gsc: moved })).toBe(false);
		const more = llmFixture();
		more.providers.anthropic.mentioned_count = 2;
		more.providers.anthropic.results[1].mentioned = true;
		expect(isUnchanged({ ...a, llm: more })).toBe(false);
	});
	it('is never true without a previous report or with an error', () => {
		expect(
			isUnchanged({ gsc: gscFixture(), prevGsc: null, llm: llmFixture(), prevLlm: llmFixture() })
		).toBe(false);
		expect(
			isUnchanged({
				gsc: { error: {} },
				prevGsc: gscFixture(),
				llm: llmFixture(),
				prevLlm: llmFixture()
			})
		).toBe(false);
	});
});

describe('cap skips and unanswered statuses in the weekly mail', () => {
	const llm = {
		providers: {
			p: {
				label: 'P',
				mentioned_count: 1,
				total_questions: 5,
				results: [
					{
						id: 'q1',
						question: 'Q1',
						mentioned: true,
						brand: 'emittiv',
						sentence: 'S',
						status: 'ok'
					},
					{ id: 'q2', question: 'Q2', status: 'refused', answer: 'no' },
					{ id: 'q3', question: 'Q3', error: 'boom' },
					{ id: 'q4', question: 'Q4', skipped: 'cap' },
					{ id: 'q5', question: 'Q5', skipped: 'cap' }
				]
			}
		},
		skipped: []
	};
	it('counts cap skips, refusals and real errors separately', () => {
		const md = buildMarkdownReport({
			gsc: { error: { type: 'x', message: 'y' } },
			prevGsc: null,
			llm
		});
		expect(md).toContain('named in 1 of 1 answered');
		expect(md).toContain('1 call(s) errored');
		expect(md).toContain('1 refused/blocked/empty (not scored)');
		expect(md).toContain('2 not asked (call cap)');
		expect(md).toContain('refused (no answer, not scored)');
		expect(md).not.toContain('| Q4 |');
	});
});

describe('isUnchanged with rotating question rows', () => {
	const pair = (id, mentioned, extra = {}) => ({
		id,
		question: id,
		mentioned,
		status: 'ok',
		...extra
	});
	const llmOf = (results) => ({
		providers: {
			p: { label: 'P', mentioned_count: results.filter((r) => r.mentioned).length, results }
		},
		skipped: []
	});
	const ctx = { gsc: gscFixture(), prevGsc: gscFixture() };

	it('same mention total on different pairs is a change', () => {
		const prev = llmOf([pair('q1', true), pair('q2', false), pair('q3', false)]);
		const cur = llmOf([pair('q1', false), pair('q2', true), pair('q3', false)]);
		expect(isUnchanged({ ...ctx, llm: cur, prevLlm: prev })).toBe(false);
	});
	it('identical pairs are unchanged', () => {
		const rows = () => [pair('q1', true), pair('q2', false)];
		expect(isUnchanged({ ...ctx, llm: llmOf(rows()), prevLlm: llmOf(rows()) })).toBe(true);
	});
	it('a mention outside the overlap with last week is a change; no mention there is unchanged', () => {
		const prev = llmOf([pair('q1', false), pair('q2', false), { id: 'q3', skipped: 'cap' }]);
		const same = llmOf([pair('q1', false), pair('q2', false), { id: 'q3', skipped: 'cap' }]);
		expect(isUnchanged({ ...ctx, llm: same, prevLlm: prev })).toBe(true);
		const rotated = llmOf([pair('q1', false), { id: 'q2', skipped: 'cap' }, pair('q3', true)]);
		expect(isUnchanged({ ...ctx, llm: rotated, prevLlm: prev })).toBe(false);
	});
	it('a rotation with no overlap is a change', () => {
		const prev = llmOf([pair('q1', false), { id: 'q2', skipped: 'cap' }]);
		const cur = llmOf([{ id: 'q1', skipped: 'cap' }, pair('q2', false)]);
		expect(isUnchanged({ ...ctx, llm: cur, prevLlm: prev })).toBe(false);
	});
	it('subject counts only usable answers, not cap skips, errors or refusals', () => {
		const llm = llmOf([
			pair('q1', true),
			{ id: 'q2', skipped: 'cap' },
			{ id: 'q3', error: 'x' },
			{ id: 'q4', status: 'refused' }
		]);
		expect(buildSubject({ gsc: gscFixture(), llm })).toBe(
			'Website weekly: 15 clicks, 1 AI mention of 1 answered'
		);
	});
});

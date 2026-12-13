#!/usr/bin/env node
// Weekly LLM-appearance report: asks each of ChatGPT, Claude, Gemini and
// Perplexity a fixed panel of 10 buyer-style questions and records whether
// emittiv (or the legacy newillusions surface) is named, in what sentence,
// and at roughly what list position. Skips a provider whose credential is
// absent and records the gap rather than guessing a variable name.
//
// One completion per question per provider, no retries; at most MAX_LLM_CALLS (30) calls per
// run in total. The full answer text of every call is stored in the llm-<date>.json output.
//
// Usage: node scripts/monitor/llm-appearance-report.mjs [--out-dir DIR]

import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	PROVIDERS,
	detectMention,
	detectTargetTerms,
	normalizeAnswer,
	USABLE_STATUSES,
	MissingCredentialError
} from './lib/llm-providers.mjs';
import { BUYER_QUESTIONS, BRAND_NAMES, TARGET_QUERIES } from './lib/target-terms.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
export const DEFAULT_DATA_DIR = path.join(REPO_ROOT, 'data', 'monitor');

// Hard ceiling on LLM calls in one weekly run (all providers together). Every attempt counts,
// including failed ones. The panel is spent in whole question rows (floor(cap / providers)
// questions x every provider) so each question is asked of all providers or of none, and the
// first question rotates by ISO week so every question is covered over successive weeks.
export const MAX_LLM_CALLS = 30;

export function isoWeek(date) {
	const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
	d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
	const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
	return Math.ceil(((d - yearStart) / 86_400_000 + 1) / 7);
}

// Ids of the questions asked this run: `rows` consecutive questions starting at the week's offset.
export function selectQuestionRows(questions, rows, week) {
	if (rows >= questions.length) return questions.map((q) => q.id);
	const start = week % questions.length;
	return Array.from({ length: rows }, (_, i) => questions[(start + i) % questions.length].id);
}

export async function runLlmAppearanceReport({
	providers = PROVIDERS,
	maxCalls = MAX_LLM_CALLS,
	now = new Date()
} = {}) {
	const result = {
		generated_at: new Date().toISOString(),
		brands: BRAND_NAMES,
		providers: {},
		skipped: [],
		call_cap: { limit: maxCalls, calls_made: 0, reached: false }
	};
	const active = [];
	for (const provider of providers) {
		if (!process.env[provider.credential]) {
			result.skipped.push({
				provider: provider.id,
				label: provider.label,
				reason: `skipped (not configured): ${provider.credential} not set`
			});
			continue;
		}
		result.providers[provider.id] = {
			provider: provider.id,
			label: provider.label,
			mentioned_count: 0,
			total_questions: BUYER_QUESTIONS.length,
			results: []
		};
		active.push(provider);
	}
	const rows = active.length ? Math.floor(maxCalls / active.length) : 0;
	const selected = new Set(selectQuestionRows(BUYER_QUESTIONS, rows, isoWeek(now)));
	result.call_cap.rows_per_run = Math.min(rows, BUYER_QUESTIONS.length);
	result.call_cap.week = isoWeek(now);
	const dead = new Set();
	for (const q of BUYER_QUESTIONS) {
		for (const provider of active) {
			if (dead.has(provider.id)) continue;
			const entry = result.providers[provider.id];
			const base = { id: q.id, question: q.question };
			if (!selected.has(q.id) || result.call_cap.calls_made >= maxCalls) {
				entry.results.push({ ...base, skipped: 'cap' });
				continue;
			}
			result.call_cap.calls_made += 1;
			try {
				const { text, status } = normalizeAnswer(await provider.ask(q.question));
				if (!USABLE_STATUSES.includes(status)) {
					entry.results.push({ ...base, status, answer: text });
					continue;
				}
				entry.results.push({
					...base,
					status,
					...detectMention(text, BRAND_NAMES),
					target_terms_mentioned: detectTargetTerms(text, TARGET_QUERIES),
					answer: text
				});
			} catch (err) {
				if (err instanceof MissingCredentialError) {
					dead.add(provider.id);
					result.skipped.push({
						provider: provider.id,
						label: provider.label,
						reason: err.message
					});
					delete result.providers[provider.id];
					continue;
				}
				entry.results.push({ ...base, error: err.message });
			}
		}
	}
	// reached = the call budget itself was spent; rows left unasked by the row split are only skipped:'cap'
	result.call_cap.reached = result.call_cap.calls_made >= maxCalls;
	for (const entry of Object.values(result.providers)) {
		entry.mentioned_count = entry.results.filter((r) => r.mentioned).length;
	}
	return result;
}

async function main() {
	const outDirIdx = process.argv.indexOf('--out-dir');
	const outDir = outDirIdx !== -1 ? process.argv[outDirIdx + 1] : DEFAULT_DATA_DIR;
	mkdirSync(outDir, { recursive: true });
	const result = await runLlmAppearanceReport();
	const today = new Date().toISOString().slice(0, 10);
	const outFile = path.join(outDir, `llm-${today}.json`);
	writeFileSync(outFile, JSON.stringify(result, null, 2));
	console.log(`LLM appearance report written: ${outFile}`);
	if (result.skipped.length) {
		console.error(
			`Skipped providers: ${result.skipped.map((s) => `${s.label} (${s.reason})`).join('; ')}`
		);
	}
	return result;
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
	main().catch((err) => {
		console.error('llm-appearance-report.mjs failed:', err);
		process.exitCode = 1;
	});
}

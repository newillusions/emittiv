#!/usr/bin/env node
// Orchestrates the weekly emittiv.com rank + LLM-appearance report:
//   1. Run the GSC report (never throws - records a missing_credential/
//      fetch_failed error field instead so this run still produces the LLM
//      half of the report).
//   2. Run the LLM appearance panel (per-provider; skips absent credentials).
//   3. Load the most recent PRIOR gsc-*.json for week-over-week deltas.
//   4. Build the Smart Brevity markdown report.
//   5. Send it via ~/.claude/scripts/send-report-email.py (HTML + .md
//      attachment, per workspace convention - reports never go as raw
//      markdown in the email body).
//
// Usage: node scripts/monitor/run-weekly.mjs [--to EMAIL] [--dry-run]
//   --test prefixes the email subject with [TEST] (use with --to claude@mjr.email).
//   --dry-run writes the report files but skips the email send (used by CI/tests).

import { writeFileSync, mkdirSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { runGscReport, DEFAULT_DATA_DIR } from './gsc-report.mjs';
import { runLlmAppearanceReport } from './llm-appearance-report.mjs';
import { buildMarkdownReport, buildSubject, isUnchanged } from './lib/report-format.mjs';

const DATA_DIR = DEFAULT_DATA_DIR;
const SEND_SCRIPT = path.join(process.env.HOME ?? '', '.claude', 'scripts', 'send-report-email.py');
const DEFAULT_TO = 'me@martinrobert.me';

/** Find the most recent <prefix>-*.json strictly before `today` (YYYY-MM-DD), if any. */
function findPreviousReport(dataDir, today, prefix) {
	if (!existsSync(dataDir)) return null;
	const files = readdirSync(dataDir)
		.filter((f) => new RegExp(`^${prefix}-\\d{4}-\\d{2}-\\d{2}\\.json$`).test(f))
		.filter((f) => f !== `${prefix}-${today}.json`)
		.sort();
	if (!files.length) return null;
	const latest = files[files.length - 1];
	try {
		return JSON.parse(readFileSync(path.join(dataDir, latest), 'utf8'));
	} catch {
		return null;
	}
}

export function findPreviousGscReport(dataDir, today) {
	return findPreviousReport(dataDir, today, 'gsc');
}

export function findPreviousLlmReport(dataDir, today) {
	return findPreviousReport(dataDir, today, 'llm');
}

// An unchanged week is not mailed, except one one-line mail in the first 7 days of the month so silence is not
// mistaken for a dead job.
export function shouldSendUnchanged(today) {
	return Number(today.slice(8, 10)) <= 7;
}

export async function runWeekly({ to = DEFAULT_TO, dryRun = false, test = false } = {}) {
	mkdirSync(DATA_DIR, { recursive: true });
	const today = new Date().toISOString().slice(0, 10);

	const prevGsc = findPreviousGscReport(DATA_DIR, today);
	const prevLlm = findPreviousLlmReport(DATA_DIR, today);

	const [gsc, llm] = await Promise.all([runGscReport(), runLlmAppearanceReport()]);

	writeFileSync(path.join(DATA_DIR, `gsc-${today}.json`), JSON.stringify(gsc, null, 2));
	writeFileSync(path.join(DATA_DIR, `llm-${today}.json`), JSON.stringify(llm, null, 2));

	// The full report (every tracked term, every answer) is the attachment; the mail body is the compact version.
	const reportPath = path.join(DATA_DIR, `report-${today}.md`);
	writeFileSync(reportPath, buildMarkdownReport({ gsc, prevGsc, llm }));
	const unchanged = isUnchanged({ gsc, prevGsc, llm, prevLlm });
	const mailPath = path.join(DATA_DIR, `report-${today}-mail.md`);
	writeFileSync(
		mailPath,
		unchanged
			? '**No change since last week:** same Search Console numbers and the same AI mention count. The full report is attached.\n'
			: buildMarkdownReport({ gsc, prevGsc, llm }, { compact: true })
	);
	const subject = unchanged ? 'Website weekly: no change' : buildSubject({ gsc, llm });

	let emailResult = { sent: false, reason: 'dry-run' };
	if (!dryRun) {
		if (unchanged && !shouldSendUnchanged(today)) {
			emailResult = {
				sent: false,
				skipped: true,
				reason: 'unchanged week, not mailed (monthly one-liner only)'
			};
		} else if (!existsSync(SEND_SCRIPT)) {
			emailResult = { sent: false, reason: `send-report-email.py not found at ${SEND_SCRIPT}` };
		} else {
			try {
				const out = execFileSync(
					'python3',
					[
						SEND_SCRIPT,
						'--to',
						to,
						'--subject',
						(test ? '[TEST] ' : '') + subject,
						'--md',
						mailPath,
						'--attach',
						reportPath
					],
					{ encoding: 'utf8', timeout: 30_000 }
				);
				emailResult = { sent: true, output: out.trim() };
			} catch (err) {
				emailResult = {
					sent: false,
					reason: err.stderr ? err.stderr.toString().trim() : err.message
				};
			}
		}
	}

	return { gsc, llm, reportPath, mailPath, subject, emailResult };
}

function parseArgs(argv) {
	const to = argv.includes('--to') ? argv[argv.indexOf('--to') + 1] : undefined;
	const dryRun = argv.includes('--dry-run');
	return { to, dryRun, test: argv.includes('--test') };
}

const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
	const opts = parseArgs(process.argv.slice(2));
	runWeekly(opts)
		.then((result) => {
			console.log(`Report written: ${result.reportPath}`);
			console.log(
				result.emailResult.sent
					? `Email sent: ${result.emailResult.output}`
					: `Email NOT sent: ${result.emailResult.reason}`
			);
			if (!result.emailResult.sent && !result.emailResult.skipped && !opts.dryRun)
				process.exitCode = 1;
		})
		.catch((err) => {
			console.error('run-weekly.mjs failed:', err);
			process.exitCode = 1;
		});
}

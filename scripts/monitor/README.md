# Weekly rank + LLM-appearance monitor

Measures the outcome of the AEO work shipped in PR #7 (FAQPage JSON-LD + `static/llms.txt`,
merged 2026-08-22, commit `0bccc9f`, confirmed live 2026-09-04): does the site rank for its
target terms, and does emittiv get named when an LLM answers a buyer-style question.

## What it does

1. **`gsc-report.mjs`** - pulls Google Search Console data for `sc-domain:emittiv.com`
   (trailing 7 and 28 days: totals, by-query, by-page, and explicit coverage of the tracked
   target terms in `lib/target-terms.mjs`).
2. **`llm-appearance-report.mjs`** - asks ChatGPT, Claude, Gemini and Perplexity a fixed
   panel of 10 buyer-style questions (`lib/target-terms.mjs` `BUYER_QUESTIONS`, each cited
   back to the FAQ question or positioning-doc line it was derived from) and records whether
   emittiv or newillusions is named, in what sentence, and at roughly what list position.
3. **`run-weekly.mjs`** - runs both, loads the most recent prior `gsc-*.json` for
   week-over-week deltas, builds a Smart Brevity markdown report
   (`lib/report-format.mjs`), and emails it via `~/.claude/scripts/send-report-email.py`
   (HTML body + the `.md` attached, per workspace convention - reports never go out as raw
   markdown).

Each run makes at most 30 LLM calls in total (`MAX_LLM_CALLS`; failed calls count). The cap is spent in whole question rows (floor(30 / providers) questions x every provider), starting at a question that rotates by ISO week; unasked questions are recorded as `skipped: 'cap'` (not errors) and counted separately in the mail. Refused, blocked or empty answers carry `status` and are not scored as "not mentioned"; an OpenAI/Gemini answer cut off at the token limit keeps its text with `status: 'partial'`. OpenAI and Gemini answers are web-grounded (Responses API `web_search_preview`; Gemini `google_search` tool). `llm-<date>.json` stores the full answer text of every call (`answer`). GSC window totals are the sum of the page-dimension rows; target terms and brand names match near-variants (case, plural, hyphen/space, design/designer).

Raw JSON snapshots land in `data/monitor/` (gitignored - not committed; this repo mirrors to
a public GitHub remote and the raw data includes keyword strategy and LLM completion text).

## Credentials

Looked up in `~/.claude/credential-directory.md` (checked 2026-09-07), never guessed:

| Provider                  | Variable                         | Status                                                                                                                                                                                                                              |
| ------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google Search Console     | `GOOGLE_APPLICATION_CREDENTIALS` | **present, verified working this session** - path to a service-account key JSON (`/Volumes/base/dev/credentials/emittiv-website-07a4cbcb8991.json`), same credential the `.claude/mcp-local/mcp-server-gsc` MCP server already uses |
| Anthropic (Claude)        | `ANTHROPIC_API_KEY`              | **present, verified this session** (`GET /v1/models` -> 200)                                                                                                                                                                        |
| Google AI Studio (Gemini) | `GEMINI_API_KEY`                 | **present, verified this session** (`GET /v1beta/models` -> 200)                                                                                                                                                                    |
| OpenAI (ChatGPT)          | `OPENAI_API_KEY`                 | **present** (credential-directory.md, verified 2026-09-08)                                                                                                                                                                          |
| Perplexity                | `PERPLEXITY_API_KEY`             | **configured 2026-11-03** - Agent API (`POST /v1/agent`, effort `fast`); the old sonar `/chat/completions` endpoint returns 403. Unset = reported as "skipped (not configured)", never an error.                                    |

`llm-appearance-report.mjs` skips a provider whose variable is unset and records the gap in
its `skipped` array and in the emailed report - it never fails the whole run. PERPLEXITY_API_KEY
is in the credential store; the cron run must have it injected (the cron secrets file
below needs that line, or wrap the run with `creds-run.sh PERPLEXITY_API_KEY --`).

## Running it once, interactively

```bash
cd /Volumes/base/dev/claude/e-website
npm install --legacy-peer-deps   # first time only, or after package.json changes
~/.claude/scripts/creds-run.sh GOOGLE_APPLICATION_CREDENTIALS ANTHROPIC_API_KEY GEMINI_API_KEY OPENAI_API_KEY CLAUDE_INBOX_PASSWORD -- \
  bash -c 'export CLAUDE_INBOX_EMAIL=claude@mjr.email; npm run monitor:weekly'
```

`--dry-run` (via `node scripts/monitor/run-weekly.mjs --dry-run`) writes the report files but
skips the email send - used by the test suite and for local iteration.

## Scheduling

Runs as LaunchAgent `com.emittiv.rank-llm-monitor` (Monday 05:00 local), not cron: cron has no
login-keychain session, so `creds-run.sh` could not read the vault and every run since 2026-11-16
failed with "credential PERPLEXITY_API_KEY not found". The plist runs
`creds-run.sh PERPLEXITY_API_KEY -- cron/weekly-rank-llm-monitor.sh`; the other keys still come from
the 0600 `~/.e-website-monitor.env`. Files: `launchd/com.emittiv.rank-llm-monitor.plist`,
`launchd/install.sh [--dry-run]` (lints, removes the crontab job line, bootstraps, prints
`launchctl print`), `launchd/uninstall.sh`. Logs: `~/Library/Logs/rank-llm-monitor/`.

`cron/weekly-rank-llm-monitor.sh --check` verifies the environment and credential presence with no
API call (a full run makes real paid calls to Anthropic, Gemini, OpenAI and Perplexity).

## Target terms and buyer questions

Both lists are sourced, not invented - see the header comment in `lib/target-terms.mjs`:
target search terms come from `claude/e-marketing/strategy/positioning.md` (services +
audiences); the 10 buyer questions are recast from the FAQPage JSON-LD already shipped on
the 5 service pages in PR #7. Case studies are anonymised (`static/llms.txt` "Notes"), so no
buyer question references a real project or client name.

## Tests

`npm test` (vitest) covers: target-term matching against fixture GSC rows, brand-mention
detection (sentence extraction, case-insensitivity, list-position estimation), the
Smart-Brevity report builder (including graceful degradation when GSC has no data), and the
previous-report lookup used for week-over-week deltas.

# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.15.1] - 2026-12-26

### Fixed

- **`start_time`, `duration_ms` and `prompt_id` no longer come from records older than the agent** (tracker f578bc4b). They were read from the transcript's first record. Claude Code can put replayed `queued_command` records before the prompt, with their original timestamps, so a 4 s agent was stored as 44 minutes; those records carry no `promptId`, so `prompt_id` was `null`. The start is now the last user message before the agent's first reply. **What changes for a reader:** the same fields, shorter durations for the affected agents. Rows already in the buffer or the tracker are not corrected; `extract` gives the right value while the transcript exists.
  - *Measured* against the spawn times the hook recorded for 2,600 agents: the old start was more than 2 s off for 450 (worst 16.7 h), the new one for none (worst 1.1 s).
  - *Rejected:* the first user message. The Workflow tool can relay the user's request first, with the time it was typed: 150 of the 2,600 were still wrong.
  - It also feeds the check that decides whether a definition read at stop can be trusted when no spawn was recorded. That check was too strict for the affected agents.
- **Target hashes were lost in every Remote Control session** (tracker e4ec322c). There the hook joins from a mirror folder, `remote-control/<session>/subagents/`, which has the transcript but no `meta.json`, so each target got `hash: null` with "no meta.json for this agent". It now reads the session's own `subagents/` folder. Not a race, as first suspected: a watched spawn wrote `meta.json` 3 s before the capture.
- **`./install.sh --unlink` keeps a hook copy that `@uluops/setup` has pinned**, and says so (tracker 21ed3370). It deleted the files and left the settings entry reporting a pin mismatch.

## [0.15.0] - 2026-12-26

Besides the tag rule, this release resolves the consumer-validate review of it (tracker run #25). Entries marked **exit code** or **output** can affect a script.

### Added

- **`extract -f tracker` emits the buffer entry's `artifacts`** and prints the warnings `buffer list -f tracker` prints. It dropped both silently. `toTrackerFormat` takes the artifacts as an optional fourth argument.
- **A target with no hash is a stderr warning** on every `-f tracker` command. A file missing when the agent started was marked only inside the JSON, although the README promised a warning.
- **`extract`, `find` and `compare` warn when `-p` did not decide the match.** They search that project first and then every project, and returned an agent from another one without saying so. The search is unchanged: ids are unique, so refusing the match would only hide it.
- `LICENSE` (MIT, as `package.json` already declared), and a contents list in the README.

### Changed

- **`[agent:]`, `[run:]` and `[target:]` are read only from the prompt's first non-blank line** (tracker 104a3407). The whole prompt was searched before, so a tag quoted in an argument value, a finding or a pasted report counted as the caller's own. **What breaks:** a prompt that puts a tag on a later line loses it, with no error. Move the tag to the first line; `reconcile --run` reports a missing `[run:]`.
  - *Measured* by replaying 0.14.0 and this version over all 5,417 retained subagent transcripts (2026-12-26). The 2,334 Agent-tool agents read the same. Of the 3,083 Workflow-tool agents, 45 lose a `run_id` they had only because their prompt quoted another agent's report, 358 gain their tags (below), and the rest read the same. Buffer rows already written are not changed.
  - *Rejected:* reading only a run of tags at the very start. Hand-written prompts, this README's example included, put the tags after a sentence.
- **`reconcile` exits 2 on every usage error (exit code).** Commander's own errors (unknown option, missing value) exited 1, which in this command means an agent was lost. Now also refused with 2: an `--expect` that is not all digits (`3o` and `3.9` were read as 3, so a mistyped count could pass), a `--run` value the hook could never have stored, and an unknown `-f` format.
- **`buffer list` and `buffer session` refuse an unknown `-f` format**, and `buffer list` a malformed `--run`, with exit 1 **(exit code)**. The first printed the table, the second `[]`.
- **Batch `extract` exits 1 if any id was missing (exit code).** What was found is still printed. It exited 0 unless every id was missing.
- **`report --current` shows the session it is run in**, from `CLAUDE_CODE_SESSION_ID`, and prints which session that is **(output)**. It took the last entry in the buffer, which can belong to another session or project. Outside Claude Code it uses the newest capture.
- **A nameless agent shows its project as `(project)` in every table (output).** It read as an agent named after the directory in some tables, and as `unknown` in another.
- **`buffer status` labels (output):** `Valid entries` is now `Unexpired entries`; `Unique agents`, always the same number, is gone. `buffer clear` counts "buffer lines", since one agent can have several. The library's `BufferStats` fields are unchanged.
- **Library functions throw a `TypeError` naming the function and argument** when one is missing or has the wrong type. They failed deep inside with "Cannot read properties of undefined", or treated an unknown `provider` as Claude.
- `./install.sh` leaves the hook copy alone when `@uluops/setup` has pinned it. Replacing it stopped capture with a pin mismatch.

### Fixed

- **The hook could approve an Agent call by accident.** It printed `{"decision":"approve"}` for any payload it could not read, and on `PreToolUse` that skips the user's permission prompt. A prompt over 1 MiB, or stdin arriving after the idle timeout, was enough. It now prints a decision only for a payload it parsed as `SubagentStop`. This corrects the 0.14.0 entry, which said nothing is printed when the payload fails to parse: that did not hold for oversized, late or cut-off input.
- **README: the `chmod` command under Persistence removed the execute bit from the spill directory**, so entries spilled under lock contention could not be written, and it missed the log. If you ran the old command, run the new one.
- **README and `examples`: tracker rows go to `save_run`, not `update_run`**, which drops `tokens` and `definition_version`. The caller must add `decision`.
- README, ADRs and doc comments corrected against the code: the `PreToolUse` hook in the setup steps, full-length ids in examples, token samples that add up, `appendToBuffer`'s spill, and the tag rule in ADR-0001. ADR-0003 and ADR-0004 carry dated amendments.
- **Workflow-tool agents whose task arrives in the second message had no `agent_name` tag or `run_id`.** Claude Code can relay the user's request first and send the computed task after it. The hook read only the relay. It now reads the task, and never takes a tag from the relayed request.

## [0.14.0] - 2026-11-27

### Added

- **Artifact capture from `[target:<kind>:<path>]` tags** (effectiveness-analytics spec D40, D67; checklist P4-4). A hand-saved review now records what each agent reviewed, at the revision it started on. The hook declares each tag on **`PreToolUse` for the Agent tool**, before the subagent exists, with `@uluops/sdk-core`'s `describeArtifact` (canonical `repo`, repo-relative `path`, spawn `hash`, convention `revisionOf`), records it by `tool_use_id` in `~/.claude/agent-metrics-targets.jsonl`, and joins it at `SubagentStop` through the subagent's `meta.json` (`toolUseId`). `buffer list -f tracker` emits the result as the agent entry's `artifacts`, which ops-mcp ≥ 0.36.0 accepts. README: "Artifact capture".
  - *Why `PreToolUse`:* a probe on Claude Code 2.1.316 (specs repo, `effectiveness-analytics-evidence/2026-11-27-p4-4-hook-probe/`) found that `SubagentStart` carries no `tool_use_id` and that the subagent's transcript does not exist until that hook returns, so neither can read the prompt at spawn. `PreToolUse` carried the prompt and the id on 4 of 4 spawns.
  - A tag that did not join (no `meta.json`, no record) is still emitted, with `hash: null` and a `hashError` naming the cause. **It is never hashed at stop**, where an edit made during the run would look like the spawn revision. Unknown kinds and paths outside any repository produce no artifact; their causes are kept as `target_errors` and printed by `-f tracker`.
  - **Depends on undocumented Claude Code state** (`subagents/agent-<id>.meta.json`). If a later version drops it, every hand-path artifact carries the `hashError` above: visible, not silent.
- **`npm run check:installed-shape`** (in `prepublishOnly`, with `--control`): runs the hook from a copy of `dist/` with no `node_modules`, as `@uluops/setup` installs it, and requires a hashed artifact.

### Changed

- **First `@uluops/*` code in the package, bundled rather than installed.** sdk-core's artifact functions are the one implementation every writer must share (D57). `@uluops/setup` copies `dist/*.js` without `node_modules`, so a plain import would not resolve in an installed hook. `npm run build` bundles `@uluops/sdk-core/artifacts` (Node built-ins only) into `dist/sdk-core-artifacts.js` with esbuild, and `@uluops/sdk-core` is an exact-pinned **devDependency** (0.21.1, which fixes symlinked targets). Updating sdk-core therefore means bumping that pin and releasing agent-metrics. The import is lazy, so a broken bundle costs only target capture, never the token capture. *Rejected:* a runtime dependency (setup would have to install `node_modules` into `~/.claude/tools/`), and reimplementing the hash (D57 forbids a second implementation).
- **`engines.node` is `>=20.3.0`** (was `>=18.0.0`), sdk-core's floor, which the bundled code inherits. Node 18 and 20 are both past end of life.
- **The hook prints nothing on `PreToolUse`, including when the payload fails to parse.** Every other event still prints `{"decision":"approve"}` as before. On `PreToolUse` that output would permit the call and skip the user's permission prompt. Do not register the `PreToolUse` hook for an older agent-metrics: 0.13.1 prints the approve decision there.

### Fixed

- **Docs: four statements that `save_run`'s `agents[]` schema is "strict"** (README Tracker Format, the per-response marker, the `run_id` notes) now say what it does: it strips undeclared keys with a 201. The comments were corrected in 0.13.1's P3-4 pass. These README copies were missed.
- **`HookInput.tool_use_id`** was documented as "SubagentStart only". The probe found that SubagentStart never sends it; it is now read from `PreToolUse`.

## [0.13.1] - 2026-11-18

0.13.0 was validated on a local registry only and never published to npm. Upgrading from 0.12.1, read the 0.13.0 entry below as well: this release carries it.

### Fixed

- **Harness records no longer print a warning per line.** Claude Code 2.1.3xx writes `api-request`, `api-request-blob` and `api-request-shape` records into subagent transcripts without `cwd`/`gitBranch`. The blob records also lack `timestamp`/`version`. Each one failed the required-field check and printed `Skipping message with missing required fields`. Measured 2026-11-18: 69,596 such lines in 1,912 of 2,472 transcripts. They were the only lines failing the check, and none carried usage. `buffer list -f tracker` on a three-agent run printed 104 lines of stderr, burying the 0.13.0 warnings about legacy counts and usage regressions. Such records are now skipped silently. A line still warns when it is message-typed (`user`, `assistant`, `tool_result`), untyped, or carries `message.usage`, because skipping it would lose data. Token figures are unchanged: the extractor still agrees with the census on every transcript.
- **`execution.message_count` no longer counts `attachment` and `system` records.** 0.13.0 counted every non-assistant line that passed validation as a message, including 52,939 `attachment` records, although the README and the spec (G2) define it as assistant responses plus user and tool_result lines. Those records are still counted in `line_count`. Controls: two of the three new tests in `src/usage-dedupe.test.ts` fail on 0.13.0. The third, "a user or assistant line missing required fields still warns", guards behaviour that must not change and passes on both.

## [0.13.0] - 2026-11-18

### Added

- **`tokens.counting: "per-response"`** marks Claude Code figures counted by the rule below. An entry without it was counted per line (≤ 0.12.1). It is not sent in `-f tracker` output, because `save_run`'s `agents[]` schema is strict (transcript-usage-dedupe spec G3: no tracker schema change).
- **`execution.line_count`, `execution.usage_conflicts`, `execution.usage_regressions`** (Claude Code only). `usage_conflicts` counts responses whose repeated lines carried differing `usage`. That is expected: early lines carry partial `output_tokens`. `usage_regressions` counts responses where a later repeat was lower than an earlier one. It has never been observed; a non-zero value means Claude Code changed how it writes usage and the last-wins rule needs review.
- **`usageCountingStats`** (and the `UsageCountingStats` type), plus a "Token counting" block in `agent-metrics status`: per-response, legacy Claude and Codex entries, conflicts and regressions. Counter fields are summed only when they are finite numbers.
- **`-f tracker` warns on stderr** (`buffer list`, `buffer session`; `trackerSpliceWarnings`, `isLegacyClaudeCount`). It names every Claude entry still counted per line after the refresh, and every entry with a non-zero `usage_regressions`. The tracker row cannot be marked, so the splice path is the last place a person can see either before `save_run` (review run #11, anxiety-reader F1/F5). stdout is unchanged.
- **A failed re-extraction is reported.** `refreshEntriesFromTranscripts` used to swallow an extraction error and silently return the stored capture. Since this release that capture may be a per-line (~2×) figure, so it now writes one stderr line naming the agent and the error, and says whether the kept entry is a legacy count (review run #11, code-auditor).
- README now documents `trackerDefinitionVersion`, `TRACKER_DEFINITION_VERSION_MAX`, `definitionCaptureStats`, `BufferDefinition` and `DefinitionCaptureStats`. These were exported in 0.12.0 but missing from the README import blocks, so `npm run check:readme-exports` failed on `main`.

### Changed

- **`execution.message_count` counts messages, not lines.** It is now distinct assistant responses plus user and `tool_result` lines. The old line count is `execution.line_count`. The field keeps its type and name and changes its meaning, so a consumer comparing `message_count` across the upgrade sees it drop with no other signal.

### Fixed

- **Claude Code token usage was counted once per content block, about 2× high** (tracker 8fe868d4; spec `transcript-usage-dedupe` v0.1.1). Claude Code writes one transcript line per content block (thinking, text, each `tool_use`), and every line of one API response repeats its `message.id`, `requestId` and full `usage`. `accumulateTokens` added `usage` for every line, so all four components, `total_effective` and `total_raw` were multiplied by the response's block count. The extractor now keys usage by `message.id`, then `requestId`, then the line itself, and counts each response once. When repeats differ, the last one wins: across 1,944 transcripts on 2026-10-30, every differing repeat (11,101 responses) differed only in `output_tokens`, rising from partial to full with the last line the maximum, and first-wins would have undercounted by 9.8 M effective tokens. Tool, error, model and timing counts are unchanged; each block appears on exactly one line.
  - **Measured.** On 2,466 local subagent transcripts (Claude Code 2.1.280–2.1.316, 2026-11-18), the old extractor summed `total_effective` 934,712,545 against 413,650,927 per response (**2.26×**). Per agent the ratio runs from 1.0 (single-block responses) to about 2.8. The agent-pane-spec run #27 architect (`agent-ac92cff76935e8dc3`) drops from 469,668 to **229,223**, which matches the agent-pane's own per-message fold; the docs-validator (`agent-ac5c6870c4372b011`) drops from 155,357 to 95,644.
  - **Verified against an independent oracle.** The spec's census (`transcript-usage-census.py`, stdlib Python that does not import this package, with a planted control) agrees with the new extractor on every component of all 2,466 transcripts. 0.12.1 disagrees on 2,447, exactly the census's count of affected files.
  - **Malformed or partial repeats never erase a good one.** A later repeat's missing or non-finite field keeps the earlier value, a non-object `usage` is ignored, and a finite numeric `message.id` is keyed rather than falling through to `requestId`. Without the guard, last-wins would let a `usage: {}` final line zero the whole response (review run #11, code-auditor). No real transcript has this shape, and the oracle result is unchanged.
  - **Control.** `src/usage-dedupe.test.ts` fails 9 of its 15 tests on 0.12.1: a response written as three lines reports 3× its usage, `requestId` is not used as a key, and the markers are absent. The 6 that pass on 0.12.1 cover behaviour that must not change: lines without an id, tool and error counts, the tracker wire, and the refresh path.

### Upgrade impact

- **Claude Code token figures fall, by about half on a tool-heavy workload.** Figures from before and after the upgrade are not comparable. This includes every tracker `agents[].tokens` row spliced from `agent-metrics … -f tracker` before 0.13.0. Codex figures are unchanged: they come from a cumulative snapshot and never summed lines.
- **Buffer entries correct themselves while their transcript exists.** `buffer list -f tracker` and `buffer session -f tracker` already re-extract from the transcript (0.12.0), so they emit the per-response count on the first read after the upgrade. An entry whose transcript is gone (Claude Code deletes transcripts after `cleanupPeriodDays`, default 30) keeps its inflated figures and shows as `legacy` in `agent-metrics status`.
- **Stored tracker rows are not rewritten by this release.** The spec's decision (G3 = c) is to recompute the rows a surviving transcript can prove, record them in a ledger, and record the cutover for the rest. That is a separate, owner-run step. No global correction factor is applied, because the inflation varies per agent.

## [0.12.1] - 2026-10-19

### Fixed

- **A transcript record containing a raw U+2028 or U+2029 was dropped, undercounting its tokens.** All three transcript readers (`extractMetricsFromFile`, `extractCodexMetricsFromFile`, and the hook's `getFirstUserMessageContent`) iterated with `node:readline`, which also ends a line at U+2028, U+2029 and a bare `\r`. JSON allows both separators unescaped inside strings and Claude Code writes them raw, so readline cut the record into two halves that both failed `JSON.parse` and were skipped as "malformed" with a stderr warning. They now read through `readJsonlLines` (`src/jsonl.ts`), which splits on `\n` only and drops a trailing `\r`. Measured 2026-10-19: 4 of 642 transcripts from the previous 14 days carried a raw separator, 2 of them subagent transcripts; on those, the pre-fix extractor reported cache-read 6,787,638 vs 7,333,763 (-7.4%) and 36,929,367 vs 37,663,720 (-2.0%), with smaller input, output and cache-creation losses. In the hook the same split could skip the first user message and return a later one, so an `[agent:]`/`[run:]` tag in a prompt containing a separator was missed. Buffer entries captured before this fix keep their old numbers; re-extract to correct them. Control: `src/jsonl.test.ts` fails on 0.12.0 in all three readers (output 10 of 3210, Codex output 1 of 40, the hook returned the second message).

## [0.12.0] - 2026-10-04

### Added

- **Definition capture** (definition-version-dispositions checklist X4-1, X4-2). `-f tracker` output (both `extract` and `buffer list`) now carries **`definition_version`**: the version of the agent definition that ran. Without it the tracker stores a server-filled `inferred-latest` that no version record counts, and orchestrators forget it or copy the pipeline's version onto every agent (tracker c18f1ab1).
  - **Captured at `SubagentStart`, confirmed at `SubagentStop`.** Claude Code loads a subagent's definition at spawn and reloads changed files within seconds, so a stop-time read alone would record a reinstall that happened mid-run. The new `SubagentStart` handling (same `hook.js`; it dispatches on `hook_event_name`) resolves `agent_type` to the installed definition by frontmatter `name`, in Claude Code's documented precedence, and records version, sha256 and path in `~/.claude/agent-metrics-spawns.jsonl`. `SubagentStop` re-hashes the file.
  - **Never guessed.** The version is omitted, with a recorded `definition_unresolved` cause, when the file changed during the run, was modified inside the 30 s reload window, is missing, has no `version:`, is ambiguous at one precedence level, is named differently by an `[agent:]` tag, or is plugin-scoped. It is also omitted when an entry is reported under a different name than the definition's own, and when the label exceeds save_run's 50-character limit (omitted, not truncated — an over-long value fails the whole save_run call).
  - **Stop-time fallback is checked, not trusted.** Without a spawn record the stop-time read is kept only if the file was untouched for at least 30 s before the agent's first transcript timestamp; otherwise it is omitted as `unverified-at-stop`. An unconditional stop read is the failure the spawn capture exists to prevent (review 2026-10-04, anxiety-reader F1). A throw anywhere in the capture degrades to `capture-error` and never costs the token metrics. Spawn-manifest lines are shape-checked before use, and the manifest prune rewrites via temp file + rename.
  - **Exports:** `trackerDefinitionVersion`, `definitionCaptureStats`, `TRACKER_DEFINITION_VERSION_MAX`, and the `BufferDefinition` / `DefinitionCaptureStats` types.
  - **Buffer entries** gain optional `definition` (`name`, `version`, `sha256`, `path`, `captured_at`) and `definition_unresolved`. Only the version reaches tracker output, because `save_run`'s `agents[]` schema is strict.
  - **`agent-metrics status`** reports definition-capture counters (with version, causes, no agent name, pre-capture, spilled), so a harness that stops sending `agent_type` shows up as a number.
  - **Setup:** add a `SubagentStart` hook entry with the same command as `SubagentStop`. Without it, capture falls back to stop time (`captured_at: "stop"`).

### Fixed

- **The hook no longer undercounts the agent's final turn** (tracker 74629040). Claude Code timestamps a message when it creates it but writes the transcript asynchronously, and SubagentStop can fire before the final assistant message reaches disk. Measured live on 2026-10-04: in 3 of 4 agents the buffer entry missed the last assistant line, undercounting output tokens 6–10× against a later `extract`. Orchestrators splice `buffer list -f tracker` into `save_run`, so tracker token figures were low.
  - The hook now waits for the transcript to stop growing before reading it: it checks every 100 ms, reads after 500 ms unchanged, and gives up waiting at 3 s.
  - **One entry per agent instance.** SubagentStop fires each time a subagent stops, and Claude Code re-wakes agents: a `[handback-send-enforce]` reminder when the report was not delivered through SubagentHandback, and a "no visible output" nudge after a thinking-only turn. Each stop appended an entry, so a re-woken agent appeared more than once. `-f tracker` then double-counted it, or `save_run` refused the duplicate name. Reads (`readBuffer`, and everything built on it) now collapse to the latest capture per `agent_id`. The earlier captures are partial views of the same run; the file keeps every line. **Behaviour change for library callers:** `readBuffer().length` now counts agent instances, not lines. `clearAgents` and `annotateBufferEntries` still act on every raw line.
  - **`buffer list -f tracker` and `buffer session -f tracker` re-extract from the transcript** when it still exists. They keep the refreshed metrics only when the transcript covers at least as much of the run (`end_time` not earlier), so the spliced figures come from the source of truth even when the hook loses the race.

### Changed

- **A contended buffer write is spilled, not dropped** (checklist X4-4). When the lock cannot be acquired after the 5 s backoff, `appendToBuffer` writes the entry to its own file under `<buffer>.spill/` and returns it. `readBuffer` includes spilled entries, and the next locked append drains them into the buffer. Previously the entry was skipped and its tokens lost. The buffer file is still never appended without the lock. `appendToBuffer` returns `null` only if the spill itself fails.
  - A drain claims each spill file (rename) before appending it and deletes the claim afterwards, so a failed delete can no longer re-append the entry on every later drain; failures are reported on stderr instead of being swallowed. Rewrites (`clear*`, `cleanupExpired`, `annotateBufferEntries`) drain first, so they see and act on spilled entries. Every append writes a newline first if the buffer ends in a partial line, so a new entry is never fused onto a corrupt one (review 2026-10-04, code-auditor AF-002/AF-006).

## [0.11.0] - 2026-09-17

### Fixed

- Codex structured tool results now recognize nonzero exit codes and MCP error
  flags, including JSON text blocks emitted by code-mode. Each outer output
  counts once; quoted stdout is not searched for failures.
- Empty, partial and invalid Codex cumulative usage no longer overwrite the last
  valid totals. Unobserved usage still follows the v1 zero fallback; the proposed
  v2 observation contract covers that remaining limitation.
- Project-filtered discovery applies relevance before limiting results, including
  matches older than the former global candidate window.

### Added

- `extract --no-annotate-buffer` skips name write-back and buffer locking while
  retaining supplied names in output.
- [Proposed cross-harness metrics contract](https://github.com/Uluops/-uluops-agent-metrics/blob/main/docs/metrics-contract-v2-proposal.md)
  with options for turn boundaries, deduplication, model attribution and storage.

## [0.10.0] - 2026-09-04

### Added

- **`reconcile --run <token> --expect <n>`** — moves ADR-0004's count-check
  into this artifact. Reads the buffer for a single orchestrator run token,
  compares the attributed agent count to a caller-supplied expectation,
  prints the attributed set (`formatBufferList`, the same renderer
  `buffer list` uses), and exits non-zero on shortfall. Options: `-p/--project`
  (partial `project_path` match, parity with `buffer list -p`), `-f/--format`
  (`text` default | `json`), `-a/--all` (include expired entries).
  **Exit-code contract (deliberately asymmetric with the rest of this CLI):**
  `0` on `attributed === expected` or `attributed > expected` (over-collection
  is benign per ADR-0004 — bounded to one project, never mis-attribution —
  and is reported on stderr, not treated as an error); `1` on
  `attributed < expected` (shortfall — a `[run:]` tag was likely dropped);
  `2` on a usage error (missing/malformed `--run` or `--expect`), deliberately
  distinct from `1` so a caller reading only the exit code can tell "I
  mistyped a flag" from "the run really lost an agent". `-f json` emits
  exactly one object on stdout (`run_id`, `expected`, `attributed`,
  `shortfall`, `status` ∈ `exact|over|shortfall`, `agents: [{agent_id,
  agent_name}]`) — the diagnostic line goes to stderr in both formats, so
  `-f json` stdout stays machine-parseable. `agents[]` carries only
  `agent_id`/`agent_name`, never `run_id` and never a `-f tracker`-shaped
  row — reconcile answers "who was attributed", not "what do I splice",
  keeping the two payloads distinct so a consumer cannot accidentally splice
  reconcile output into a tracker `save_run agents[]` call. Top-level command
  (not `buffer reconcile`) — the semantic subject is the run, not the buffer.
  No programmatic export; CLI-only, not re-exported from `index.ts`. See
  `docs/decisions/0004-run-scoped-attribution.md` and
  `01-reconcile-run-expect-command-spec-v0_1_0.md` (uluops-specifications).
- **`filterByProjectPath`** (`src/commands/shared.ts`, internal — not
  re-exported from `index.ts`). The `-p`/`--project` partial-match filter
  previously hand-copied inline in `buffer list`, extracted so `buffer list -p`
  and `reconcile -p` share one definition of what `-p` means instead of
  independently drifting.

- **Cross-process GC-throttle sidecar marker (`<bufferPath>.gc`).** A new
  state file alongside the buffer/log/lock, written by `appendToBuffer`'s
  opportunistic GC (internal — not re-exported from `index.ts`). It replaces
  the module-scoped `lastGcAt` timestamp variable, which never throttled
  anything on the SubagentStop hook path — the hook is a fresh Node process
  per invocation, so every capture paid a full buffer read+parse under the
  file lock before this change. The gate is now the marker's mtime, shared
  across processes: open when the marker is absent or older than
  `GC_INTERVAL_MS` (60s, unchanged), closed otherwise. An unreadable or
  unwritable marker fails **open** (GC still runs) rather than blocking a
  capture. `buffer clear` and friends do not yet know about this file (same
  as the pre-existing `.lock` sibling); see proposal
  `03-cross-process-gc-throttle-proposal-v0_1_0.md`.

### Changed

- **Buffer, GC-throttle marker, and lock state files are now created with
  `0600` permissions; their parent directories with `0700`.** Previously
  every write site used umask-derived defaults, so on a typical `umask 022`
  machine these files were world-readable. `mode` only applies at file
  creation (masked by umask, ignored on an existing file), so **existing
  installations are not retroactively hardened by this change alone** — an
  existing buffer self-heals to `0600` the next time it goes through the
  atomic rewrite path (`removeWhere`/`annotateBufferEntries`, since
  `rename(2)` carries the temp file's mode onto the destination). No
  `chmod` was added to any write path — this is deliberately
  defence-in-depth against incidental copying (backups, `tar`, sync
  clients) on a single-user machine, not a claim that a vulnerability
  existed. The log file (`~/.claude/agent-metrics.log`) and its directory
  get the same treatment: `0600` at creation and `0700` for a freshly
  created directory. An existing log keeps its mode until rotation creates
  a fresh file; README § Persistence gives the one-line manual hardening
  for an existing installation. See proposal
  `05-state-file-permissions-proposal-v0_1_0.md`.

### Removed

- **`AgentMetrics.final_message`** (and the Codex-only extraction that
  populated it — `last_agent_message` from the `task_complete` payload).
  Dead weight: nothing in this package read the field (no formatter, no
  tracker mapping, no README mention), and it stored the *model's own output
  text* verbatim in the buffer — a body-of-work retention concern with no
  offsetting consumer. Codex-path-only; the Claude extractor never had an
  equivalent field. Tracker `5e378958`.

### Fixed

- **Batch `extract -f json|tracker` emitted a bare object instead of an array
  when exactly one of several requested ids resolved.** The output shape
  branched on how many ids *succeeded*; it now branches on how many were
  *requested*, so `extract a b` is always an array and a scripted consumer's
  `JSON.parse(stdout).map(...)` cannot break on a missing id. Found by
  dx-validator (consumer-validate run, 2026-09-04).
- **Documentation corrections from the 0.10.0 consumer-validate run.** README
  Quick Start showed the `report --current` table under `agent-metrics list`;
  both outputs are now shown under their own commands, with a note that agent
  ids must be passed in full. `reconcile` was labelled "(v0.9.0)" in README and
  ADR-0004; it ships in 0.10.0. README § Logger Functions now states
  `configureLogger`'s validate-warn-retain behaviour. Unused `BufferEntry`
  type import removed from `src/commands/shared.ts` (internal).
- **`extractCodexMetricsFromFile` had no `fs.access` pre-check** — a
  missing/unreadable rollout file surfaced as a raw `ENOENT` from the
  readline stream iterator, a third error shape alongside
  `extractMetricsFromFile`'s wrapped `Unable to read agent metrics file
  "<path>": <message>` (with `.cause`) and `extractAgentMetrics`'s `null`
  for "not found". Now pre-checks with `fs.promises.access(filePath,
  fs.constants.R_OK)`, matching the Claude-path pattern exactly (wrapped
  `Error` with the original filesystem error preserved as `.cause`).
  Tracker `97656053`.
- **`configureLogger` performed no range validation on `maxFiles` /
  `maxFileSize`.** Extends the existing sanitise-and-retain pattern
  (`minLevel`, `undefined`) added for issue `1f6d6ba2`: `maxFiles` must now
  be an integer `>= 1` and `maxFileSize` a finite number `> 0`; a rejected
  value is warned to stderr naming the key and the received value and the
  **current** value is retained (never thrown, never silently defaulted to
  `DEFAULT_CONFIG`, which would loosen a value a caller deliberately set).
  Sibling keys in the same `configureLogger` call are unaffected. Tracker
  `0a05e8be`.

- **Opportunistic buffer GC was never throttled on the SubagentStop hook
  path.** See the GC-throttle sidecar marker under Added above. The cost was an
  extra lock acquisition plus a full buffer read+parse on every SubagentStop,
  which under parallel workflow bursts is the path that makes `appendToBuffer`
  fail closed and silently drop a metric (`buffer.ts:265-277`); only
  long-lived same-process callers (e.g. a CLI session) were ever throttled.
  Two tests that encoded the process-scoped assumption were reworked
  (`buffer.test.ts`: the `issue 33fa21ff` "MUST run first" ordering
  constraint, and "should run opportunistically on append", which had called
  `cleanupExpired()` directly instead of exercising the in-append trigger),
  and a cross-process regression test spawns a second Node process appending
  within `GC_INTERVAL_MS` and asserts it does not re-run GC.
- **An unparseable `expires_at` made a buffer entry immortal.**
  `isExpired` compared `new Date(entry.expires_at)` directly; an
  unparseable value produces `Invalid Date`, and every relational
  comparison against `Invalid Date` is `false`, so such a row was never
  expired — returned by `readValidEntries`/`queryBuffer` forever, counted
  in `BufferStats.validEntries` forever, and never removed by
  `cleanupExpired`. `isExpired` now takes a `config` parameter and, when
  `expires_at` does not parse, derives an expiry from
  `captured_at + config.defaultTTL` via a new internal `entryExpiryMs`
  helper (not re-exported from `index.ts`) — the same rule `appendToBuffer`
  applies at write time. When `captured_at` is *also* unparseable, the row
  is kept (no expiry can be established) and `cleanupExpired` emits one
  stderr warning per affected row, naming the `agent_id` and which field
  failed; `readValidEntries` stays silent (a process-scoped "already
  warned" flag would degrade to "warn every time" on the hook path, the
  same defect just fixed for GC's own throttle above). This package cannot
  itself produce such a row (`appendToBuffer` ISO-formats both timestamps
  unconditionally, and `toISOString()` throws on a non-finite `Date`), so
  the affected population is a hand-edited buffer file, a foreign/future
  writer, or corruption. See spec
  `04-unparseable-expires-at-retention-spec-v0_1_0.md`.

## [0.9.0] - 2026-09-04

### Added

- **README "Development checks" subsection** documenting `lint` / `test` /
  `check:pack` / `check:readme-exports`, the `prepublishOnly` ordering and why,
  and that the SubagentStop hook runs the persistent copy at
  `~/.claude/tools/agent-metrics/` (refreshed by `./install.sh`), not the global
  npm install. "How It Works" gains the quarantine-preservation and never-fail
  hook properties.
- **`npm run check:pack`** (wired into `prepublishOnly`, run after `build`).
  Asserts, from `npm pack --dry-run --json`'s actual file list rather than
  from re-reading config, that the packed tarball contains no
  `dist/**/*.test.*` or `dist/test-utils.*` paths and at least 40 files
  (guards the check itself against a broken/empty extraction). The `files`
  field's `!dist/**/*.test.*` / `!dist/test-utils.*` negations were, before
  the `prepublishOnly` reorder below, the *sole* guard against shipping test
  artifacts — a root `files` field makes npm ignore `.npmignore` entirely, so
  that file was dead as a safety net. `scripts/check-pack.mjs` supports
  `--control` (asserts the check WOULD have failed, for verifying the guard
  isn't vacuous).
- **`readStdin` hard deadline** (`readStdin` / `STDIN_HARD_DEADLINE_MS` — hook
  internals, not re-exported from `index.ts`). A new (5000ms) ceiling,
  independent of the existing idle timer, resolves `readStdin` with
  whatever data has accumulated if a peer sends a partial chunk and then
  stalls mid-stream (no further `data`, no `end`, no `error`). The idle timer
  only ever fires while `data === ''`, so a stalled *partial* write previously
  hung the hook indefinitely. `readStdin` gains an optional second parameter
  (defaults to the constant) so tests can inject a short deadline instead of
  waiting on the real one. The existing `data === ''` guard and the hook's
  never-fail invariant (ADR-0002) are unchanged.
- **`LogStats.readError` / `LogDisplayStats.readError`** (both optional;
  `LogDisplayStats` is the CLI-display type, not re-exported from
  `index.ts` — internal only).
  Set when the log file exists but stat-ing or reading it failed (e.g.
  `EACCES`, `EISDIR`, or the rotation race where `rotateLogFile` renames the
  file between `existsSync` and `statSync`); `sizeBytes` is trustworthy only
  when `statSync` itself succeeded. `agent-metrics log
  status` now prints `Read failed: <message>` in place of `Line count:` when
  this is set.
- **Codex session scan skip/size diagnostics.** `findCodexAgentFile` /
  `findRecentCodexAgentFiles` (and `findRecentAgentFiles`'s two parallel
  scan loops) now thread a scan-observation accumulator: an unreadable
  nested session subdirectory or an unreadable/malformed individual rollout
  file (`readCodexSessionMeta`'s open/read/`JSON.parse` failures — internal,
  not re-exported from `index.ts`) is
  recorded and surfaced as **one** stderr diagnostic per scan naming the
  count and the first failing path — these were previously swallowed
  entirely, indistinguishable from "no matching file". A new
  `CODEX_SCAN_NOTICE_THRESHOLD` (1000, also internal-only) additionally emits one "scanning N
  Codex session files…" notice past that size; this is an observation, not
  a cap — the scan remains exhaustive. The pre-existing "sessions directory
  doesn't exist" case (Codex never used) stays silent by design.
- **`log tail --follow` poll-failure diagnostic.** A non-`ENOENT` error
  while polling the log file (e.g. `EISDIR`) now writes one deduplicated
  stderr line naming the errno instead of failing silently; `ENOENT`
  (rotation/deletion) still resets the tracked offset with no diagnostic.
- **`AppendOptions` and `BufferQuery`** — the previously-anonymous options
  types for `appendToBuffer` and `queryBuffer` are now named, exported
  interfaces (re-exported from `index.ts`, documented in the README Types
  block). Structural typing means this is non-breaking — no caller changes
  required.
- **README "Error signalling" subsection** (Programmatic Usage, after Core
  Extraction Functions). Documents, function by function, which of
  `extractAgentMetrics`, `extractMultipleAgentMetrics`,
  `extractMetricsFromFile`, `findAgentFile`, `appendToBuffer`,
  `cleanupExpired`/`clearSession`/`clearAgents`/`annotateBufferEntries`, and
  `readBuffer` return `null`/`[]` for "not found" versus throw for "found
  but unusable" — `extractAgentMetrics` in particular can do both, which the
  existing example did not make clear. Matching `@throws` JSDoc added to
  `extractAgentMetrics` (extractor.ts) and to `extractCodexMetricsFromFile`/
  `extractCodexAgentMetrics` (codex-extractor.ts, internal — not re-exported
  from `index.ts`), which previously had no JSDoc at all.

### Changed

- **`extractMultipleAgentMetrics` no longer rejects the whole batch when one
  agent's extraction fails.** Switched `Promise.all` to `Promise.allSettled`;
  a rejected extraction now resolves to `null` in the returned `Map` and
  writes a stderr diagnostic naming the agent id and failure reason
  (mirroring `commands/core.ts`'s `compare` command), instead of the entire
  call rejecting and every other agent's already-successful extraction being
  discarded with it. **Semantics-only change — the return type
  (`Map<string, AgentMetrics | null>`) and signature are unchanged**, so
  this is easy to miss on a diff: a caller relying on the old reject-on-any-
  failure behavior (there were none in this codebase) would now see a
  populated map with a `null` entry instead of a catchable rejection. The
  original `Promise.all` was a deliberate parallel-reads performance choice
  (commit `1687bfb`), not an oversight; this change preserves the
  parallelism and only changes failure isolation.

- **`isValidBufferEntry` (internal — not re-exported from `index.ts`) now
  checks every field `formatters.ts` and
  `entriesToTrackerFormat` dereference unconditionally** — `metrics.model`,
  `metrics.duration_ms`, `metrics.duration_formatted`, and
  `metrics.execution.tool_use_count`, in addition to the token fields it
  already checked. A buffer line that passed the old, narrower check but was
  missing one of these fields previously crashed `formatReport` /
  `formatBufferList` / `formatBufferSession` on the first render; it is now
  skipped on read, and the stderr warning names the specific missing field.
  **Correction:** this entry previously said the row was "silently skipped
  on read" without qualification, implying the row was gone. It was
  skipped only from that one `readBuffer()` call's return value — until the
  fix below, a subsequent GC/annotate rewrite (`cleanupExpired`,
  `clearSession`, `clearAgents`, `annotateBufferEntries`) would rebuild the
  buffer file from that same filtered output and permanently delete the
  skipped line. Quarantined lines (internal — not re-exported from
  `index.ts`) are now preserved verbatim across those rewrites; see the
  entry below. Optional cross-harness fields (`end_time`, `agent_name`,
  token extras like `cached_input`/`reasoning_output`) remain unchecked.
- **Rewrite paths (`cleanupExpired` / `clearSession` / `clearAgents` /
  `annotateBufferEntries`, via internal `removeWhere`) no longer permanently
  delete quarantined buffer lines.** Both rewrite paths rebuilt the buffer
  file from `readBuffer`'s already-filtered output, so any line
  `isValidBufferEntry` rejected — or that failed to parse — was silently
  dropped, uncounted, the next time a GC or annotate rewrite fired; this
  contradicted the "the file is never rewritten or truncated by reads" claim
  in `docs/decisions/0002-jsonl-buffer-format.md` (true of reads in
  isolation, not of the write paths that read before rewriting). A new
  internal `readBufferWithQuarantine` (buffer.ts, not re-exported from
  `index.ts`) returns the raw text of every skipped line alongside the valid
  entries; both rewrite sites now append it verbatim to the rewritten file
  before the atomic rename. `readBuffer`'s public signature and behavior are
  unchanged; `removedCount`/`updated` return semantics are unchanged (they
  still count only valid entries).
- **Wrapped read errors preserve the original as `.cause`.** Both
  `extractMetricsFromFile`'s "Unable to read agent metrics file" wrapper and
  `extractCodexMetricsFromFile`'s (internal — not re-exported from
  `index.ts`) "No valid Codex session records found"
  error (which now also names the file path) keep the underlying error
  (e.g. `ENOENT`) reachable via `err.cause` / include the path in the
  message, instead of discarding it. Wrapper message text is unchanged, so
  existing regex-matching callers are unaffected.
- **`queryBuffer({ since })` now fails closed on an unparseable
  `captured_at`**, matching the existing `endTimeAfter`/`endTimeBefore`
  posture: `new Date(entry.captured_at) < query.since` is always `false`
  when `captured_at` doesn't parse (`Invalid Date` comparisons are always
  `false`), so such a row previously passed every `since` window
  unconditionally instead of being excluded. QUERY-SCOPED — `readBuffer`
  and `isValidBufferEntry` never reject a row for this; only this filtered
  view changes.
- **`getAllForSession`'s sort comparator is now NaN-safe.** It compared
  `new Date(a.captured_at).getTime() - new Date(b.captured_at).getTime()`
  directly; an unparseable `captured_at` on either side produces `NaN`,
  which `Array.prototype.sort` handles inconsistently (engine-dependent,
  and not guaranteed to place the row anywhere predictable). Entries with an
  unparseable `captured_at` now sort last, deterministically.
- **`formatBufferList` (display/formatters.ts) no longer renders the raw
  `Invalid Date` string** for an unparseable `captured_at` — it now renders
  an explicit `(invalid date)` sentinel.
- **De-duplicated the unique-temp-name construction in `buffer.ts`.**
  `removeWhere` and `annotateBufferEntries` each built
  `` `${config.bufferPath}.${process.pid}.${randomUUID()}.tmp` `` inline; both
  now call a new internal `bufferTempPath(bufferPath)` (not re-exported from
  `index.ts`, but exported from `buffer.ts` and `/** @internal */`-marked so
  it can be imported directly in tests), which also now carries the
  crash-atomicity and stale-reclaim-collision rationale comment that used to
  live only at the `removeWhere` call site. No behavior change — same path
  shape, same two call sites.

### Fixed

- **Codex `session_meta` was never read on real rollouts.** `readCodexSessionMeta`
  (internal) read a fixed 8192 bytes and parsed the first line from that, but
  a real `session_meta` line is ~20KB (it embeds the instructions text), so
  `JSON.parse` failed on every rollout, `agent-metrics list` never showed a
  Codex subagent, and the `session_meta.payload.id` fallback in
  `findCodexAgentFile` never matched. The reader now follows the first line to
  its newline in 64KB chunks, capped at 1 MiB (a longer line is reported as a
  scan skip naming the file). Surfaced live on 2026-09-03 by the new scan-skip
  diagnostic, which reported all 43 rollouts on the dev machine as unreadable.
- **`prepublishOnly` ordering let test artifacts persist into the packed
  tarball.** It ran `npm run build && npm test`; `npm test`'s
  `tsconfig.test.json` compile (same `outDir: dist`, tests included) ran
  *after* `build`'s prod-only compile and doesn't clean first, so `dist/`
  was guaranteed to hold `*.test.js`/`.d.ts`/`.map` and `test-utils.*` at
  pack time — the `files` field's negations were the sole thing keeping them
  out of the tarball. Reordered to `npm test && npm run build && npm run
  check:pack`: `build`'s `clean` step now runs *after* the test compile and
  wipes it, so `dist/` holds only the prod-only `tsconfig.json` emit at pack
  time. The negations and `.npmignore` are kept as defense-in-depth; the new
  `check:pack` (see Added) verifies the outcome directly.
- **`program.parse()` silently dropped async command rejections.** The CLI
  now calls `program.parseAsync().catch(...)`, printing a clean error and
  exiting 1 instead of letting Node's default unhandled-rejection crash dump
  a raw stack trace. The `find` command's action is now wrapped in the same
  `try/catch` shape as `extract`/`list`/`compare`, so a filesystem error
  (e.g. an unreadable `~/.claude/projects`) is reported cleanly rather than
  surfacing as an unhandled rejection.
- **Two empty `catch` blocks that discarded real failures.** `extract
  --agent-name`'s buffer write-back and `appendToBuffer`'s opportunistic GC
  both now report non-`LockAcquisitionError` failures (buffer unreadable,
  etc.) via `console.error`/stderr + a `warn()` log line, instead of
  swallowing them silently. Both remain non-fatal: the extract still
  succeeds and the append still returns its entry. `LockAcquisitionError`
  (expected under contention) is still ignored, as documented in
  `lock.ts`.
- **A transcript read failure was indistinguishable from "no `[agent:]`
  tag".** `getFirstUserMessageContent` (internal — not re-exported from
  `index.ts`)'s outer catch now logs a `warn()`
  entry naming the transcript path and error before returning `null`,
  instead of returning `null` silently for both cases. The stale "locked
  during agent execution" comment is corrected — this read runs at
  `SubagentStop`, after the agent has already stopped.
- **`getLogStats` returned a half-populated result on a read failure.** If
  the log file exists but can't be read, `lineCount`/`oldestEntry`/
  `newestEntry` now reset to their unknown values and `readError` is set,
  instead of leaving `lineCount` at a stale/partial value while `exists` and
  `sizeBytes` (from the successful `statSync`) looked normal.
- **`acquireLock` (internal — not re-exported from `index.ts`) spun the full
  timeout on any write failure, not just lock
  contention.** The stat/stale-reclaim branch now only runs when
  `writeFileSync` fails with `EEXIST` (a lock file is genuinely there); any
  other write error (`EACCES` on an unwritable parent, `EROFS`, a parent
  removed after the directory-create step, `EMFILE`...) falls through to the
  existing exponential-backoff block instead of retrying a doomed
  stat-then-write loop until `maxWaitMs` elapses.
- **`releaseLock` (internal — not re-exported from `index.ts`) silently
  discarded a real unlink failure.** A non-`ENOENT`
  error (e.g. `EACCES` on an unwritable parent directory) now writes a
  stderr diagnostic naming the lock path and error code; `ENOENT` (already
  released) remains fully silent. Never rethrows — this runs inside two
  `finally` blocks.
- **`getFirstUserMessageContent` (internal — not re-exported from
  `index.ts`) miscounted and undercounted malformed
  transcript lines.** A well-formed JSONL `null` line (`JSON.parse` succeeds,
  but `null.type` then threw) was counted as malformed; it is now skipped
  without incrementing the count. Separately, the malformed-line count was
  only ever checked *after* the read loop completed, so it silently never
  reported when a valid user message was found following the malformed
  lines (the loop returns early on a match) — the common case. Both paths
  now report correctly.
- **`handleHook` (internal — not re-exported from `index.ts`) printed a
  false "capture succeeded" summary when the
  buffer write was skipped.** `appendToBuffer`'s return value is now
  checked; a `null` return (lock contention — already warned by
  `buffer.ts`) suppresses the per-agent summary line instead of printing it
  unconditionally after a write that didn't happen. The hook still
  approves either way.
- **`queryBuffer`'s `endTimeAfter`/`endTimeBefore` window failed open on an
  unknown or unparseable finish time.** `entry.end_time || entry.metrics.end_time`
  falsy or an invalid date string (e.g. `'not-a-date'`) made both
  `endTime && ...` comparisons short-circuit to `false`, so the entry was
  never excluded — a caller asking "did this agent finish in window X"
  could get back rows with no verifiable finish time at all. The filter is
  now fail-closed: whenever either bound is set, an entry with no
  parseable end_time (own or backfilled from `metrics.end_time`) is
  excluded. Scoped to the query only — `isValidBufferEntry` still leaves
  `end_time` unchecked on read, so an absent end_time remains a legitimate
  buffer row outside an end-time-windowed query. Callers relying on the old
  fail-open behavior will see fewer rows for a windowed query when rows
  lack a usable end_time.
- **`safeNum` (internal — not re-exported from `index.ts`) admitted
  `Infinity`/`-Infinity`.** It coerced a value to a number only when
  `typeof v === 'number' && !isNaN(v)` — `Infinity` and `-Infinity` pass
  both checks, so a token field parsed from a pathological input like
  `JSON.parse('1e999')` (which yields `Infinity`) flowed straight into the
  token sums. `total_effective`/`total_raw` then went `Infinity`,
  `JSON.stringify` renders that as `null`, and downstream
  `isValidBufferEntry` rejects the whole row (or `-f tracker` output emits a
  literal `null` into a `save_run` payload). Now `Number.isFinite(v)`, so
  both infinities coerce to `0` like any other non-numeric input — matching
  the guard `codex-extractor.ts` already used. `extractor.ts`'s copy was the
  narrower one; the two are byte-equivalent now.
- **`buffer list --since` accepted a well-formed but out-of-range duration
  and silently returned the unfiltered list.** `parseSinceDuration`
  computed `new Date(Date.now() - ms)` without checking the result — an
  absurd-but-regex-valid input like `99999999999999999999m` overflows to an
  `Invalid Date`, which every comparison in `queryBuffer`'s `since` filter
  treats as `false`, so no row is ever excluded. The function now validates
  the computed date and returns `null` (routing through the existing
  invalid-format error path, exit 1) instead of silently proceeding with a
  useless filter. The error message is broadened from "Use a number
  followed by 'm' or 'h'" (misleading for a well-formed value that merely
  overflows) to also name the range requirement.
- **Three unused type imports in `extractor.ts`.** `TokenMetrics`,
  `ExecutionMetrics`, and `ContentBlock` were imported from `./types.js` but
  never referenced outside a single comment mentioning `TokenMetrics` by
  name; removed. No behavior change — these are type-only imports, and
  `noUnusedLocals` is not enabled, so this was previously undetected by the
  build.
- **Documentation corrections.** README's Buffer Functions import block was
  missing `annotateBufferEntries` (exported since v0.7.0) and
  `LockAcquisitionError`; both are added. CHANGELOG `[0.8.0]` now qualifies
  `RUN_TAG_PATTERN`/`extractRunTag`/`detectRunToken` and `sanitizeLineSafe`
  as internal-only (not re-exported from `index.ts`, and — for the hook
  helpers — not reachable via the package's `exports` map at all, only as a
  file path per the README's hook wiring), matching this file's own
  precedent phrasing for internal symbols. The same qualification is applied
  to internal symbols named unqualified elsewhere in this Unreleased section.
- **`configureLogger` accepted `undefined` and invalid `minLevel` values and
  silently applied them.** With `exactOptionalPropertyTypes` not enabled in
  `tsconfig.json`, `configureLogger({ minLevel: undefined })` typechecks, and
  the unconditional `{ ...currentConfig, ...config }` spread let it overwrite
  a caller's already-set level — the same applied to `enabled` (logging
  silently disabled) and `logPath` (an `undefined` path throws inside
  `ensureLogDir`'s `path.dirname` on the next write). Rejected keys —
  `undefined` for any field, or a `minLevel` that isn't one of the four
  known levels (a new internal `isLogLevel` type guard, using
  `hasOwnProperty` rather than the `in` operator so `'constructor'` cannot
  pass) — now write one stderr diagnostic naming the key and the received
  value and are dropped from the patch **before** the merge, so the current
  value is retained rather than falling back to `DEFAULT_CONFIG` (which
  would loosen a level a caller deliberately tightened). Sibling keys in the
  same call are unaffected. This module still never throws on bad input —
  semantics-only change, `configureLogger`'s signature is unchanged.
- **`readStdin`'s 1MB stdin cap bounded resolution latency, not memory.**
  The `data` handler's `done()` early-returns on a call after the promise
  has already resolved, but `done()` returning does not stop the handler
  itself from running — every subsequent chunk of an adversarial payload
  still ran `data += chunk` and re-scanned `Buffer.byteLength(data)` for the
  rest of the stream. The handler now checks `resolved` as its first
  statement, and computes `Buffer.byteLength(data) + Buffer.byteLength(chunk)`
  against the cap **before** appending (rather than after), so an
  over-cap chunk is discarded without ever being concatenated onto `data`.
  The cap branch now also writes a stderr diagnostic (`stdin exceeded <N>
  bytes; discarding payload`), matching the existing hard-deadline path's
  diagnostic, so the discard is visible instead of silent.
- **Documentation.** `LogLevel` and `LoggerConfig` (logger.ts) gained JSDoc
  summaries — the level ordering (`debug < info < warn < error`) and
  `minLevel`'s floor semantics for the former, the mutate-via-`configureLogger`
  /read-via-`getLoggerConfig` contract for the latter — bringing all 19 types
  re-exported from `index.ts` to a documented summary (was 17/19). Five
  public functions (`extractAgentMetrics`, `extractMultipleAgentMetrics`,
  `appendToBuffer`, `queryBuffer`, `configureLogger`) gained a one-line
  `@see README.md § <section>` JSDoc tag pointing at their README
  documentation.

### Provenance

How 0.9.0 was produced and verified, iteration by iteration: [docs/changelog-0.9.0-provenance.md](https://github.com/Uluops/-uluops-agent-metrics/blob/main/docs/changelog-0.9.0-provenance.md).

## [0.8.0] - 2026-07-15

### Added

- **Run-scoped token attribution** (see `docs/decisions/0004-run-scoped-attribution.md`).
  An orchestrator-minted **run token** rides the existing first-user-message tag
  channel as `[run:<token>]` (alongside `[agent:<name>]`), letting a pipeline
  collect *exactly* its own agents' token metrics instead of everything in a
  rolling `--since` window. Motivated by an issue-remediation run where the
  60-minute buffer window pulled in agents from other concurrent sessions, so
  the metrics were omitted rather than mis-attributed.
  - **`[run:token]` tag + `RUN_TAG_PATTERN` / `extractRunTag` / `detectRunToken`**
    in the SubagentStop hook (none re-exported from `index.ts` — internal
    only, and not reachable via the package's `exports` map at all; `hook.ts`
    is wired in only as a file path, per the Setup section below). Grammar
    `/\[run:([a-z0-9][a-z0-9-]{2,63})\]/i` —
    its own namespace (a leading digit is permitted, unlike agent names), 3–64
    chars, line-safe by construction (excludes `]` and control chars). The hook
    reads the first user message **once** and extracts both the agent name and
    the run token from it (no second transcript read).
  - **`BufferEntry.run_id`** — a new optional field persisting the token.
    Backward-compatible: absent on pre-0.8.0 rows and on any untagged agent;
    unvalidated, so old rows stay valid.
  - **`queryBuffer({ runId })` + `appendToBuffer({ runId })`** — an exact-match
    run-token predicate.
  - **`buffer list --run <token>`** — CLI flag for the exact run-scoped query.
    Composes with `-p`/`--since` as an AND of predicates; case-insensitive at
    the surface.
- **`sanitizeLineSafe`** — the single line-safety helper (strip control chars +
  64-char cap) now shared by `agent_type` and the run token (not re-exported
  from `index.ts` — internal only, and not reachable via the package's
  `exports` map at all; only importable as a `hook.ts` file path).

### Notes

- **`run_id` is a buffer-query key, not a tracker payload field.** It is
  deliberately *not* emitted in `-f tracker` output: the tracker `save_run`
  `agents[]` schema is strict (`additionalProperties: false`), so an extra key
  would be rejected. It selects which rows splice into `agents[]`; the rows
  themselves join by `agent_id` as before. `run_id` *is* visible in `-f json`.
- No change to the `-f tracker` output shape — existing consumers are unaffected.

## [0.7.1] - 2026-07-15

### Fixed

- **`agent_type` sanitized before persistence.** `parseHookInput` now strips
  control characters and caps `agent_type` at 64 chars before it flows to
  `agent_name` → the JSONL buffer → the tracker. An embedded newline would
  otherwise split a buffer line and silently drop the entry on read
  (`readBuffer` splits on `\n`) — closing the asymmetry with the already-gated
  `agent_id` and transcript-path fields. Public type unchanged
  (`agent_type: string | undefined`); a clean slug is untouched. +3 tests.
- **Removed dead lock guard in `appendToBuffer`.** The `if (lockAcquired)`
  wrapper in the `finally` block was provably always-true — the early
  `if (!lockAcquired) return null` guarantees the lock is held there — so
  `releaseLock` is now called unconditionally. No behavior change (release ran
  exactly when it ran before); removes a misleading dead branch.

### Provenance

- Both fixes were produced and verified by the `issue-remediation` pipeline
  (tracker `agent-metrics` run #16), resolving issues `a2756123` and `bd4b9914`.
  `npm run build` + full suite (290 tests) green.

## [0.7.0] - 2026-07-06

### Added

- **`agent_id` on tracker formats.** `toTrackerFormat` and `entriesToTrackerFormat`
  now emit the transcript/agent provenance id, making tracker rows joinable to
  buffer entries and transcripts (previously required token-value forensics).
- **Name write-back on extract.** Caller-supplied names (`--agent-name` /
  `--agent-names`) are persisted onto matching buffer entries via new
  `annotateBufferEntries()`, so entries captured nameless become name-complete
  for later queries. Best-effort; never fails the extract.
- **Hook parses `agent_type`.** SubagentStop name resolution is now explicit
  `[agent:name]` tag → harness-reported `agent_type` → nameless. The hook also
  debug-logs payload key names (keys only) so the actually-delivered fields are
  empirically observable — `agent_type` is documented inconsistently across
  Claude Code versions.

### Changed

- **BREAKING (behavior): buffer-rewrite operations are fail-closed.**
  `withFileLock` now throws `LockAcquisitionError` (new export) instead of
  running the callback unlocked when the lock cannot be acquired — an unlocked
  read-modify-rewrite could rename a stale snapshot over the buffer and
  silently destroy concurrently-captured entries. Affects the exported
  `cleanupExpired`, `clearSession`, `clearAgents`, and `annotateBufferEntries`:
  they now throw on lock contention where they previously proceeded unlocked.
  Internal best-effort callers (GC-on-append, extract write-back) catch and
  skip; the `buffer clear` CLI reports a clean locked-buffer message. Rewrites
  also use unique per-writer temp names (stale-lock reclaim can still admit a
  second writer; unique names bound that to last-rename-wins, never a torn file),
  and the hook enforces that the persisted `agent_id` join key equals the
  pattern-validated hook id.
- **Buffer TTL 24h → 30 days**, aligned with Claude Code transcript retention
  (`cleanupPeriodDays` default). The old 24h label was cosmetic — nothing
  auto-deleted, so 95%+ of entries sat "expired" but present.
- **Expiry is now real: GC-on-append.** `appendToBuffer` opportunistically runs
  `cleanupExpired()` after each capture (own lock; best-effort). Entries past
  TTL are actually removed rather than accumulating behind a `-a` flag.
- **Display fallback honors ADR-0001.** Untagged entries in `buffer list` show
  the project directory name (then agent id) instead of the literal `unknown`.
  `entriesToTrackerFormat` falls back to `agent_id` for the name — tracker saves
  enforce unique agent names per run, so a shared `unknown` literal collides.

## [0.6.0] - 2026-06-28

> **First npm release carrying Codex (OpenAI) support.** npm `latest` was `0.4.0`
> (Claude Code only); `0.5.0`/`0.5.1` (which added the Codex provider and its fixes)
> were never published. Upgrading from `0.4.0` therefore brings the **entire Codex
> session-rollout provider** — `--provider codex`, UUIDv7 auto-routing, Codex token
> fields — *plus* the `0.6.0` cross-harness work below. See the `[0.5.0]` and `[0.5.1]`
> entries for the Codex provider details.

### Added

- **Cross-harness token components carried through the tracker wire** (the §1.2
  data-death point). `toTrackerFormat` and `entriesToTrackerFormat` now emit
  `cached_input_tokens`, `reasoning_output_tokens`, `thinking_tokens`,
  `tool_tokens`, and `harness`. New `thinking`/`tool` fields on `TokenMetrics`
  (forward-compat for the Gemini provider). Display renders the new components.

### Changed

- **BREAKING (field rename): `AgentMetrics.provider` → `harness`**, values
  `'claude'` → `'claude-code'` (`'codex'` unchanged). Canonical harness vocabulary
  §2.4. The `ExtractOptions.provider` *dispatch option* is unrelated and unchanged.
- **Codex `total_effective` formula fix** — drop the `+ reasoning_output` term:
  `(input − cached_input) + output`. reasoning_output is a subset of GROSS output
  (already inside `output`); adding it double-counted. **Behavioral** — Codex
  `total_effective` decreases by the reasoning amount (G3: leave historical). §3.3.

### Fixed

- **CXA-1 (critical): Codex `token_count` without `total_token_usage` no longer
  zeroes all token metrics.** The handler now only overwrites accumulated usage
  when the event actually carries totals (keeps the last good value) — previously
  a trailing tokenless event clobbered everything to 0 silently.
- **F5 (critical): a buffer entry with `metrics` but no `tokens` no longer crashes
  the save_run batch.** `isValidBufferEntry` now requires `metrics.tokens`, and
  `entriesToTrackerFormat` skips tokenless entries defensively — one malformed
  entry can no longer TypeError the whole ship pipeline.
- **Codex `total_effective` clamped at 0** (issue 7ecac2a3): `Math.max(0, input −
  cached_input) + output` — a provider reporting `cached_input > input` can never
  drive the total negative.
- README Quick Start now leads with `list` and `extract` for npm-first users,
  reserving `report` for hook-buffer captures.
- README TypeScript examples now preserve `extractAgentMetrics` nullability and
  avoid undocumented top-level `await` assumptions.
- README command reference now documents `report --provider codex` as an
  accepted guidance path.
- Public TSDoc now covers Codex/Claude path helper return contracts,
  `isToolUseBlock`, and `logMetricsCapture` usage.
- Invalid Claude JSONL records now report the expected minimum fields in their
  warning message.

## [0.5.1] - 2026-06-27

### Fixed

- `list --provider auto` now sorts mixed Claude and Codex runs by file mtime
  before applying `--limit`.
- `list --project` now filters both Claude and Codex session files.
- `report --provider` now validates provider choices through Commander.
- README and CLI descriptions now consistently describe Claude Code and Codex
  provider support.
- Package publish configuration excludes internal test utilities from the
  production tarball.

## [0.5.0] - 2026-06-27

### Added

- Codex metrics provider for local Codex JSONL session rollouts under
  `~/.codex/sessions/` or `$CODEX_HOME/sessions/`.
- Provider-aware extraction via `--provider auto|claude|codex`; UUIDv7
  agent ids route to Codex in auto mode.
- Codex-aware token fields on `AgentMetrics`, including
  `tokens.cached_input`, `tokens.reasoning_output`, and
  `execution.reasoning_record_count`.
- `list --provider codex` and `find <uuidv7> --provider codex` support for
  Codex subagent rollouts.
- Package validation coverage for Codex single-turn extraction, multi-turn
  aggregation, provider dispatch, and CLI provider behavior.

### Changed

- Package description and README now describe Claude Code and Codex support.
- Buffer defaults are resolved lazily so tests and CLI invocations respect the
  current `HOME` environment instead of an import-time value.
- `report` remains Claude-buffer-backed in this release. Codex users should use
  `agent-metrics list --provider codex` and
  `agent-metrics extract <id> --provider codex`.

## [0.4.0] - 2026-05-29

### Changed

- **Breaking: agent detection is explicit-tag-only.** `detectAgentName`
  now returns the value of an `[agent:name]` tag in the first user
  message, or `null`. The 22-entry hardcoded `AGENT_PATTERNS` table is
  removed (the ecosystem has grown to 189+ agents; an enumerated list no
  longer represents reality). See `docs/decisions/0001-explicit-tag-detection.md`.
- **Breaking: legacy `[validator:name]` tag form is no longer recognized.**
  Workflow commands have emitted `[agent:...]` since the March 2026
  rename; accepting the old form preserved naming drift the Confucius
  forecaster flagged at that migration.
- Removed `AGENT_PATTERNS`, `AgentPattern`, and `matchAgentPattern` from
  `hook.ts` (none were re-exported from `index.ts` — internal only).

### Added

- `docs/decisions/` with three ADRs (explicit-tag detection, JSONL
  buffer, sync lock).

## [0.3.1] - 2026-05-28

### Fixed

- **Claude Code 2.1.145 compatibility** — `slug` field was dropped from subagent transcript messages starting in Claude Code 2.1.145, causing every message to fail the extractor's validator and the SubagentStop hook to silently produce no buffer entries. `slug` is now optional on `RawAgentMessage`; `AgentMetrics.slug` falls back to `agentId` when absent. Regression test added.

## [0.3.0] - 2026-04-02

### Added

- **Agent Name column** in report — auto-detected from `[agent:name]` tags, pattern matching, or project directory fallback
- **Cache% column** in report — shows cache hit rate per agent (`cache_read / total * 100`)
- **Batch extract** — `agent-metrics extract id1 id2 id3` accepts multiple agent IDs, outputs combined JSON array
- **`--json` flag** — alias for `-f json` on extract command (universal CLI convention)
- **`--agent-names` flag** — comma-separated names for batch tracker format: `extract id1 id2 -f tracker --agent-names "code-validator,test-architect"`
- **Workflow grouping** in report — agents sharing the same `prompt_id` (spawned from same user message) are grouped with box-drawing header showing agent count and total duration/tokens
- **`prompt_id` field** on `AgentMetrics` and `BufferEntry` — extracted from first transcript message for workflow grouping
- **Comprehensive `examples` command** — rewritten with Quick Start, Tracker Integration workflow, column documentation, and output format examples

### Changed

- Report project column shows last path segment fully (`ops-uluops-api`) instead of truncated 2-segment path
- Report table width increased from 85 to 110 chars for Agent Name and Cache% columns
- Extract command now variadic: `<agent-id>` → `<agent-ids...>`
- Tracker format batch output: single object for 1 agent, JSON array for multiple

## [0.2.0] - 2026-03-29

Published without an entry at the time; written on 2026-12-26 from the release commit (`bf134f8`).

### Changed

- Fixed CLI path scanning, refactored the buffer and extractor, extracted the lock module, added JSDoc coverage and a package `exports` field, and resolved the open tracker issues (26).

## [0.1.0] - 2026-03-08

### Added

- Core metrics extraction from Claude Code agent JSONL session files
- Token metrics with full cache breakdown (input, output, cache_creation, cache_read, total_effective, total_raw)
- Execution metrics (message count, tool use count, tool breakdown, error count)
- Global metrics buffer with JSONL storage and file locking for concurrent access
- Buffer commands: list, session, gc, clear, status
- SubagentStop hook handler for automatic metrics capture
- CLI commands: extract, find, list, compare, report, examples
- Log commands: tail, stats
- Tracker-compatible output format for validation pipeline integration
- Buffer query filtering by session, agent, validator, project, time window
- 24-hour TTL with automatic garbage collection
- Cross-platform support (Linux, macOS, WSL)

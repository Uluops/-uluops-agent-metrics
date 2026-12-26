**[UluOps](https://uluops.ai)** · The operations layer for agentic work

UluOps turns agent runs into tracked findings — scored, fingerprinted, and carried forward until they're resolved.

---

# Agent Metrics

Extract accurate, normalized metrics from agent session files across coding harnesses.

## Overview

Coding harnesses record execution data in their own on-disk formats. This utility reads those formats and normalizes token counts, timing, and execution statistics into a shared shape. Each record carries a `harness` field (`claude-code` or `codex`) identifying its origin; the available observations and counter meanings still depend on the harness.

**Supported harnesses:**

- **Claude Code** — agent (Task tool) session files under `~/.claude/projects/`
- **Codex** — subagent session rollouts under `~/.codex/sessions/` (or `$CODEX_HOME/sessions/`)
- **Planned** — Gemini CLI and OpenCode. The extractor architecture is harness-agnostic (a per-harness reader feeding a shared normalizer).

`--provider auto|claude|codex` chooses which reader a command uses (default `auto` decides from the agent ID). It takes reader names, so the `harness` value `claude-code` is not accepted there. Harness-specific token components (e.g. Codex `cached_input`, `reasoning_output`) are additive optional fields.

### Current measurement limits

Codex extraction reads a cumulative session snapshot. Reusing an agent for a
follow-up includes earlier work in its totals; repeated captures are not separate
executions and should not be summed. Turn-scoped execution IDs and capture
deduplication remain proposed work, not features of this release.

Missing Codex token usage still falls back to zero in the current output contract.
A zero therefore does not prove that no tokens were used. Malformed later usage
records retain the last valid cumulative totals. Tool counts describe recorded
calls, and Codex error counts recognize structured failure results; they are not
a guarantee that every failed operation was observed.

## Contents

- [Overview](#overview)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Usage](#usage)
- [Output Formats](#output-formats)
- [Token Calculations](#token-calculations)
- [Auto-Capture with SubagentStop Hook](#auto-capture-with-subagentstop-hook)
- [Manual Integration with Validation Workflows](#manual-integration-with-validation-workflows)
- [Data Source](#data-source)
- [Commands Reference](#commands-reference)
- [Log Management](#log-management)
- [Programmatic Usage](#programmatic-usage)
- [Persistence](#persistence)
- [Future Enhancements](#future-enhancements)

## Prerequisites

- **Node.js 20.3+** — Required for ESM support, and by the bundled `@uluops/sdk-core` artifact functions (v0.14.0)
- **At least one supported harness:**
  - **Claude Code** — agent session files in `~/.claude/projects/`
  - **Codex** — optional; subagent rollouts in `~/.codex/sessions/` or `$CODEX_HOME/sessions/`

## Installation

### Via npm (Recommended)

```bash
npm install -g @uluops/agent-metrics
```

The `agent-metrics` command is now available globally:

```bash
agent-metrics --version
agent-metrics list
```

If `@uluops/setup` manages your Claude Code hook, the hook runs a separate copy
in `~/.claude/tools/agent-metrics/`. `npm install -g` upgrades the CLI and leaves
that copy as it was; rerun `npx @uluops/setup` to update the hook. Setup installs
the agent-metrics version that its own release pins.

### Via UluOps Setup

If you use [`@uluops/setup`](https://www.npmjs.com/package/@uluops/setup), agent-metrics is installed automatically with its hooks pre-configured (`SubagentStop`, `SubagentStart`, and from agent-metrics 0.14.0 `PreToolUse` on the Agent tool):

```bash
npx @uluops/setup
```

### From Source

```bash
git clone https://github.com/Uluops/-uluops-agent-metrics.git
cd ./-uluops-agent-metrics
npm install
npm run build
npm link
```

`npm link` changes the CLI only. Which command updates the hook depends on how it
was installed:

- **Managed by `@uluops/setup` 0.24.0 or later.** Run `npx @uluops/setup`. The
  hook command is pinned to a hash of the copied files, so replacing the copy by
  hand stops capture (`pin mismatch; run uluops-setup`). `./install.sh` detects
  the pin, installs the CLI, and leaves the hook copy alone.
- **A copy in `~/.claude/tools/agent-metrics/` with an unpinned hook command**
  (an older setup, or registered by hand). `./install.sh` refreshes the copy.

### Development checks

```bash
npm run lint                  # tsc --noEmit
npm test                      # node:test suite (compiled via tsconfig.test.json)
npm run check:pack            # the packed tarball contains no test artifacts (--control proves it can fail)
npm run check:readme-exports  # README import blocks match src/index.ts exports (--control proves it can fail)
npm run check:installed-shape # the hook works from a copy of dist/ with no node_modules (--control likewise)
```

`prepublishOnly` runs `npm test`, `npm run build`, `npm run check:pack`,
`npm run check:installed-shape` and that check's `--control`, in that order: the
test compile writes into `dist/`, so `build` (which cleans first) must come after
it for the tarball to contain only the production emit.

### As a Project Dependency

```bash
npm install @uluops/agent-metrics
```

```typescript
import { extractAgentMetrics, queryBuffer } from '@uluops/agent-metrics';
```

### Uninstall

```bash
npm uninstall -g @uluops/agent-metrics
```

This does not touch `~/.claude/settings.json`. Remove the hook entries you added
by hand (`SubagentStop`, `SubagentStart`, `PreToolUse`), or Claude Code keeps
calling a script that is gone. A hook copy in `~/.claude/tools/agent-metrics/`
also remains (`./install.sh --unlink` removes it, not the settings entries, and keeps
a copy that `@uluops/setup` has pinned), as do
the buffer and logs under `~/.claude/`.

## Usage

### Quick Start

```bash
# List recent Claude Code agent session files
agent-metrics list

# List recent Codex subagent rollouts
agent-metrics list --provider codex

# Extract metrics for a run from the list
agent-metrics extract <agent-id> -f summary

# Show this session's captures (needs the hook: see Auto-Capture below)
agent-metrics report --current

# Show buffer, definition-capture and token-counting statistics
agent-metrics status

# Show usage examples for common workflows
agent-metrics examples
```

`report` and `buffer` read what the hook captured; set it up under
[Auto-Capture](#auto-capture-with-subagentstop-hook).

Output of `agent-metrics list` (one line per agent file found on disk: id, duration, tokens, tool count, project):
```text
Recent Agent Runs
════════════════════════════════════════════════════════════════════════════════

a559bfdfa3bae750a  │  6m 58s    │  430.4k   │  57 tools  │  ops-uluops-api
aaf54a8ba5e6bf3be  │  3m 35s    │  181.9k   │  43 tools  │  ops-uluops-api

Use `agent-metrics extract <agent-id>` for detailed metrics
```

Agent IDs must be passed in full as `list` prints them (17-18 hex characters); there is no prefix matching, and a shortened id fails with "Agent file not found".

`report --current` shows the session it is run from, identified by
`CLAUDE_CODE_SESSION_ID`, which Claude Code sets in its shells. Without that
variable it shows the session with the newest capture, across all projects. A line
above the table names the session and how it was chosen. An empty report says that
the `SubagentStop` hook must be configured.

Output of `agent-metrics report --current` (buffered hook captures, with agent name, model and cache rate, grouped by project; the session line is not reproduced):
```text
Recent Agent Metrics
══════════════════════════════════════════════════════════════════════════════════════════════════════════════

Agent ID            │  Agent Name              │  Model      │  Duration  │  Tokens   │  Cache  │  Tools
──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  ┌ ops-uluops-api (3 agents, 17m total, 585k tokens)
  │ a77373c5debd07e95  │  type-safety-validator    │  sonnet-4-6  │   3m 9s    │  155k     │   93%  │     44
  │ a02cd0561f2543ed0  │  test-architect           │  sonnet-4-6  │   6m 4s    │  268k     │   93%  │     46
  │ aa926931b1d22ba2b  │  public-interface          │  sonnet-4-6  │   8m 42s   │  162k     │   95%  │     58
  └
a5511f269fb53e254    │  code-auditor              │  opus-4-6    │   3m 2s    │  466k     │   88%  │     46
```

Report columns:
- **Agent Name** — the `[agent:name]` tag, else the harness's `agent_type`. A nameless agent shows its project directory in parentheses, e.g. `(my-project)`, else its agent id (also in `buffer list` and `buffer session`)
- **Cache%** — cache hit rate (`cache_read / (cache_read + cache_creation + input) * 100`)
- Agents from the same conversation turn are **grouped** with a summary header

### Extract Metrics

```bash
# Single agent (JSON)
agent-metrics extract <agent-id>
agent-metrics extract <agent-id> --json        # --json alias for -f json
agent-metrics extract <agent-id> -f summary    # Human-readable

# Codex subagent by UUIDv7 id
agent-metrics extract 019eaa28-8e2d-73a2-840f-a00d6cc8795f --provider codex

# Multiple agents (batch) — outputs JSON array
agent-metrics extract <agent-id-1> <agent-id-2> <agent-id-3>

# Tracker-ready format (an agents[] entry for mcp__uluops-tracker__save_run)
agent-metrics extract <agent-id> -f tracker --agent-name code-validator

# Named extraction without buffer writes (useful in read-only sandboxes)
agent-metrics extract <agent-id> -f tracker --agent-name code-validator --no-annotate-buffer

# Batch tracker format with named mapping
agent-metrics extract <agent-id-1> <agent-id-2> <agent-id-3> \
    -f tracker \
    --agent-names "code-validator,test-architect,security-analyst"

# Search one project first
agent-metrics extract <agent-id> -p ~/uluops/ops-uluops-api
```

A batch prints what it found and exits `1` if any requested id was missing or
unusable.

`extract -f tracker` includes the `artifacts` recorded in the agent's buffer entry
and prints the same stderr warnings as `buffer list -f tracker`. `buffer list` and
`buffer session` with `-f tracker` also re-extract each entry from its transcript
while the transcript exists (v0.12.0), because the hook's capture can miss the
agent's final message (74629040).

Named extraction normally annotates matching buffer entries with the supplied
name. `--no-annotate-buffer` skips that write and its lock acquisition while
preserving the name in the output. This works for single and batch extraction.

### Compare Multiple Agents

```bash
agent-metrics compare <agent-id-1> <agent-id-2>
```

### Find Agent File Location

```bash
agent-metrics find <agent-id>
agent-metrics find 019eaa28-8e2d-73a2-840f-a00d6cc8795f --provider codex
```

### List Recent Agent Runs (from disk)

```bash
agent-metrics list
agent-metrics list -n 20
agent-metrics list --provider codex
```

Provider defaults to `auto`: UUIDv7 agent ids route to Codex, and Claude-style hex ids route to Claude. `report` remains Claude-buffer-backed in this release; use `list --provider codex` and `extract <id> --provider codex` for Codex runs.

### The two meanings of `-p`

- **`list`, `buffer list`, `reconcile`: a filter.** Only entries whose project
  path partially matches are shown.
- **`extract`, `find`, `compare`: a search order.** That project is searched
  first, then every project. A match from another project is returned with a
  warning on stderr. The flag has no effect on Codex ids, which is also warned.

## Output Formats

### JSON (default)

Complete metrics object:

```json
{
  "harness": "claude-code",
  "agent_id": "a80e24f1c2d3e4f5a",
  "session_id": "ea588859-88cd-4511-851a-4fe928cd77c7",
  "slug": "humble-forging-pony",
  "model": "claude-sonnet-4-5-20250929",
  "git_branch": "main",
  "cwd": "/home/user/project",
  "claude_code_version": "2.0.76",
  "prompt_id": "31853822-649f-45aa-a7ae-0027726335c5",
  "start_time": "2026-01-07T20:07:03.733Z",
  "end_time": "2026-01-07T20:08:56.859Z",
  "duration_ms": 113126,
  "duration_formatted": "1m 53s",
  "tokens": {
    "input": 667,
    "output": 1510,
    "cache_creation": 63236,
    "cache_read": 315202,
    "total_effective": 65413,
    "total_raw": 380615,
    "counting": "per-response"
  },
  "execution": {
    "message_count": 30,
    "line_count": 41,
    "usage_conflicts": 2,
    "usage_regressions": 0,
    "tool_use_count": 13,
    "tool_breakdown": { "Bash": 12, "Read": 1 },
    "error_count": 0
  }
}
```

Codex metrics use the same top-level shape with `harness: "codex"` and Codex-specific additive fields such as `codex_cli_version`, `parent_thread_id`, `tokens.cached_input`, `tokens.reasoning_output`, and `execution.reasoning_record_count`.

> **v0.6.0:** the top-level metrics field was renamed `provider` → `harness` (values `claude` → `claude-code`; `codex` unchanged). The `--provider` *CLI option* was not renamed: it chooses the reader and takes `claude`, while `harness` reports where a record came from. `tokens` also gained optional `thinking` / `tool` components (subsets of gross output, populated by future providers), and the record carries `harness` through to the tracker wire.

### Summary Format

```text
Agent Metrics: a80e24f1c2d3e4f5a
══════════════════════════════════════════════════════

┌─ Identification
│  Agent ID:    a80e24f1c2d3e4f5a
│  Session:     ea588859-88c...
│  Slug:        humble-forging-pony

┌─ Context
│  Model:       claude-sonnet-4-5-20250929
│  Harness:     claude-code
│  Branch:      main
│  Version:     2.0.76

┌─ Timing
│  Start:       2026-01-07T20:07:03.733Z
│  End:         2026-01-07T20:08:56.859Z
│  Duration:    1m 53s (113,126ms)

┌─ Tokens
│  Input:       667
│  Output:      1,510
│  Cache Create:63,236
│  Cache Read:  315,202
│  ─────────────
│  Effective:   65,413 (excl. cache reads)
│  Raw Total:   380,615

┌─ Execution
│  Messages:    30
│  Tool Uses:   13
│  Errors:      0

┌─ Tool Breakdown
│  Bash: 12
│  Read: 1
```

### Tracker Format

An `agents[]` entry for `save_run`, holding the metrics part only: the caller adds
`decision`, which `save_run` requires. Send it to `save_run`, not `update_run`:
`update_run` takes flat token fields and silently drops `tokens` and
`definition_version`.

```json
{
  "name": "prompt-quality-validator",
  "agent_id": "a80e24f1c2d3e4f5a",
  "model": "claude-sonnet-4-5-20250929",
  "harness": "claude-code",
  "tokens": {
    "input_tokens": 667,
    "output_tokens": 1510,
    "cache_creation_tokens": 63236,
    "cache_read_tokens": 315202,
    "total_effective_tokens": 65413
  },
  "duration_ms": 113126,
  "definition_version": "1.4.0"
}
```

`agent_id` (v0.7.0) is the transcript/agent provenance id — it makes the saved
tracker row joinable back to its buffer entry and session transcript.

`definition_version` (v0.12.0) is the version of the agent definition that **ran**,
captured by the hooks (see [Definition capture](#definition-capture-v0120)). Splice
it with the rest of the entry: the tracker credits a run to an agent version only
when the caller sends that agent's own version, and stores a server-filled
`inferred-latest` (counted toward no version) when it is absent. It is **omitted**
whenever the definition could not be named — never guessed — whenever the entry is
reported under a different name than the definition's own, and when the label is
longer than 50 characters (`save_run` rejects the whole call on an over-long value, and
a truncated label would name a version that does not exist). The content hash and
path stay in the buffer: `save_run`'s `agents[]` schema has no field for them and
strips undeclared keys with a 201, so sending them would record nothing.

`artifacts` (v0.14.0) is what the instance reviewed, present only when its prompt
carried `[target:<kind>:<path>]` tags (see [Artifact capture](#artifact-capture-target-tags-v0140)).
Each object is sdk-core's declaration, exactly as `ulu artifact describe` prints it,
hashed before the agent started.

## Token Calculations

| Metric | Claude calculation | Codex calculation | Use Case |
|--------|--------------------|-------------------|----------|
| `total_effective` | `input + cache_creation + output` | `(input - cached_input) + output` | Provider-local tracker parity |
| `total_raw` | All tokens summed | Codex-reported `total_tokens` | True total processed |

**Note:** Cache reads are excluded from Claude `total_effective` because they're significantly cheaper than other token types. Codex cached input is likewise subtracted (the analog of Claude's excluded cache read). `reasoning_output` (and `thinking`/`tool`) are **subsets of gross `output`** — stored for cost breakdown but **never added** to `total_effective` (v0.6.0 removed the prior `+ reasoning_output` double-count). OpenAI cached input is discounted rather than free, so cross-provider cost rollups should re-price from raw provider token fields.

### Each API response is counted once (v0.13.0)

> **Figures captured before 0.13.0 can read about 2× high.** `buffer list -f tracker`
> and `buffer session -f tracker` recount such an entry while its transcript exists,
> and name on stderr any they cannot. `-f json`, the table views and `report` show
> the stored capture.

Claude Code writes one transcript line per content block (thinking, text, each `tool_use`), and every line of one API response repeats that response's `message.id`, `requestId` and full `usage`. Up to 0.12.1 agent-metrics summed `usage` per line, counting a response once per block: 2.10× across 1,944 transcripts (2026-10-30), 2.26× across 2,466 (2026-11-18), varying by agent with the number of blocks.

From 0.13.0 the Claude extractor folds usage per response:

- **Key:** `message.id`; else the line's `requestId`; else the line itself (counted once, as before).
- **Last repeat wins.** Differing repeats differ only in `output_tokens`, rising to the full count on the last line (11,101 of 11,101 conflicting responses on 2026-10-30; 4,217 of 4,217 on 2026-11-18). This is measured on Claude Code 2.1.280–2.1.316 only and applied to every version, so two counters watch for a change. `execution.usage_conflicts` counts differing repeats. `execution.usage_regressions` counts responses where a later repeat was *lower* than an earlier one in any component. None has been observed. A non-zero value means Claude Code changed how it writes usage and the rule needs review. `buffer list -f tracker` / `buffer session -f tracker` print a warning on stderr for it, and `agent-metrics status` counts it.
- **A malformed or partial repeat never erases a good one.** A repeat's field that is missing or not a finite number keeps the value from the response's earlier lines, and a `usage` that is not an object is ignored. Under last-wins, a bad final line would otherwise zero the whole response.
- **Not deduplicated:** tool counts, tool breakdown, error count, model and timestamps. Each block appears on exactly one line.
- **`execution.message_count`** is distinct assistant responses plus user and `tool_result` lines. `execution.line_count` is the raw line count (what `message_count` meant before 0.13.0).
- **`tokens.counting: "per-response"`** marks figures counted this way. A Claude Code entry without it was counted per line. (Codex entries never carry it and were never inflated.)
- **Legacy entries.** `buffer list -f tracker` / `buffer session -f tracker` re-extract buffer entries from their transcripts. An entry whose transcript is gone keeps its old figures, since nothing remains to recount it from; it is named on stderr, as is a re-extraction that fails and falls back to the stored capture. **Only `-f tracker` re-extracts.**
- **The marker is not sent** in `-f tracker` output. The tracker's `agents[]` schema has no field for it (an undeclared key is stripped with a 201), so rows saved before and after the upgrade cannot be told apart row by row.

Codex extraction is unaffected: it reads the session's cumulative usage snapshot and never sums lines.

A single-turn agent typically has `cache_read` of 0, having no earlier context to read.

## Auto-Capture with SubagentStop Hook

The agent-metrics hook automatically captures metrics when any Task tool agent completes. This enables accurate token tracking across validation workflows.

### How It Works

1. When a Task tool agent finishes, Claude Code fires a `SubagentStop` hook
2. The hook receives the agent's transcript path (`~/.claude/projects/.../agent-{id}.jsonl`)
3. agent-metrics extracts tokens, timing, and execution stats from the transcript
4. Metrics are written to a global buffer (`~/.claude/agent-metrics-buffer.jsonl`)
5. Buffer entries expire after 30 days, aligned with Claude Code transcript
   retention (only library callers can change this, through
   `BufferConfig.defaultTTL`; the hook and CLI have no setting); expired entries are garbage-collected opportunistically
   on the next append (v0.7.0 — expiry is enforced, not a passive label)
6. Buffer lines the reader cannot validate (malformed JSON, or entries missing a
   field every consumer dereferences) are skipped with a stderr warning naming
   the missing field, and are preserved verbatim across GC and other rewrites
   rather than deleted (v0.9.0). The hook itself never fails the parent session:
   stdin is read under a hard deadline and a 1MB cap, and every capture-path
   failure is logged rather than thrown.

> **BREAKING (v0.7.0):** buffer-rewrite operations are fail-closed. When the
> buffer lock cannot be acquired, `cleanupExpired`, `clearSession`,
> `clearAgents`, and `annotateBufferEntries` now throw `LockAcquisitionError`
> (exported) instead of proceeding unlocked — an unlocked read-modify-rewrite
> could silently destroy concurrently-captured entries. Catch it to retry or
> skip: `catch (e) { if (e instanceof LockAcquisitionError) ... }`. The
> `buffer clear` CLI reports a clean locked-buffer message; hook capture
> (`appendToBuffer`) is unchanged — it was already fail-closed.

### Setup

`@uluops/setup` configures this hook automatically. For a manual global npm
install, first locate the package root:

```bash
npm root -g
```

Then add the hook to `~/.claude/settings.json` with the matching absolute path:

```json
{
  "hooks": {
    "SubagentStop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /opt/homebrew/lib/node_modules/@uluops/agent-metrics/dist/hook.js",
            "timeout": 30
          }
        ]
      }
    ],
    "SubagentStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node /opt/homebrew/lib/node_modules/@uluops/agent-metrics/dist/hook.js",
            "timeout": 30
          }
        ]
      }
    ],
    "PreToolUse": [
      {
        "matcher": "Agent|Task",
        "hooks": [
          {
            "type": "command",
            "command": "node /opt/homebrew/lib/node_modules/@uluops/agent-metrics/dist/hook.js",
            "timeout": 30
          }
        ]
      }
    ]
  }
}
```

`PreToolUse` (v0.14.0) declares the `[target:]` artifacts in an Agent call's prompt before
the subagent starts (see [Artifact capture](#artifact-capture-target-tags-v0140)). Keep the
`matcher`: without it the hook runs on every tool call.

**What the hook prints.** `{"decision":"approve"}` only for a payload it parsed whose
`hook_event_name` is `SubagentStop`. For every other event, and for a payload that is
oversized (over 1 MiB), late, truncated or unparseable, it prints nothing, which leaves
permission prompts alone.

**Do not register `PreToolUse` for agent-metrics before 0.14.0**, which answers every event other
than `SubagentStart` with `{"decision":"approve"}`; on `PreToolUse` that permits the call
without your permission prompt.

`SubagentStart` (v0.12.0) runs the same script, which dispatches on `hook_event_name`;
it records the definition each subagent was spawned with (see
[Definition capture](#definition-capture-v0120)). The 30 s timeout matches what
`@uluops/setup` installs: the stop path waits up to 3 s for the transcript to settle
(tracker 74629040), and the old 10 s left little headroom on a loaded machine.

### Definition capture (v0.12.0)

The hook records which agent definition each subagent ran, so `-f tracker` output
carries `definition_version` without the orchestrator typing it.

- **At `SubagentStart`** the hook resolves the subagent's `agent_type` to the installed
  definition whose frontmatter `name` matches, in Claude Code's documented order: each
  project `.claude/agents` from the working directory upward (closest first), then
  `~/.claude/agents`. It records the version, content sha256 and path in
  `~/.claude/agent-metrics-spawns.jsonl`, keyed by `agent_id`. Claude Code loads the full
  definition at spawn, so this names what will run.
- **At `SubagentStop`** it re-hashes the file and attaches the capture to the buffer entry.

| Situation | Result |
|---|---|
| unchanged since spawn | `definition` recorded, `captured_at: "spawn"` |
| file changed between spawn and stop (a reinstall mid-run) | omitted, `definition_unresolved: "changed-during-run"` |
| file modified within 30s before spawn (Claude Code's reload lag) | omitted, `"reload-window"` |
| no spawn record (SubagentStart hook not configured), file untouched for ≥30s before the agent started | captured at stop, `captured_at: "stop"` |
| no spawn record, file modified later than that (or the start time is unknown) | omitted, `"unverified-at-stop"` |
| a failure inside the capture itself | omitted, `"capture-error"`; the token metrics are still recorded |
| no file / no `version:` / several same-level files at different versions | omitted, `"no-file"` / `"no-version"` / `"ambiguous"` |
| an `[agent:name]` tag naming a different definition than the one that ran | omitted, `"tag-mismatch"` |
| a plugin-scoped agent type (`plugin:name`) | omitted, `"plugin-scoped"` |

**Never guess.** A missing version costs one run's attribution, which is counted; a
wrong one credits another version silently. `agent-metrics status` reports how many
entries carry a version, which causes left the rest without one, how many entries have
no agent name, and how many are still spilled.

**Limit.** The version label is what the file says. A definition edited and reinstalled
without a version bump still reports the old label; the sha256 in the buffer is the
evidence for a later content comparison.

To enable definition capture, register `SubagentStart` beside `SubagentStop` with the same
command (the hook dispatches on `hook_event_name`), as the block under [Setup](#setup) does.

### Artifact capture: `[target:]` tags (v0.14.0)

An orchestrator that saves a run by hand (`save_run` through ops-mcp) names what each agent
reviews with a tag in the agent's prompt, beside `[run:<token>]`:

```text
Review the spec. [run:my-project-review-31948701-01] [target:spec:specs/foo-spec-v0_2_0.md]
```

`<kind>` is one of `spec plan code test docs design definition data config analysis`;
`<path>` is a file or directory, absolute or relative to the session's working directory,
and runs to the closing `]`. Several tags are allowed (up to 50), all on the prompt's first
line (see [Where tags are read](#where-tags-are-read-v0150)).

- **At `PreToolUse` on the Agent tool**, before the subagent exists, the hook declares each
  tag with `@uluops/sdk-core`'s `describeArtifact`: canonical `repo`, repo-relative `path`,
  the `hash` of the content at that moment, and `revisionOf` from the versioned-filename
  convention. It records them in `~/.claude/agent-metrics-targets.jsonl`, keyed by the
  call's `tool_use_id`.
- **At `SubagentStop`** it reads the subagent's `meta.json` (in the session's `subagents/`
  folder, also when Remote Control hands the hook its mirrored transcript), whose
  `toolUseId` names the spawning call, and attaches that record's artifacts to the buffer
  entry. `-f tracker` emits them as the agent entry's `artifacts`.

The hash is the revision **at spawn** (effectiveness-analytics D15, D67): an edit to the
target while the agent runs does not reach it. Why `PreToolUse` and not `SubagentStart`:
Claude Code 2.1.316 sends `SubagentStart` no `tool_use_id`, and writes the subagent's
transcript only after that hook returns, so no spawn-time hook but `PreToolUse` can read
the prompt.

| Situation | Result |
|---|---|
| tag joined | the artifact, with its spawn `hash` |
| target missing or unreadable at spawn | the artifact, `hash: null`, `hashError` from sdk-core |
| no `meta.json`, no `toolUseId` in it, or no `PreToolUse` record (hook not installed) | the artifact, `hash: null`, `hashError: "not hashed at spawn: <cause>"`; never hashed at stop |
| an unknown `<kind>`, or a path sdk-core cannot place in a repository | no artifact; the cause is in `target_errors` |

Everything in the last three rows is also printed as a warning on stderr by `-f tracker`
(`extract`, `buffer list`, `buffer session`).
A tag that fails never costs the token capture.

**Limits.** `meta.json` is undocumented Claude Code state; if a later version drops it, every
row takes the third case above, visibly. Install shape: `@uluops/setup` copies `dist/`
without `node_modules`, so `npm run build` bundles sdk-core's artifact functions into
`dist/sdk-core-artifacts.js`, and `npm run check:installed-shape` proves the copied hook
declares a tag (its `--control` proves an unbundled copy fails).

To enable it, register all three events in the [Setup](#setup) block. `PreToolUse` is the
one that hashes; without it every artifact has `hash: null`.

### Agent Detection

The hook detects the agent name from an explicit tag on the first line of
the prompt:

```text
[agent:code-validator] Validate code quality on this directory
```

Tag matching is case-insensitive; the resulting name is lowercased.

Name resolution precedence (v0.7.0): explicit `[agent:name]` tag → the
harness-reported `agent_type` field on the hook payload (when the Claude Code
version delivers it — the hook debug-logs payload key names, so presence is
observable per capture) → nameless. In `report`, `buffer list` and `buffer session`
a nameless entry shows its project directory in parentheses, e.g. `(my-project)`,
else the agent id; `-f tracker` output uses the agent id. Workflow commands emit tags automatically;
direct user invocations can include a tag manually. The `agent_type` fallback is
sanitized before persistence (control characters stripped, capped at 64 chars,
v0.7.1): a stray newline would otherwise split a JSONL buffer line and silently
drop the entry on read.

Names supplied later at extract time (`extract --agent-name/--agent-names`)
are written back onto the matching buffer entries (best-effort), so earlier
nameless captures become name-complete for subsequent queries.

See `docs/decisions/0001-explicit-tag-detection.md` for the rationale
(hardcoded name enumeration was removed in v0.4.0).

### Where tags are read (v0.15.0)

`[agent:]`, `[run:]` and `[target:]` count only on the **first non-blank line** of the prompt.
A tag on a later line is text: an argument value, a pasted finding or a quoted report can
contain one without declaring anything. The tags need not start the line.

Claude Code's Workflow tool puts a header above each prompt, and may send the user's request
as a separate message first. The hook reads the first line of the task under the header, and
never the relayed request. The headers are undocumented Claude Code text (seen in 2.1.316 and
2.1.354). If they change, Workflow agents lose their tags, and `reconcile --run` reports the
shortfall.

### Run-Scoped Attribution (v0.8.0)

To attribute token metrics to a *specific pipeline run* — not every agent in a
rolling time window — an orchestrator mints a **run token** and emits it as a
second tag `[run:<token>]` on the prompt's first line, alongside `[agent:name]`:

```text
[agent:code-validator] [run:my-project-ship-31948701-01] Validate this directory
```

The hook persists the token as `run_id` on the buffer entry, and
`buffer list --run <token>` returns exactly the agents tagged with it. The
vocabulary spans three layers, all referring to the same token:

| Layer | Form | Where |
|-------|------|-------|
| Prompt tag | `[run:<token>]` | first line of the prompt (what the orchestrator emits) |
| Buffer field | `run_id` | `BufferEntry` / `-f json` output |
| Query | `--run <token>` (CLI) / `queryBuffer({ runId })` (API) | selection |

**Token grammar:** `[a-z0-9][a-z0-9-]{2,63}`: 3–64 letters, digits and hyphens,
starting with a letter or digit, matched case-insensitively and stored lowercase. A convenient scheme is
`<project>-<workflow>-<session8>-<nonce>`, where `<session8>` is the first 8 hex
chars of the Claude Code session id — e.g. `my-project-ship-31948701-01`.

`run_id` is a **query key only** — it is deliberately *not* emitted in
`-f tracker` output (the tracker `save_run agents[]` schema has no field for it and would strip it with a 201), but it
*is* visible in `-f json`. See `docs/decisions/0004-run-scoped-attribution.md`
for the full rationale.

**Reconciling the count (v0.10.0):** a dropped `[run:]` tag silently drops that
agent from a `--run` result — see ADR-0004's Consequences. The count-check
that catches this is now in-artifact, not just a consumer-side obligation:

```bash
# Compare attributed agents to an independently-derived expected count
agent-metrics reconcile --run my-project-ship-31948701-01 --expect 9 -f json
```

Exits `0` on an exact or over-collected match, `1` on a shortfall, `2` on a
usage error (see [Core Commands](#core-commands) for the full exit-code
contract). The expected count's provenance is still the caller's
responsibility — `reconcile` mechanizes the *comparison*, not the
*expectation*; see `docs/decisions/0004-run-scoped-attribution.md`.

### Working with the Buffer

```bash
# Check buffer status
agent-metrics buffer status

# List all buffered entries
agent-metrics buffer list

# Filter by agent name
agent-metrics buffer list --agent-name code-validator

# Filter to exactly one pipeline run by its run token (v0.8.0)
agent-metrics buffer list --run my-project-ship-31948701-01 -f tracker

# Get all entries for a session (useful for workflows)
agent-metrics buffer session <session-id>

# Output in tracker format for save_run
agent-metrics buffer session <session-id> --format tracker

# Clean up expired entries
agent-metrics buffer clear --expired

# Clear entries for a specific session
agent-metrics buffer clear --session <session-id>

# Clear specific agent IDs
agent-metrics buffer clear --agents <agent-id-1> <agent-id-2>
```

### Workflow Integration

After running a multi-agent workflow:

```bash
# Get session ID from parent conversation
SESSION_ID="ea588859-88cd-4511-851a-4fe928cd77c7"

# Get all agents' metrics in tracker format
agent-metrics buffer session $SESSION_ID --format tracker
```

For **run-scoped** collection (only the agents of one pipeline run, even when
other agents ran concurrently in the same session), tag every agent prompt with
`[run:<token>]` and collect by that token instead of a time window:

```bash
# Exactly this run's agents — no cross-session pollution
agent-metrics buffer list --run my-project-ship-31948701-01 -f tracker -p "$TARGET"
```

This replaces the older `--since <duration>m` window, which could pull in agents
from unrelated concurrent runs.

Output for `save_run`'s `agents[]` (add each agent's `decision`):

```json
[
  {
    "name": "code-validator",
    "agent_id": "a80e24f1c2d3e4f5a",
    "model": "claude-sonnet-4-5-20250929",
    "harness": "claude-code",
    "tokens": { "input_tokens": 667, "output_tokens": 1510, "cache_creation_tokens": 63236, "cache_read_tokens": 315202, "total_effective_tokens": 65413 },
    "duration_ms": 113126
  },
  {
    "name": "test-architect",
    "agent_id": "ab1c2d3e4f5a6b7c8",
    "model": "claude-sonnet-4-5-20250929",
    "harness": "claude-code",
    "tokens": { "input_tokens": 1200, "output_tokens": 980, "cache_creation_tokens": 44220, "cache_read_tokens": 210000, "total_effective_tokens": 46400 },
    "duration_ms": 87500
  }
]
```

## Manual Integration with Validation Workflows

After running a validation agent:

```bash
# Get the agent ID from the Task tool response
AGENT_ID="<agent-id>"

# Extract metrics in tracker format
METRICS=$(agent-metrics extract "$AGENT_ID" --format tracker --agent-name code-validator)

# Add "decision", then use as an agents[] entry in save_run
echo "$METRICS"
```

## Data Source

Agent session files are stored at:
```text
~/.claude/projects/{project-folder}/{session-uuid}/subagents/agent-{id}.jsonl
```

Codex subagent rollout files are stored at:

```text
~/.codex/sessions/YYYY/MM/DD/rollout-{timestamp}-{uuidv7}.jsonl
```

Each JSONL file contains all messages from an agent invocation, including:
- User prompts
- Assistant responses with token usage (one line per content block; each line of a response repeats its `message.id` and `usage` — see [Each API response is counted once](#each-api-response-is-counted-once-v0130))
- Tool invocations and results
- Timestamps for each message
- Harness records (`attachment`, `system`, and since Claude Code 2.1.3xx `api-request`, `api-request-blob`, `api-request-shape`). These are lines, not messages. The `api-request*` records lack the session fields every message carries, and are skipped without a warning (v0.13.1).

## Commands Reference

Run `agent-metrics examples` for a built-in usage guide covering common workflows.

### Core Commands

| Command | Description |
|---------|-------------|
| `status` | Buffer statistics, as `buffer status`, plus definition-capture and token-counting counters |
| `report [-n limit] [-s session] [--current] [--provider auto\|claude\|codex]` | Show recent Claude-buffer auto-captured metrics; `codex` exits with guidance because report is buffer-backed |
| `list [-n <limit>] [-p project] [--provider auto\|claude\|codex]` | List recent agent runs from session files |
| `extract <ids...> [-p project] [-f format] [--json] [-a agent-name] [--agent-names names] [--no-annotate-buffer] [--provider auto\|claude\|codex]` | Extract metrics for one or more agents; optionally skip buffer name write-back and locking |
| `compare <id...> [-p project] [--provider auto\|claude\|codex]` | Compare multiple agents side-by-side (`auto` resolves each id's harness independently, so a mixed Claude+Codex comparison works) |
| `find <id> [-p project] [--provider auto\|claude\|codex]` | Find the file location for an agent |
| `reconcile --run <token> --expect <n> [-p project] [-f text\|json] [-a]` (v0.10.0) | Verify every agent expected in a `--run <token>` was attributed; moves ADR-0004's count-check into this artifact. Exit codes: `0` = attributed matches or exceeds expected (over-collection is benign, reported on stderr); `1` = shortfall only (attributed < expected, likely a dropped `[run:]` tag); `2` = any usage error, so a mistyped flag cannot read as a passing or failing check |
| `examples` | Show usage examples for common workflows |

`reconcile` usage errors are: a missing or malformed `--run`; a missing or
non-integer `--expect` (`1O`, `3.9` and `1abc` are refused); an unknown `-f`
format; an unknown option; an option with no value.

### Buffer Commands

| Command | Description |
|---------|-------------|
| `buffer status` | Show buffer statistics |
| `buffer list [-s session] [--agent-name name] [--run token] [--since duration] [--end-after iso] [--end-before iso] [-p project] [-a] [-f table\|json\|tracker]` | List buffered entries. `--run <token>` filters to a single orchestrator run token (exact match, v0.8.0); a malformed token is an error (exit `1`) |
| `buffer session <id> [-f table\|json\|tracker]` | Get all entries for a session |
| `buffer clear --session <id>` | Clear entries for a session |
| `buffer clear --agents <id...>` | Clear specific agent IDs |
| `buffer clear --expired` | Clear only expired entries (garbage collect) |

Unknown `-f` formats are refused. `buffer status` counts `Unexpired entries`, one
per agent. `buffer clear` counts buffer *lines* (`Cleared 2 buffer lines`), which
can exceed the number of agents, since an agent that stopped twice has two lines.

### Log Commands

| Command | Description |
|---------|-------------|
| `log status` | Show log file statistics |
| `log tail [-n lines] [-f]` | View recent log entries (supports follow mode) |
| `log clear [--all]` | Clear log file (--all removes rotated files) |
| `log path` | Print log file path (useful for scripting) |

## Log Management

The hook logs all operations for debugging and auditing.

### View Log Status

```bash
agent-metrics log status
```

Output:
```text
Agent Metrics Log Status
══════════════════════════════════════════════════
Log file:          /home/user/.claude/agent-metrics.log
Logging enabled:   true
Min level:         info
Max file size:     10.0 MB
Max rotated files: 3

File exists:       true
File size:         12.4 KB
Line count:        156
Rotated files:     0
```

The other log commands are listed under [Log Commands](#log-commands).

## Programmatic Usage

```bash
npm install @uluops/agent-metrics
```

### Core Extraction Functions

```typescript
import {
  extractAgentMetrics,
  extractMetricsFromFile,
  extractMultipleAgentMetrics,
  formatMetricsSummary,
  toTrackerFormat,
} from '@uluops/agent-metrics';

async function main() {
  // Extract by agent ID (searches all projects)
  const metrics = await extractAgentMetrics('<agent-id>');
  if (!metrics) {
    throw new Error('Agent metrics not found');
  }

  console.log(`Duration: ${metrics.duration_formatted}`);
  console.log(`Tokens: ${metrics.tokens.total_effective}`);

  // Extract a Codex subagent by UUIDv7 id
  const codexMetrics = await extractAgentMetrics(
    '019eaa28-8e2d-73a2-840f-a00d6cc8795f',
    { provider: 'codex' }
  );

  // Auto mode routes UUIDv7 ids to Codex and Claude-style hex ids to Claude
  const autoMetrics = await extractAgentMetrics('019eaa28-8e2d-73a2-840f-a00d6cc8795f');

  // Extract from a specific file path
  const metricsFromFile = await extractMetricsFromFile('/path/to/agent-abc123.jsonl');

  // Extract multiple agents at once
  const multipleMetrics = await extractMultipleAgentMetrics(['<agent-id-1>', '<agent-id-2>']);

  // Format as human-readable summary
  const summary = formatMetricsSummary(metrics);
  console.log(summary);

  // Convert to validation tracker format:
  // toTrackerFormat(metrics, name, definitionVersion?, artifacts?)
  const trackerData = toTrackerFormat(metrics, 'code-validator');
}

main().catch((error) => {
  console.error(error);
});
```

### Error signalling

A missing or wrong-typed argument (`agentId`, `agentIds`, `metrics`, `provider`,
`since`, `endTimeAfter`, `endTimeBefore`) throws a `TypeError` naming it.

These functions distinguish "not found" from "found but unusable" differently — check
which contract applies before assuming a `null`/empty result means the same thing as a
missing throw:

- **`extractAgentMetrics`** — can both return `null` AND throw. It returns `null` only when
  no matching agent file could be located at all. If a file WAS found but could not be read
  or contained no valid messages/records, it throws (Claude path via `extractMetricsFromFile`;
  Codex path via `extractCodexMetricsFromFile`). The example above only shows the `null`
  branch — do not assume a bare `if (!metrics) ...` check is sufficient; wrap the call, or let
  the throw propagate, if the file-found-but-corrupt case matters to the caller.
- **`extractMultipleAgentMetrics`** — never rejects the batch. Each id resolves to its metrics
  or to `null` (not-found OR extraction-failed, collapsed); a failure is written to stderr
  naming the id and the reason.
- **`extractMetricsFromFile`** — throws (never returns null) if the path cannot be read, or if
  the file was readable but contained no valid messages.
- **`findAgentFile`** — returns `null` if no matching file exists; does not throw for
  not-found.
- **`appendToBuffer`** — never appends to the buffer without its lock. When the lock cannot
  be acquired (after the 5s backoff), the entry is written to its own file in
  `<buffer>.spill/` and returned (v0.12.0); `readBuffer` includes spilled entries, and the
  next locked append — or any rewrite (`clear*`, `cleanupExpired`, `annotateBufferEntries`)
  — drains them into the buffer first, so a clear removes spilled entries too. It returns `null` (not a throw) only when
  the spill itself fails. Before v0.12.0 a contended entry was skipped and lost.
- **`cleanupExpired`, `clearSession`, `clearAgents`, `annotateBufferEntries`** — throw
  `LockAcquisitionError` on lock contention (unlike `appendToBuffer`, these are explicit
  maintenance/query operations, not a fire-and-forget hook capture).
- **`readBuffer`** — returns `[]` if the buffer file does not exist yet; throws if the file
  exists but cannot be read; skips (not throws) individual lines that fail to parse
  or fail shape validation, with a stderr warning. **Collapses to one entry per `agent_id`** (v0.12.0): a re-woken
  agent stops more than once, and only the latest capture (by `end_time`, then
  `captured_at`) is returned — so `readBuffer().length` counts agent instances, not lines.
  The rewrite operations still act on every raw line: `clearAgents` and
  `annotateBufferEntries` touch all of an agent's lines.

### Buffer Functions

```typescript
import {
  extractAgentMetrics,
  queryBuffer,
  getAllForSession,
  getLatestForSession,
  getBufferStats,
  appendToBuffer,
  clearSession,
  clearAgents,
  cleanupExpired,
  annotateBufferEntries,
  readBuffer,
  readValidEntries,
  entriesToTrackerFormat,
  trackerDefinitionVersion,       // the definition_version -f tracker emits for an entry, or undefined (v0.12.0)
  TRACKER_DEFINITION_VERSION_MAX, // save_run's length limit for definition_version (50)
  definitionCaptureStats,         // definition-capture counters behind `agent-metrics status` (v0.12.0)
  usageCountingStats,             // per-response / legacy Claude / Codex entries, usage conflicts/regressions (v0.13.0)
  trackerSpliceWarnings,          // the stderr warnings -f tracker prints: legacy counts, regressions, targets without a hash (v0.13.0)
  isLegacyClaudeCount,            // true for a Claude Code entry counted per line (before 0.13.0)
  LockAcquisitionError, // thrown by the four rewrite ops under lock contention
} from '@uluops/agent-metrics';

// Query buffer with filters
const entries = queryBuffer({
  sessionId: 'ea588859-88cd-4511-851a-4fe928cd77c7',
  agentName: 'code-validator',
  runId: 'my-project-ship-31948701-01', // exact run token — only agents tagged [run:...] with it (v0.8.0)
  since: new Date(Date.now() - 3600000), // Last hour
  includeExpired: false,
});

// DESTRUCTIVE: cleanupExpired and clearSession delete entries from the real buffer.
// LockAcquisitionError exposes only .message/.name — catch it to retry or skip
try {
  cleanupExpired();
} catch (e) {
  if (e instanceof LockAcquisitionError) {
    // skip or retry
  } else {
    throw e;
  }
}

// Append with a run token so a later queryBuffer({ runId }) / `buffer list --run`
// collects exactly this run's agents (v0.8.0). run_id is a query key only —
// it is NOT emitted into -f tracker output (the tracker schema would strip it).
const metrics = await extractAgentMetrics('<agent-id>');
if (metrics) {
  appendToBuffer(metrics, {
    agentName: 'code-validator',
    runId: 'my-project-ship-31948701-01',
  });
}

// Get all entries for a session (useful for workflows)
const sessionEntries = getAllForSession('ea588859-...');

// Get most recent entry for a session
const latest = getLatestForSession('ea588859-...');

// Get buffer statistics
const stats = getBufferStats();
console.log(`Total entries: ${stats.totalEntries}`);
console.log(`Valid entries: ${stats.validEntries}`);

// One entry per agent instance (including expired); spill files included
const allEntries = readBuffer();

// Read only valid (non-expired) entries
const validEntries = readValidEntries();

// Convert entries to tracker-compatible format
const trackerData = entriesToTrackerFormat(validEntries);

// Cleanup operations (DESTRUCTIVE)
const expiredCount = cleanupExpired();
const clearedCount = clearSession('ea588859-...');
```

### Utility Functions

```typescript
import {
  findAgentFile,
  findRecentAgentFiles,
  findCodexAgentFile,
  findRecentCodexAgentFiles,
  getClaudeProjectsDir,
  getCodexSessionsDir,
  sanitizePathAsFolderName,
  getProjectName,
  extractAgentIdFromFilename,
  extractCodexAgentIdFromFilename,
  parseTimestamp,
  calculateDuration,
  formatDuration,
  formatTokens,
  formatNumber,
  formatModelName,
} from '@uluops/agent-metrics';

// Find agent file location (searches flat and session/subagents layouts)
const location = findAgentFile('<agent-id>');
if (location) {
  console.log(`Path: ${location.filePath}`);
  console.log(`Project: ${location.projectDir}`);
}

// Find recent agent files across all projects
const recentFiles = await findRecentAgentFiles(20); // Last 20
const recentCodexFiles = await findRecentCodexAgentFiles(20);

// Find Codex rollout file location
const codexLocation = await findCodexAgentFile('019eaa28-8e2d-73a2-840f-a00d6cc8795f');

// Path utilities
const projectsDir = getClaudeProjectsDir();           // ~/.claude/projects
const sessionsDir = getCodexSessionsDir();            // ~/.codex/sessions or $CODEX_HOME/sessions
const folder = sanitizePathAsFolderName('/Users/me/myproject'); // "-Users-me-myproject"
const name = getProjectName('/path/to/-Users-me-myproject');    // "myproject"

// Agent ID extraction from filenames
const id = extractAgentIdFromFilename('agent-a80e24f1c2d3e4f5a.jsonl'); // "a80e24f1c2d3e4f5a"
const codexId = extractCodexAgentIdFromFilename(
  'rollout-2026-06-27T03-00-00-000Z-019eaa28-8e2d-73a2-840f-a00d6cc8795f.jsonl'
);

// Timestamp utilities
const date = parseTimestamp('2026-03-29T06:21:53.455Z'); // Date object
const durationMs = calculateDuration(
  '2026-03-29T06:21:53.455Z',
  '2026-03-29T06:25:12.000Z'
); // 198545

// Formatting utilities
console.log(formatDuration(113126));   // "1m 53s"
console.log(formatTokens(65413));      // "65.4k"
console.log(formatNumber(1234567));    // "1,234,567"
console.log(formatModelName('claude-sonnet-4-5-20250929', 12)); // "sonnet-4-5"
```

### Logger Functions

`configureLogger` validates its input and never throws: an `undefined` value, an unknown `minLevel`, a `maxFiles` that is not an integer ≥ 1, or a `maxFileSize` that is not a finite number > 0 is rejected with a stderr warning naming the key and value, and the current setting is retained (never reset to the default). Sibling keys in the same call still apply.

```typescript
import {
  configureLogger,
  getLoggerConfig,
  readRecentLogs,
  getLogStats,
  logDebug,
  logInfo,
  logWarn,
  logError,
  logMetricsCapture,
  logBufferOperation,
} from '@uluops/agent-metrics';

// Configure logger
configureLogger({
  enabled: true,
  minLevel: 'info',
  logPath: '/custom/path/metrics.log',
});

// Get current config
const config = getLoggerConfig();

// Read recent log entries
const lines = readRecentLogs(50);

// Get log file stats
const logStats = getLogStats();
console.log(`File size: ${logStats.sizeBytes}`);
console.log(`Line count: ${logStats.lineCount}`);

// Log messages (if logging enabled)
logInfo('Processing agent metrics');
logDebug('Detailed debug info');
logWarn('Warning message');
logError('Error occurred');

// Structured logging for metrics operations
logMetricsCapture(
  'agent-abc123',
  'session-xyz',
  {
    model: 'claude-sonnet-4-5',
    duration_ms: 5000,
    tokens: {
      input: 1000,
      output: 250,
      cache_creation: 0,
      cache_read: 0,
      total_effective: 1250,
      total_raw: 1250,
    },
    execution: {
      message_count: 4,
      tool_use_count: 1,
      tool_breakdown: { Read: 1 },
      error_count: 0,
    },
  },
  { agentName: 'code-validator', source: 'hook' }
);
logBufferOperation('append', { agent_id: 'abc123', buffer_path: '/path/to/buffer' });
```

### Types

```typescript
import type {
  // Core metrics types
  AgentMetrics,
  TokenMetrics,
  ExecutionMetrics,
  ExtractOptions,
  MetricsProvider,
  AgentFileLocation,
  // Tracker format types
  TrackerTokens,
  TrackerFormat,
  TrackerAgentFormat,
  // Buffer types
  BufferEntry,
  BufferConfig,
  BufferStats,
  AppendOptions,
  BufferQuery,
  BufferDefinition,
  DefinitionCaptureStats,
  UsageCountingStats,
  // Format types
  ExtractFormat,
  BufferFormat,
  // Logger types
  LogLevel,
  LoggerConfig,
  LogStats,
} from '@uluops/agent-metrics';
```

## Persistence

Global npm installs persist through the npm global prefix. If `agent-metrics`
is no longer on `PATH` after reinstalling Node.js or changing package managers,
reinstall the package:

```bash
npm install -g @uluops/agent-metrics
```

If you use `@uluops/setup`, rerun `npx @uluops/setup` to recreate or update its
managed Claude hook files.

**File permissions.** The buffer, lock, GC-throttle marker, and log files
under `~/.claude/` are created with `0600` permissions (owner read/write
only) since 0.10.0; freshly created parent directories with `0700`.
This only applies to files created going forward — an existing buffer
hardens itself automatically at its next rewrite (e.g. the next GC), and an
existing log at its next rotation. To harden an existing installation by
hand (files only, so that directories such as the spill directory keep their
search bit):

```bash
find ~/.claude -maxdepth 1 -type f -name 'agent-metrics*' -exec chmod 600 {} +
```

## Future Enhancements

All planned, with no timeline:

- Redis backend for distributed buffer
- MCP server integration
- Historical trend analysis
- Cost estimation based on token pricing

#!/usr/bin/env node

/**
 * Agent Metrics CLI
 *
 * Command-line interface setup and entry point.
 * Registers all command groups and parses arguments.
 */

import { createRequire } from 'node:module';
import { Command } from 'commander';
import { registerCoreCommands } from './commands/core.js';
import { registerStatusCommands } from './commands/status.js';
import { registerBufferCommands } from './commands/buffer.js';
import { registerLogCommands } from './commands/log.js';
import { registerReconcileCommands } from './commands/reconcile.js';

const require = createRequire(import.meta.url);
const pkg: unknown = require('../package.json');
const version = (pkg && typeof pkg === 'object' && 'version' in pkg && typeof (pkg as Record<string, unknown>).version === 'string')
  ? (pkg as { version: string }).version
  : '0.0.0';

const program = new Command();

program
  .name('agent-metrics')
  .description('Extract accurate metrics from Claude Code and Codex agent session files')
  .version(version);

// Register all command groups
registerCoreCommands(program);
registerStatusCommands(program);
registerBufferCommands(program);
registerLogCommands(program);
registerReconcileCommands(program);

// Examples command
program
  .command('examples')
  .description('Show usage examples for common workflows')
  .action(() => {
    console.log(`
Agent Metrics - Usage Examples
══════════════════════════════════════════════════════════════════════════════

QUICK START
──────────────────────────────────────────────────────────────────────────────

  See what this session's agents used:
    $ agent-metrics report --current

  See all recent agent metrics:
    $ agent-metrics report
    $ agent-metrics report -n 50


EXTRACT METRICS
──────────────────────────────────────────────────────────────────────────────

  <agent-id> is the full id from the Agent ID column of 'agent-metrics list'.

  Single agent (JSON output):
    $ agent-metrics extract <agent-id>
    $ agent-metrics extract <agent-id> -f summary
    $ agent-metrics extract <codex-agent-id> --provider codex

  Several agents (exits 1 if any was not found; the rest are still printed):
    $ agent-metrics extract <agent-id> <agent-id> -f summary

  Tracker rows are under TRACKER INTEGRATION below.


COMPARE AGENTS
──────────────────────────────────────────────────────────────────────────────

  Side-by-side comparison table:
    $ agent-metrics compare <agent-id> <agent-id>

  Find agent file location:
    $ agent-metrics find <agent-id>
    $ agent-metrics find <codex-agent-id> --provider codex

  List recent runs from disk:
    $ agent-metrics list
    $ agent-metrics list --limit 20
    $ agent-metrics list --provider codex


REPORT COLUMNS
──────────────────────────────────────────────────────────────────────────────

  The report table shows:
    Agent ID     — Unique identifier for each agent run
    Agent Name   — [agent:name] tag, else the agent type
    Model        — Model id, shortened
    Duration     — Wall clock time
    Tokens       — Effective tokens (input + cache_creation + output)
    Cache        — Cache hit rate: cache_read / (cache_read + cache_creation + input)
    Tools        — Number of tool calls made

  Tags go on the first non-blank line of the agent's prompt; anywhere else they are ignored:
    [agent:code-validator] [run:<token>]

  Without an [agent:] tag the name is the agent type Claude Code reports. An agent with
  neither has no name: tables show its project directory in parentheses.


BUFFER & FILTERING
──────────────────────────────────────────────────────────────────────────────

  Buffer stores metrics from all agents with a 30-day TTL (GC'd on append).

  Show buffer status:
    $ agent-metrics status

  List buffered entries:
    $ agent-metrics buffer list
    $ agent-metrics buffer list --format json

  Filter by project (partial match):
    $ agent-metrics buffer list --project ops-uluops-api

  Filter by agent name:
    $ agent-metrics buffer list --agent-name code-validator

  Filter by time window:
    $ agent-metrics buffer list --since 2h
    $ agent-metrics buffer list --end-after 2026-01-14T04:00:00Z

  Get all entries for a session:
    $ agent-metrics buffer session <session-id>
    $ agent-metrics buffer session <session-id> --format tracker


TRACKER INTEGRATION
──────────────────────────────────────────────────────────────────────────────

  Collect one run's agents (the usual route):

  1. Put [run:<token>] on the first line of every agent's prompt. A token is 3-64
     letters, digits or hyphens; use a new one for each run.

  2. Check that none was lost before collecting (exits 1 if so, 2 on a usage error):
     $ agent-metrics reconcile --run <token> --expect 9

  3. Print the rows for save_run's agents[]:
     $ agent-metrics buffer list --run <token> -f tracker

  4. Add each agent's decision (save_run requires it) and leave the other fields as printed.

  By id, for agents launched without a token:
     $ agent-metrics extract <agent-id> <agent-id> -f tracker
     $ agent-metrics extract <agent-id> -f tracker --agent-name code-validator


MAINTENANCE
──────────────────────────────────────────────────────────────────────────────

  Clear expired entries:
    $ agent-metrics buffer clear --expired

  Clear after saving to tracker:
    $ agent-metrics buffer clear --session <session-id>

  View metrics log:
    $ agent-metrics log tail
    $ agent-metrics log tail -n 50

`);
  });

program.parseAsync().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

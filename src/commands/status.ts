/**
 * Status Commands
 *
 * Top-level status and report commands for quick metrics overview.
 */

import { Command, Option } from 'commander';
import { definitionCaptureStats, queryBuffer, readSpill, usageCountingStats } from '../buffer.js';
import { displayBufferStatus, formatReport } from '../display/formatters.js';
import type { BufferEntry } from '../buffer.js';
import type { MetricsProvider } from '../types.js';

/**
 * Register status commands on the program.
 */
export function registerStatusCommands(program: Command): void {
  // Top-level status command: buffer status plus the capture and counting sections
  program
    .command('status')
    .description('Show buffer statistics, definition capture and token counting')
    .action(() => {
      displayBufferStatus('Agent Metrics Buffer');
      // X4-5: definition capture, so a silent failure has a number.
      const live = queryBuffer({ includeExpired: false });
      const s = definitionCaptureStats(live, readSpill().length);
      const causes = Object.entries(s.unresolvedByCause).map(([k, v]) => `${k} ${String(v)}`).join(', ') || 'none';
      console.log('\nDefinition capture (X4)');
      console.log(`  with version:     ${String(s.withVersion)} of ${String(s.entries)} (spawn ${String(s.capturedAtSpawn)}, stop ${String(s.capturedAtStop)})`);
      console.log(`  unresolved:       ${causes}`);
      console.log(`  no agent name:    ${String(s.noAgentName)}`);
      console.log(`  before capture:   ${String(s.preCapture)}`);
      console.log(`  spilled (locked): ${String(s.spilled)}`);
      // 8fe868d4: a regression means Claude Code changed how a response's lines repeat usage.
      const u = usageCountingStats(live);
      console.log('\nToken counting (per response)');
      console.log(`  per-response:     ${String(u.perResponse)} of ${String(u.entries)} (legacy per-line ${String(u.legacy)}, codex ${String(u.codex)})`);
      console.log(`  usage conflicts:  ${String(u.usageConflicts)} (partial-then-full repeats; expected)`);
      console.log(`  regressions:      ${String(u.usageRegressions)} in ${String(u.entriesWithRegressions)} entries${u.usageRegressions > 0 ? ' — REVIEW the last-wins rule' : ''}`);
    });

  // Top-level report command - show recent entries in a nice format
  program
    .command('report')
    .description('Show recent auto-captured metrics')
    .option('-n, --limit <number>', 'Number of entries to show', '20')
    .option('-s, --session <id>', 'Filter by session ID')
    .option('--current', 'Show only this Claude Code session; outside one, the session with the newest capture')
    .addOption(new Option('--provider <provider>', 'Harness whose sessions to read (report supports Claude Code only)').choices(['auto', 'claude', 'codex']).default('auto'))
    .action((options: { limit: string; session?: string; current?: boolean; provider: MetricsProvider }) => {
      if (options.provider === 'codex') {
        console.error('Codex report support is not available because report is fed by the Claude Code SubagentStop hook buffer. Use `agent-metrics list --provider codex` and `agent-metrics extract <id> --provider codex` instead. A future Codex hook spec may lift this restriction.');
        process.exit(1);
      }

      let entries = queryBuffer({ includeExpired: false });

      if (options.current) {
        // Claude Code sets the variable in the shells it starts, so inside a session this is
        // exact. Otherwise guess by newest capture: entries keep first-appearance order, so the
        // last one is not the newest once an agent has stopped twice (run #25). Either way say
        // which session it is: the buffer holds every project's.
        const own = process.env.CLAUDE_CODE_SESSION_ID?.trim();
        const newest = entries.reduce<BufferEntry | undefined>((a, e) => (!a || Date.parse(e.captured_at) >= Date.parse(a.captured_at) ? e : a), undefined);
        const session = own || newest?.session_id;
        if (session) {
          entries = entries.filter(e => e.session_id === session);
          const project = entries.at(-1)?.project_path;
          console.log(`Session: ${session}${project ? ` in ${project}` : ''} (${own ? 'this Claude Code session' : 'newest capture, any project'})\n`);
          if (entries.length === 0) {
            console.log('No agents captured in this session yet. `agent-metrics report` shows every session.');
            return;
          }
        }
      } else if (options.session) {
        entries = entries.filter(e => e.session_id === options.session);
      }

      // Apply limit
      const limit = parseInt(options.limit, 10);
      if (isNaN(limit) || limit <= 0) {
        console.error(`Invalid --limit: '${options.limit}'. Expected a positive integer.`);
        process.exit(1);
      }
      entries = entries.slice(-limit);

      console.log(formatReport(entries));
    });
}

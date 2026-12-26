/**
 * Core Commands
 *
 * Main extraction commands: extract, list, find, compare
 */

import { Command, Option } from 'commander';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  extractAgentMetrics,
  extractMetricsFromFile,
  formatMetricsSummary,
  toTrackerFormat,
} from '../extractor.js';
import {
  findAgentFile,
  findRecentAgentFiles,
  findCodexAgentFile,
  findRecentCodexAgentFiles,
  extractAgentIdFromFilename,
  extractCodexAgentIdFromFilename,
  getProjectName,
} from '../utils.js';
import { extractCodexMetricsFromFile } from '../codex-extractor.js';
import { annotateBufferEntries, queryBuffer, trackerDefinitionVersion, trackerSpliceWarnings } from '../buffer.js';
import { CODEX_UUIDV7_PATTERN, projectMissWarning } from './shared.js';
import {
  formatAgentList,
  formatAgentListError,
  formatAgentCompare,
  type AgentListItem,
  type CompareItem,
} from '../display/formatters.js';
import type { ExtractFormat, MetricsProvider, AgentFileLocation } from '../types.js';

function providerOption(): Option {
  return new Option('--provider <provider>', 'Harness whose sessions to read; auto decides by the id')
    .choices(['auto', 'claude', 'codex'])
    .default('auto');
}

async function withMtime(location: AgentFileLocation): Promise<AgentFileLocation & { mtime: number }> {
  try {
    const stats = await fs.promises.stat(location.filePath);
    return { ...location, mtime: stats.mtimeMs };
  } catch {
    return { ...location, mtime: 0 };
  }
}

function matchesProject(location: AgentFileLocation, project?: string): boolean {
  if (!project) return true;
  const filter = project.toLowerCase();
  return location.projectDir.toLowerCase().includes(filter) || location.filePath.toLowerCase().includes(filter);
}

async function sortFilterLimitFiles(
  files: AgentFileLocation[],
  limit: number,
  project?: string
): Promise<AgentFileLocation[]> {
  const withTimes = await Promise.all(files.filter(file => matchesProject(file, project)).map(withMtime));
  return withTimes
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit)
    .map(({ filePath, projectDir }) => ({ filePath, projectDir }));
}

async function findRecentFiles(provider: MetricsProvider, limit: number, project?: string): Promise<AgentFileLocation[]> {
  // Both scanners already traverse the full tree. Do not discard older
  // candidates before applying the requested project predicate.
  const scanLimit = project ? Number.POSITIVE_INFINITY : limit;
  if (provider === 'claude') return sortFilterLimitFiles(await findRecentAgentFiles(scanLimit), limit, project);
  if (provider === 'codex') return sortFilterLimitFiles(await findRecentCodexAgentFiles(scanLimit), limit, project);

  const [claudeFiles, codexFiles] = await Promise.all([
    findRecentAgentFiles(scanLimit),
    findRecentCodexAgentFiles(scanLimit),
  ]);
  return sortFilterLimitFiles([...claudeFiles, ...codexFiles], limit, project);
}

/**
 * Register core commands on the program.
 *
 * Adds the following commands:
 * - `extract <agent-id>` — Extract metrics for a specific agent (json/summary/tracker output)
 * - `list` — List recent agent runs with duration, tokens, and tool counts
 * - `find <agent-id>` — Locate the JSONL file for an agent
 * - `compare <agent-ids...>` — Side-by-side comparison of multiple agents
 */
export function registerCoreCommands(program: Command): void {
  // Extract command — supports single or multiple agent IDs
  program
    .command('extract <agent-ids...>')
    .description('Extract metrics for one or more agent IDs')
    .option('-p, --project <path>', 'Project path to search first; falls back to every project, with a warning')
    .addOption(new Option('-f, --format <format>', 'Output format').choices(['json', 'summary', 'tracker']).default('json'))
    .option('--json', 'Shorthand for -f json')
    .option('-a, --agent-name <name>', 'Agent name for tracker format (single agent)')
    .option('--agent-names <names>', 'Comma-separated agent names for tracker format (batch)')
    .option('--no-annotate-buffer', 'Skip persisting supplied agent names to the buffer')
    .addOption(providerOption())
    .action(async (agentIds: string[], options: { project?: string; format: ExtractFormat; json?: boolean; agentName?: string; agentNames?: string; annotateBuffer: boolean; provider: MetricsProvider }) => {
      try {
        const format = options.json ? 'json' : options.format;
        const nameList = options.agentNames?.split(',').map(n => n.trim());

        // Batch extract
        const jsonResults: unknown[] = [];
        let missing = false;
        // Caller-supplied names collected for buffer write-back after the loop
        const suppliedNames: Record<string, string> = {};

        for (let i = 0; i < agentIds.length; i++) {
          const agentId = agentIds[i]!;
          const metrics = await extractAgentMetrics(agentId, {
            projectPath: options.project,
            provider: options.provider,
          });

          if (!metrics) {
            console.error(`Agent file not found for ID: ${agentId}`);
            if (agentIds.length === 1) {
              console.error('Run "agent-metrics list" to see available agent IDs.');
              process.exit(1);
            }
            missing = true;
            continue;
          }
          const elsewhere = projectMissWarning(agentId, options.project, options.provider);
          if (elsewhere) console.error(elsewhere);

          // Resolve agent name: --agent-names (batch) > --agent-name (single) > buffer lookup
          let agentName = nameList?.[i] || options.agentName;
          if (agentName) {
            suppliedNames[agentId] = agentName;
          }
          // The buffer supplies the name only when none was given, and the captured
          // definition (X4-2) always. An unreadable buffer must not fail an extract that
          // was given a name (AF-002): the version is then omitted, not guessed.
          let bufferEntry: ReturnType<typeof queryBuffer>[number] | undefined;
          try {
            bufferEntry = queryBuffer({ agentId }).find(e => e.agent_id === agentId);
          } catch (err) {
            if (!agentName) throw err;
          }
          if (!agentName) {
            agentName = bufferEntry?.agent_name || metrics.slug || 'unknown';
          }
          // X4-2: the captured definition's version, only under its own name.
          const definitionVersion = trackerDefinitionVersion(bufferEntry?.definition, agentName);

          switch (format) {
            case 'summary':
              if (agentIds.length > 1) {
                console.log(`\n─── ${agentName} (${agentId}) ───`);
              }
              console.log(formatMetricsSummary(metrics));
              break;
            case 'tracker':
              // The buffer entry holds what the transcript does not: the artifacts, and why one
              // was not captured. Same output and warnings as `buffer list -f tracker`.
              if (bufferEntry) for (const w of trackerSpliceWarnings([{ ...bufferEntry, metrics }])) console.error(w);
              jsonResults.push(toTrackerFormat(metrics, agentName, definitionVersion, bufferEntry?.artifacts));
              break;
            case 'json':
              jsonResults.push(metrics);
              break;
          }
        }

        // Write caller-supplied names back to the buffer so entries captured
        // nameless (no [agent:name] tag) become name-complete for later
        // queries. Best-effort: annotation failure must not fail the extract.
        if (options.annotateBuffer && Object.keys(suppliedNames).length > 0) {
          try {
            annotateBufferEntries(suppliedNames);
          } catch (err) {
            console.error(`Warning: could not persist agent name(s) to the buffer for ${Object.keys(suppliedNames).join(', ')}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }

        // For JSON/tracker formats: a single REQUESTED id emits one object, a
        // batch request emits an array. The shape is a function of how many
        // ids were asked for, never of how many resolved — a two-id request
        // where one id was missing used to collapse to a bare object, which
        // broke any consumer doing JSON.parse(stdout).map(...) only when a
        // lookup happened to fail.
        if (format === 'json' || format === 'tracker') {
          if (jsonResults.length === 0) {
            console.error('No agent metrics were extracted.');
            console.error('Run "agent-metrics list" to see available agent IDs.');
            process.exit(1);
          } else if (agentIds.length === 1) {
            console.log(JSON.stringify(jsonResults[0], null, 2));
          } else {
            console.log(JSON.stringify(jsonResults, null, 2));
          }
        }
        // What was found is printed; the exit code still says the request was not met in full.
        // exitCode, not exit(): stdout may be a pipe that has not drained.
        if (missing) process.exitCode = 1;
      } catch (error) {
        console.error('Error extracting metrics:', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });

  // List command
  program
    .command('list')
    .description('List recent agent runs')
    .option('-n, --limit <number>', 'Number of agents to list', '10')
    .option('-p, --project <path>', 'Filter by project path (partial match)')
    .addOption(providerOption())
    .action(async (options: { limit: string; project?: string; provider: MetricsProvider }) => {
      try {
        const limit = parseInt(options.limit, 10);
        if (isNaN(limit) || limit <= 0) {
          console.error(`Invalid --limit: '${options.limit}'. Expected a positive integer.`);
          process.exit(1);
        }
        const recentFiles = await findRecentFiles(options.provider, limit, options.project);

        const items: AgentListItem[] = [];
        const errors: string[] = [];

        for (const { filePath, projectDir } of recentFiles) {
          const filename = path.basename(filePath);
          const agentId = extractAgentIdFromFilename(filename) ?? extractCodexAgentIdFromFilename(filename);
          const projectName = getProjectName(projectDir);

          if (!agentId) continue;

          try {
            const metrics = filename.startsWith('rollout-')
              ? await extractCodexMetricsFromFile(filePath)
              : await extractMetricsFromFile(filePath);
            items.push({ agentId, metrics, projectName });
          } catch {
            errors.push(formatAgentListError(agentId, projectName));
          }
        }

        // Output formatted list
        console.log(formatAgentList(items));

        // Append any errors
        for (const error of errors) {
          console.log(error);
        }
      } catch (error) {
        console.error('Error listing agents:', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });

  // Find command
  program
    .command('find <agent-id>')
    .description('Find the location of an agent file')
    .option('-p, --project <path>', 'Project path to search first; falls back to every project, with a warning')
    .addOption(providerOption())
    .action(async (agentId: string, options: { project?: string; provider: MetricsProvider }) => {
      try {
        const provider = options.provider === 'auto'
          ? (CODEX_UUIDV7_PATTERN.test(agentId) ? 'codex' : 'claude')
          : options.provider;
        const location = provider === 'codex'
          ? await findCodexAgentFile(agentId)
          : findAgentFile(agentId, options.project);

        if (!location) {
          console.error(`Agent file not found for ID: ${agentId}`);
          console.error('Run "agent-metrics list" to see available agent IDs.');
          process.exit(1);
        }

        const elsewhere = projectMissWarning(agentId, options.project, provider);
        if (elsewhere) console.error(elsewhere);
        console.log(JSON.stringify(location, null, 2));
      } catch (error) {
        console.error('Error finding agent file:', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });

  // Compare command (useful for workflow runs with multiple validators)
  program
    .command('compare <agent-ids...>')
    .description('Compare metrics across multiple agent runs')
    .option('-p, --project <path>', 'Project path to search first; falls back to every project, with a warning')
    .addOption(providerOption())
    .action(async (agentIds: string[], options: { project?: string; provider: MetricsProvider }) => {
      try {
        // 'auto' (default) detects the harness per agent ID, so a mixed
        // Claude+Codex comparison resolves each side correctly. An explicit
        // --provider forces all IDs to one harness (parity with extract/list/find).
        const settled = await Promise.allSettled(
          agentIds.map(async (agentId) => ({
            agentId,
            metrics: await extractAgentMetrics(agentId, { projectPath: options.project, provider: options.provider }),
          }))
        );
        const items: CompareItem[] = settled.map((result, i) => {
          if (result.status === 'fulfilled') {
            const elsewhere = result.value.metrics ? projectMissWarning(result.value.agentId, options.project, options.provider) : null;
            if (elsewhere) console.error(elsewhere);
            return result.value;
          }
          const agentId = agentIds[i]!;
          process.stderr.write(`Error reading agent ${agentId}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}\n`);
          return { agentId, metrics: null };
        });

        console.log(formatAgentCompare(items));
      } catch (error) {
        console.error('Error comparing agents:', error instanceof Error ? error.message : error);
        process.exit(1);
      }
    });
}

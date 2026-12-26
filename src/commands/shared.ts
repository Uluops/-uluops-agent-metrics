/**
 * Shared CLI Command Helpers
 *
 * Filters and utilities used by more than one command module, so behavior
 * cannot drift between commands that expose the same flag.
 *
 * `-p`/`--project` has two meanings. `list`, `buffer list` and `reconcile` FILTER by it.
 * `extract`, `find` and `compare` take an id, which is unique, so they only look there FIRST
 * and warn when the agent was somewhere else ({@link projectMissWarning}).
 */

import * as path from 'node:path';
import { findAgentFile, sanitizePathAsFolderName } from '../utils.js';

/** Codex agent ids are UUIDv7; Claude Code's are plain hex. */
export const CODEX_UUIDV7_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The `[run:]` token grammar (hook.ts `RUN_TAG_PATTERN`), for a token given as an option. */
const RUN_TOKEN_PATTERN = /^[a-z0-9][a-z0-9-]{2,63}$/;

/**
 * Validate and lowercase a `--run` value. A token the hook could never have stored matches
 * nothing, which reads as a run that lost its agents.
 *
 * @returns The lowercased token, or null when it is not a valid token
 */
export function parseRunToken(raw: string): string | null {
  const token = raw.toLowerCase();
  return RUN_TOKEN_PATTERN.test(token) ? token : null;
}

/** The message for a value {@link parseRunToken} refused. */
export function invalidRunToken(raw: string): string {
  return `Invalid --run: '${raw}'. Expected 3-64 letters, digits or hyphens, starting with a letter or digit.`;
}

/**
 * Why `-p` did not decide where an agent was found, or null when it did.
 *
 * @param agentId - An agent that was found
 * @param project - The `-p` value, if any
 * @param provider - The `--provider` value
 */
export function projectMissWarning(agentId: string, project: string | undefined, provider: string): string | null {
  if (!project) return null;
  if (provider === 'codex' || (provider === 'auto' && CODEX_UUIDV7_PATTERN.test(agentId))) {
    return `Warning: --project has no effect on Codex agent ${agentId}: Codex sessions are not stored by project.`;
  }
  const found = findAgentFile(agentId, project);
  if (!found || path.basename(found.projectDir) === sanitizePathAsFolderName(path.resolve(project))) return null;
  return `Warning: agent ${agentId} is not in ${project}; using the one found in ${path.basename(found.projectDir)}.`;
}

/**
 * Filter buffer entries to those whose `project_path` partially matches
 * (case-insensitive substring match). Used by `buffer list -p` and
 * `reconcile -p` — extracted so the two commands share one definition of
 * what `-p` means rather than each hand-copying the filter.
 *
 * @param entries - Buffer entries to filter
 * @param project - Partial project path to match (case-insensitive); no-op if omitted
 * @returns The entries whose `project_path` includes `project` (case-insensitive)
 */
export function filterByProjectPath<T extends { project_path?: string }>(
  entries: T[],
  project?: string
): T[] {
  if (!project) return entries;
  const projectFilter = project.toLowerCase();
  return entries.filter(e => e.project_path?.toLowerCase().includes(projectFilter));
}

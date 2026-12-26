/**
 * Hand-path artifact declarations (effectiveness-analytics spec D40, D67; checklist P4-4).
 *
 * A prompt whose first line carries `[target:<kind>:<path>]` names what the spawned agent reviews.
 * The artifact's hash must be the revision **at spawn** (D15), and the only hook that
 * sees the prompt before the subagent starts is `PreToolUse` on the Agent tool. The
 * 2026-11-27 probe (Claude Code 2.1.316) found that `SubagentStart` carries no
 * `tool_use_id`, and that the subagent's transcript is written only after that hook
 * returns, so neither can read the prompt in time.
 *
 * So:
 * 1. `PreToolUse` (Agent): parse the tags, declare each with sdk-core's `describeArtifact`
 *    (repo, path, spawn hash, convention `revisionOf`), and record them keyed by the
 *    call's `tool_use_id`. Never blocks the call, never prints a decision.
 * 2. `SubagentStop`: read `subagents/agent-<agent_id>.meta.json`, whose `toolUseId` names
 *    the spawning call, and attach that record's artifacts to the buffer row.
 *
 * A tag that did not join (no `meta.json`, no `toolUseId`, no record) is still emitted,
 * with `hash: null` and a `hashError` naming the cause. It is never hashed at Stop:
 * the file may have changed since spawn, and a later hash would look valid.
 *
 * `meta.json` is undocumented Claude Code state. If a later version drops it, every
 * hand-path artifact carries the `hashError` above, which is visible in the tracker
 * rather than silent. Re-run the probe after a Claude Code upgrade
 * (`effectiveness-analytics-evidence/2026-11-27-p4-4-hook-probe/` in the specs repo).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { acquireLock, releaseLock } from './lock.js';
import { debug } from './logger.js';
import { tagLine } from './prompt-tags.js';
import { pruneJsonl } from './spawns.js';
import type { TargetArtifact } from './buffer.js';

/** `[target:<kind>:<path>]`. The path runs to the first `]` or line break. */
export const TARGET_TAG_PATTERN = /\[target:([a-z]+):([^\]\r\n]+)\]/gi;

/** save_run's per-instance artifact list limit (ops-mcp `ArtifactListSchema`). */
export const MAX_TARGETS = 50;

export const TARGET_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const TARGET_PRUNE_BYTES = 1024 * 1024;

/** Tool names that spawn a subagent. `Task` is the pre-2.1 name. */
export const AGENT_TOOL_NAMES = new Set(['Agent', 'Task']);

/** Claude Code tool-use ids are `toolu_` plus base62; accept that family only. */
const TOOL_USE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export interface TargetTag {
  kind: string;
  path: string;
}

export interface TargetRecord {
  tool_use_id: string;
  recorded_at_ms: number;
  artifacts: TargetArtifact[];
  /** Tags that produced no artifact at all (unknown kind, a path outside any repo). */
  rejected: string[];
}

export function defaultTargetPath(): string {
  return path.join(os.homedir(), '.claude', 'agent-metrics-targets.jsonl');
}

/** Every distinct `[target:]` tag on the prompt's {@link tagLine}, in order, capped at {@link MAX_TARGETS}. */
export function extractTargetTags(content: string): TargetTag[] {
  const out: TargetTag[] = [];
  const seen = new Set<string>();
  for (const m of tagLine(content).matchAll(TARGET_TAG_PATTERN)) {
    const kind = (m[1] ?? '').toLowerCase();
    const p = (m[2] ?? '').trim();
    if (!p) continue;
    const key = `${kind}\u0000${p}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind, path: p });
    if (out.length >= MAX_TARGETS) break;
  }
  return out;
}

type SdkCoreArtifacts = typeof import('./sdk-core-artifacts.js');
let sdkCore: Promise<SdkCoreArtifacts> | undefined;

/**
 * sdk-core's artifact functions, loaded on first use. Lazy so that a broken install
 * (the bundle missing, see sdk-core-artifacts.ts) costs only target capture, which then
 * reports why, and never the metrics capture that shares this process.
 */
function loadSdkCore(): Promise<SdkCoreArtifacts> {
  sdkCore ??= import('./sdk-core-artifacts.js');
  return sdkCore;
}

function message(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 300);
}

/**
 * Declare each tag through sdk-core, paths resolved against `cwd`. A missing or
 * unreadable target is still an artifact (`hash: null` + `hashError`, from sdk-core);
 * a tag sdk-core cannot represent at all is returned in `rejected` with its cause.
 */
export async function declareTargets(
  tags: readonly TargetTag[],
  cwd: string,
  opts: { atSpawn: boolean; notAtSpawnCause?: string } = { atSpawn: true },
): Promise<{ artifacts: TargetArtifact[]; rejected: string[] }> {
  const artifacts: TargetArtifact[] = [];
  const rejected: string[] = [];
  let lib: SdkCoreArtifacts;
  try {
    lib = await loadSdkCore();
  } catch (err) {
    return { artifacts, rejected: tags.map(t => `[target:${t.kind}:${t.path}]: sdk-core artifact functions unavailable (${message(err)})`) };
  }
  const { describeArtifact, ARTIFACT_KINDS } = lib;
  for (const tag of tags) {
    const label = `[target:${tag.kind}:${tag.path}]`;
    if (!(ARTIFACT_KINDS as readonly string[]).includes(tag.kind)) {
      rejected.push(`${label}: kind must be one of ${ARTIFACT_KINDS.join(', ')}`);
      continue;
    }
    const target = path.isAbsolute(tag.path) ? tag.path : path.resolve(cwd, tag.path);
    try {
      const declared = await describeArtifact({ target, kind: tag.kind as (typeof ARTIFACT_KINDS)[number], kindSource: 'caller' });
      const artifact: TargetArtifact = { ...declared };
      if (!opts.atSpawn) {
        // D15: a hash taken now is not the spawn revision. Say why there is none.
        artifact.hash = null;
        artifact.hashError = `not hashed at spawn: ${opts.notAtSpawnCause ?? 'no pre-spawn record'}`;
      }
      artifacts.push(artifact);
    } catch (err) {
      rejected.push(`${label}: ${message(err)}`);
    }
  }
  return { artifacts, rejected };
}

/** Append a record. Returns false when the lock could not be taken. */
export function recordTargets(record: TargetRecord, file: string = defaultTargetPath(), lockTimeoutMs = 5000): boolean {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const lockPath = file + '.lock';
  if (!acquireLock(lockPath, lockTimeoutMs)) return false;
  try {
    pruneJsonl(file, record.recorded_at_ms, TARGET_TTL_MS, TARGET_PRUNE_BYTES, 'recorded_at_ms');
    fs.appendFileSync(file, JSON.stringify(record) + '\n', { mode: 0o600 });
    return true;
  } finally {
    releaseLock(lockPath);
  }
}

/** The latest record for `toolUseId`, or null. Read-only; malformed lines are skipped. */
export function findTargets(toolUseId: string, file: string = defaultTargetPath()): TargetRecord | null {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line) continue;
    try {
      const r = JSON.parse(line) as Partial<TargetRecord>;
      if (r && r.tool_use_id === toolUseId && Array.isArray(r.artifacts) && typeof r.recorded_at_ms === 'number') {
        return { tool_use_id: r.tool_use_id, recorded_at_ms: r.recorded_at_ms, artifacts: r.artifacts, rejected: Array.isArray(r.rejected) ? r.rejected : [] };
      }
    } catch { /* skip malformed */ }
  }
  return null;
}

export interface PreToolUseInput {
  tool_name?: string;
  tool_use_id?: string;
  cwd?: string;
  prompt?: string;
}

/**
 * PreToolUse on the Agent tool (D67). Records the spawn-time declarations for every
 * `[target:]` tag on the prompt's first line. Returns what it recorded, for tests; the hook prints
 * nothing, because any PreToolUse output with a decision would change whether the
 * call is permitted.
 */
export async function handlePreToolUse(
  input: PreToolUseInput,
  deps: { targetFile?: string; nowMs?: number } = {},
): Promise<TargetRecord | null> {
  try {
    if (!input.tool_name || !AGENT_TOOL_NAMES.has(input.tool_name)) return null;
    if (typeof input.prompt !== 'string' || !input.prompt.includes('[target:')) return null;
    if (!input.tool_use_id || !TOOL_USE_ID_PATTERN.test(input.tool_use_id)) return null;
    const tags = extractTargetTags(input.prompt);
    if (tags.length === 0) return null;
    const { artifacts, rejected } = await declareTargets(tags, input.cwd ?? process.cwd());
    const record: TargetRecord = { tool_use_id: input.tool_use_id, recorded_at_ms: deps.nowMs ?? Date.now(), artifacts, rejected };
    for (const r of rejected) console.error(`[agent-metrics] target not declared: ${r}`);
    if (!recordTargets(record, deps.targetFile ?? defaultTargetPath())) {
      console.error('[agent-metrics] Could not record target hashes (lock contention); the save will carry hashError');
      return null;
    }
    return record;
  } catch (err) {
    console.error(`[agent-metrics] PreToolUse error: ${message(err)}`);
    return null;
  }
}

/**
 * The folder holding the subagent's `meta.json`. Under Remote Control the hook can be given
 * the mirror `<session>/remote-control/<session>/subagents/`, which has a copy of the
 * transcript and no `meta.json` (Claude Code 2.1.354, e4ec322c); the file is in the
 * session's own `subagents/`. Waiting would not help: it is written before the transcript.
 */
function metaDir(agentTranscriptPath: string): string {
  const dir = path.dirname(agentTranscriptPath);
  const parts = dir.split(path.sep);
  const i = parts.lastIndexOf('remote-control');
  if (i < 1 || parts[i + 1] !== parts[i - 1]) return dir;
  return [...parts.slice(0, i), ...parts.slice(i + 2)].join(path.sep);
}

/** `toolUseId` from the subagent's `meta.json`; or why there is none. */
export function readMetaToolUseId(agentTranscriptPath: string, agentId: string): { toolUseId?: string; cause?: string } {
  const meta = path.join(metaDir(agentTranscriptPath), `agent-${agentId}.meta.json`);
  let raw: string;
  try { raw = fs.readFileSync(meta, 'utf8'); } catch {
    debug('no meta.json for this agent', { meta, agentTranscriptPath });
    return { cause: 'no meta.json for this agent' };
  }
  try {
    const id = (JSON.parse(raw) as { toolUseId?: unknown }).toolUseId;
    if (typeof id === 'string' && TOOL_USE_ID_PATTERN.test(id)) return { toolUseId: id };
    return { cause: 'meta.json has no toolUseId' };
  } catch {
    return { cause: 'meta.json is not JSON' };
  }
}

/**
 * The artifacts to attach at SubagentStop: the PreToolUse record joined through
 * `meta.json`, or, when the prompt carried tags that did not join, those tags
 * declared without a hash. Never throws.
 */
export async function artifactsAtStop(
  args: { firstMessage: string | null; agentTranscriptPath: string; agentId: string; cwd?: string },
  deps: { targetFile?: string } = {},
): Promise<{ artifacts?: TargetArtifact[]; targetErrors?: string[] }> {
  try {
    const tags = args.firstMessage ? extractTargetTags(args.firstMessage) : [];
    const meta = readMetaToolUseId(args.agentTranscriptPath, args.agentId);
    const record = meta.toolUseId ? findTargets(meta.toolUseId, deps.targetFile ?? defaultTargetPath()) : null;
    if (record) {
      return {
        ...(record.artifacts.length > 0 ? { artifacts: record.artifacts } : {}),
        ...(record.rejected.length > 0 ? { targetErrors: record.rejected } : {}),
      };
    }
    if (tags.length === 0) return {};
    const cause = meta.cause ?? 'no PreToolUse record for this agent (is the PreToolUse hook installed?)';
    const { artifacts, rejected } = await declareTargets(tags, args.cwd ?? process.cwd(), { atSpawn: false, notAtSpawnCause: cause });
    return {
      ...(artifacts.length > 0 ? { artifacts } : {}),
      targetErrors: [`not hashed at spawn: ${cause}`, ...rejected],
    };
  } catch (err) {
    return { targetErrors: [`target capture failed: ${message(err)}`] };
  }
}

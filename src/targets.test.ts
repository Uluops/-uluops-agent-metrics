/**
 * Hand-path artifacts (effectiveness-analytics D40, D67; checklist P4-4): `[target:]` tags
 * hashed at PreToolUse, joined at SubagentStop through the subagent's meta.json. Targets
 * live in a temp dir (no git, so repo is `local:`); transcripts and meta.json live under
 * ~/.claude to pass handleHook's path guard.
 */
import { describe, it, before, after, afterEach } from 'node:test';
import assert from 'node:assert';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { handleHook } from './hook.js';
import {
  artifactsAtStop, extractTargetTags, findTargets, handlePreToolUse, MAX_TARGETS, readMetaToolUseId,
} from './targets.js';
import { clearAgents, entriesToTrackerFormat, readBuffer, trackerSpliceWarnings } from './buffer.js';

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const TRANSCRIPTS = path.join(CLAUDE_DIR, `agent-metrics-targettest-${Date.now()}`, 'subagents');
const A1 = 'feedface0000111122223333aaaa0001';
const A2 = 'feedface0000111122223333aaaa0002';
const sha = (s: string): string => 'sha256:' + crypto.createHash('sha256').update(s).digest('hex');

describe('[target:] tags (D67)', () => {
  let work: string;
  let targetFile: string;

  const transcript = (agentId: string, prompt: string, toolUseId: string | null): string => {
    const p = path.join(TRANSCRIPTS, `agent-${agentId}.jsonl`);
    const base = Date.now();
    const common = { cwd: work, sessionId: 's', version: '2.1.316', gitBranch: 'main', agentId };
    fs.writeFileSync(p, [
      JSON.stringify({ ...common, type: 'user', message: { role: 'user', content: prompt }, uuid: 'u1', timestamp: new Date(base).toISOString() }),
      JSON.stringify({ ...common, type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }], model: 'claude-sonnet-5-5', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } }, uuid: 'u2', timestamp: new Date(base + 1000).toISOString() }),
    ].join('\n') + '\n');
    const meta = path.join(TRANSCRIPTS, `agent-${agentId}.meta.json`);
    if (toolUseId === null) fs.rmSync(meta, { force: true });
    else fs.writeFileSync(meta, JSON.stringify({ agentType: 'general-purpose', toolUseId, spawnDepth: 1 }));
    return p;
  };
  const stop = async (agentId: string, prompt: string, toolUseId: string | null) => {
    await handleHook(
      { agent_transcript_path: transcript(agentId, prompt, toolUseId), agent_id: agentId, agent_type: 'general-purpose', cwd: work },
      { targetFile, waitForStable: async () => ({ stable: true, waitedMs: 0 }) },
    );
    return readBuffer().find(e => e.agent_id === agentId);
  };

  before(() => {
    fs.mkdirSync(TRANSCRIPTS, { recursive: true });
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'am-targets-'));
    targetFile = path.join(work, 'targets.jsonl');
  });
  after(() => {
    fs.rmSync(path.dirname(TRANSCRIPTS), { recursive: true, force: true });
    fs.rmSync(work, { recursive: true, force: true });
  });
  afterEach(() => clearAgents([A1, A2]));

  it('extracts distinct tags in order, to the first ] or line break, capped', () => {
    assert.deepStrictEqual(
      extractTargetTags('review [target:spec:a/x-v0_2_0.md] and [target:code:src] again [target:spec:a/x-v0_2_0.md] [target:docs:bad\nline]'),
      [{ kind: 'spec', path: 'a/x-v0_2_0.md' }, { kind: 'code', path: 'src' }],
    );
    const many = Array.from({ length: MAX_TARGETS + 5 }, (_, i) => `[target:code:f${i}]`).join(' ');
    assert.strictEqual(extractTargetTags(many).length, MAX_TARGETS);
    assert.deepStrictEqual(extractTargetTags('no tag here'), []);
  });

  it('ignores tools other than Agent and calls without a tag', async () => {
    assert.strictEqual(await handlePreToolUse({ tool_name: 'Bash', tool_use_id: 'toolu_x', prompt: '[target:code:.]', cwd: work }, { targetFile }), null);
    assert.strictEqual(await handlePreToolUse({ tool_name: 'Agent', tool_use_id: 'toolu_x', prompt: 'nothing', cwd: work }, { targetFile }), null);
    assert.strictEqual(fs.existsSync(targetFile), false);
  });

  it('control: a target edited after spawn stores the pre-spawn hash', async () => {
    const spec = path.join(work, 'foo-spec-v0_2_0.md');
    fs.writeFileSync(path.join(work, 'foo-spec-v0_1_0.md'), 'v1');
    fs.writeFileSync(spec, 'at spawn');
    const prompt = `Review it. [target:spec:${spec}] [run:t-d67]`;
    const rec = await handlePreToolUse({ tool_name: 'Agent', tool_use_id: 'toolu_d67a', prompt, cwd: work }, { targetFile });
    assert.ok(rec);
    fs.writeFileSync(spec, 'edited after spawn');

    const entry = await stop(A1, prompt, 'toolu_d67a');
    assert.ok(entry?.artifacts, 'the buffer row carries the artifacts');
    assert.strictEqual(entry.artifacts.length, 1);
    const a = entry.artifacts[0]!;
    assert.strictEqual(a.hash, sha('at spawn'));
    assert.notStrictEqual(a.hash, sha('edited after spawn'));
    assert.strictEqual(a.kind, 'spec');
    assert.strictEqual(a.kindSource, 'caller');
    assert.strictEqual(a.path, 'foo-spec-v0_2_0.md');
    assert.strictEqual(a.revisionOf, 'foo-spec-v0_1_0.md');
    assert.match(a.repo, /^local:[0-9a-f]{64}$/);

    const [tracker] = entriesToTrackerFormat([entry]);
    assert.deepStrictEqual(tracker?.artifacts, entry.artifacts, '-f tracker emits them on the agent entry');
  });

  it('control: a join that fails carries a visible hashError, never a stop-time hash', async () => {
    const f = path.join(work, 'plan.md');
    fs.writeFileSync(f, 'plan');
    const prompt = `[target:plan:${f}]`;
    await handlePreToolUse({ tool_name: 'Agent', tool_use_id: 'toolu_d67b', prompt, cwd: work }, { targetFile });

    const noMeta = await stop(A1, prompt, null);
    assert.strictEqual(noMeta?.artifacts?.length, 1);
    assert.strictEqual(noMeta.artifacts[0]!.hash, null);
    assert.match(String(noMeta.artifacts[0]!.hashError), /not hashed at spawn: no meta\.json/);
    assert.ok(trackerSpliceWarnings([noMeta]).some(w => w.includes('not hashed at spawn')), 'the splice path warns');
    clearAgents([A1]);

    const noRecord = await stop(A1, prompt, 'toolu_never_recorded');
    assert.strictEqual(noRecord?.artifacts?.[0]?.hash, null);
    assert.match(String(noRecord.artifacts[0]!.hashError), /no PreToolUse record/);
  });

  it('control: a missing target is an artifact with hashError; an unknown kind is reported, not sent', async () => {
    const rec = await handlePreToolUse(
      { tool_name: 'Agent', tool_use_id: 'toolu_d67c', prompt: `[target:spec:${path.join(work, 'gone.md')}] [target:novel:${work}]`, cwd: work },
      { targetFile },
    );
    assert.strictEqual(rec?.artifacts.length, 1);
    assert.strictEqual(rec.artifacts[0]!.hash, null);
    assert.match(String(rec.artifacts[0]!.hashError), /does not exist at spawn/);
    assert.strictEqual(rec.rejected.length, 1);
    assert.match(rec.rejected[0]!, /\[target:novel:.*kind must be one of/);
  });

  it('control: parallel spawns keep their own artifacts', async () => {
    const f1 = path.join(work, 'one.ts');
    const f2 = path.join(work, 'two.ts');
    fs.writeFileSync(f1, 'one');
    fs.writeFileSync(f2, 'two');
    await Promise.all([
      handlePreToolUse({ tool_name: 'Agent', tool_use_id: 'toolu_p1', prompt: `[target:code:${f1}]`, cwd: work }, { targetFile }),
      handlePreToolUse({ tool_name: 'Agent', tool_use_id: 'toolu_p2', prompt: `[target:code:${f2}]`, cwd: work }, { targetFile }),
    ]);
    // Stops arrive in the other order.
    const e2 = await stop(A2, `[target:code:${f2}]`, 'toolu_p2');
    const e1 = await stop(A1, `[target:code:${f1}]`, 'toolu_p1');
    assert.strictEqual(e1?.artifacts?.[0]?.hash, sha('one'));
    assert.strictEqual(e2?.artifacts?.[0]?.hash, sha('two'));
  });

  it('reads toolUseId from meta.json and refuses malformed ids', () => {
    const t = transcript(A1, 'x', 'toolu_ok');
    assert.deepStrictEqual(readMetaToolUseId(t, A1), { toolUseId: 'toolu_ok' });
    fs.writeFileSync(path.join(TRANSCRIPTS, `agent-${A1}.meta.json`), JSON.stringify({ toolUseId: '../../etc' }));
    assert.deepStrictEqual(readMetaToolUseId(t, A1), { cause: 'meta.json has no toolUseId' });
    assert.strictEqual(findTargets('toolu_absent', targetFile), null);
  });

  it('control: a Remote Control transcript joins through the session folder it mirrors (e4ec322c)', async () => {
    const f = path.join(work, 'rc.md');
    fs.writeFileSync(f, 'rc');
    const prompt = `[target:docs:${f}]`;
    await handlePreToolUse({ tool_name: 'Agent', tool_use_id: 'toolu_rc', prompt, cwd: work }, { targetFile });
    // Claude Code 2.1.354: <session>/subagents holds the transcript and meta.json;
    // <session>/remote-control/<session>/subagents holds a copy of the transcript only.
    const session = path.dirname(TRANSCRIPTS);
    const id = path.basename(session);
    for (const nested of ['', path.join('workflows', 'wf_1')]) {
      const real = path.join(TRANSCRIPTS, nested);
      const mirror = path.join(session, 'remote-control', id, 'subagents', nested);
      fs.mkdirSync(real, { recursive: true });
      fs.mkdirSync(mirror, { recursive: true });
      const source = transcript(A1, prompt, null);
      fs.writeFileSync(path.join(real, `agent-${A1}.meta.json`), JSON.stringify({ toolUseId: 'toolu_rc' }));
      const mirrored = path.join(mirror, `agent-${A1}.jsonl`);
      fs.copyFileSync(source, mirrored);
      await handleHook(
        { agent_transcript_path: mirrored, agent_id: A1, agent_type: 'general-purpose', cwd: work },
        { targetFile, waitForStable: async () => ({ stable: true, waitedMs: 0 }) },
      );
      assert.strictEqual(readBuffer().find(e => e.agent_id === A1)?.artifacts?.[0]?.hash, sha('rc'), `nested: "${nested}"`);
      clearAgents([A1]);
      fs.rmSync(path.join(real, `agent-${A1}.meta.json`));
    }
    // Another session's id under remote-control is not this session's mirror.
    fs.writeFileSync(path.join(TRANSCRIPTS, `agent-${A1}.meta.json`), JSON.stringify({ toolUseId: 'toolu_rc' }));
    const foreign = path.join(session, 'remote-control', 'other', 'subagents', `agent-${A1}.jsonl`);
    assert.deepStrictEqual(readMetaToolUseId(foreign, A1), { cause: 'no meta.json for this agent' });
  });

  it('a stop with no tag and no record adds nothing', async () => {
    const out = await artifactsAtStop({ firstMessage: 'plain prompt', agentTranscriptPath: transcript(A1, 'plain', null), agentId: A1, cwd: work }, { targetFile });
    assert.deepStrictEqual(out, {});
  });
});

describe('hook binary on PreToolUse (spawned dist/hook.js)', () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const HOOK_PATH = path.join(__dirname, 'hook.js');
  const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'am-pretool-e2e-'));
  const run = (raw: string) =>
    spawnSync(process.execPath, [HOOK_PATH], { input: raw, env: { ...process.env, HOME }, encoding: 'utf8', timeout: 15_000 });
  after(() => fs.rmSync(HOME, { recursive: true, force: true }));

  it('records the tag and prints nothing (control: a stop payload prints a decision)', () => {
    const f = path.join(HOME, 'spec.md');
    fs.writeFileSync(f, 'body');
    const r = run(JSON.stringify({
      hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_e2e', cwd: HOME,
      tool_input: { description: 'd', prompt: `[target:spec:${f}]`, subagent_type: 'general-purpose' },
    }));
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '', 'PreToolUse must not emit a decision: approve would bypass the permission prompt');
    const rec = findTargets('toolu_e2e', path.join(HOME, '.claude', 'agent-metrics-targets.jsonl'));
    assert.strictEqual(rec?.artifacts[0]?.hash, sha('body'));

    const stop = run(JSON.stringify({ hook_event_name: 'SubagentStop', cwd: HOME }));
    assert.deepStrictEqual(JSON.parse(String(stop.stdout).trim()), { decision: 'approve' });
  });

  it('prints nothing on a malformed PreToolUse payload either', () => {
    const r = run('{"hook_event_name":"PreToolUse","tool_name":"Agent", broken');
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '');
  });
});

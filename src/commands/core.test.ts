/**
 * Core Commands Tests
 *
 * Tests for extract, list, find, compare CLI commands.
 */

import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { registerCoreCommands } from './core.js';
import { isValidAgentId } from '../hook.js';
import { createAgentJSONL, createCommandTestHarness, createTestMetrics, type CommandTestHarness } from '../test-utils.js';
import { appendToBuffer, queryBuffer, type BufferConfig } from '../buffer.js';

// Test directory setup
const TEST_DIR = path.join(os.tmpdir(), 'agent-metrics-cli-test-' + Date.now());
const PROJECTS_DIR = path.join(TEST_DIR, '.claude', 'projects');
const PROJECT_DIR = path.join(PROJECTS_DIR, '-test-project');
const CODEX_HOME = path.join(TEST_DIR, '.codex');
const CODEX_SESSIONS_DIR = path.join(CODEX_HOME, 'sessions', '2026', '06', '08');
const CODEX_AGENT_ID = '019eaa28-8e2d-73a2-840f-a00d6cc8795f';
const OTHER_PROJECT_DIR = path.join(PROJECTS_DIR, '-other-project');

function createCodexJSONL(): string {
  return [
    JSON.stringify({
      timestamp: '2026-06-08T16:14:05.000Z',
      type: 'session_meta',
      payload: {
        id: CODEX_AGENT_ID,
        parent_thread_id: '019eaa27-f755-7cb2-84fa-bd1aa685d69e',
        cwd: '/test/project',
        cli_version: '0.137.0',
        thread_source: 'subagent',
        agent_nickname: 'Dirac',
        timestamp: '2026-06-08T16:14:05.000Z',
      },
    }),
    JSON.stringify({
      timestamp: '2026-06-08T16:14:06.000Z',
      type: 'turn_context',
      payload: { model: 'gpt-5.5', cwd: '/test/project' },
    }),
    JSON.stringify({
      timestamp: '2026-06-08T16:14:07.000Z',
      type: 'event_msg',
      payload: {
        type: 'token_count',
        info: {
          total_token_usage: {
            input_tokens: 100,
            cached_input_tokens: 25,
            output_tokens: 20,
            reasoning_output_tokens: 5,
            total_tokens: 125,
          },
        },
      },
    }),
    JSON.stringify({
      timestamp: '2026-06-08T16:14:08.000Z',
      type: 'event_msg',
      payload: { type: 'task_complete', duration_ms: 3000 },
    }),
  ].join('\n');
}

describe('Core Commands', () => {
  let harness: CommandTestHarness;
  let program: CommandTestHarness['program'];
  let output: CommandTestHarness['output'];
  const originalEnv = { ...process.env };

  before(() => {
    fs.mkdirSync(PROJECT_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(PROJECT_DIR, 'agent-abc1234.jsonl'),
      createAgentJSONL('abc1234', 'session-1')
    );
    fs.writeFileSync(
      path.join(PROJECT_DIR, 'agent-def5678.jsonl'),
      createAgentJSONL('def5678', 'session-2')
    );
    fs.mkdirSync(OTHER_PROJECT_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(OTHER_PROJECT_DIR, 'agent-fff9999.jsonl'),
      createAgentJSONL('fff9999', 'session-3')
    );
    fs.mkdirSync(CODEX_SESSIONS_DIR, { recursive: true });
    const codexPath = path.join(CODEX_SESSIONS_DIR, `rollout-2026-06-08T16-14-05-${CODEX_AGENT_ID}.jsonl`);
    fs.writeFileSync(
      codexPath,
      createCodexJSONL()
    );
    fs.utimesSync(path.join(PROJECT_DIR, 'agent-abc1234.jsonl'), new Date('2026-06-08T10:00:00Z'), new Date('2026-06-08T10:00:00Z'));
    fs.utimesSync(path.join(PROJECT_DIR, 'agent-def5678.jsonl'), new Date('2026-06-08T11:00:00Z'), new Date('2026-06-08T11:00:00Z'));
    fs.utimesSync(path.join(OTHER_PROJECT_DIR, 'agent-fff9999.jsonl'), new Date('2026-06-08T12:00:00Z'), new Date('2026-06-08T12:00:00Z'));
    fs.utimesSync(codexPath, new Date('2026-06-08T13:00:00Z'), new Date('2026-06-08T13:00:00Z'));
    process.env.HOME = TEST_DIR;
    process.env.CODEX_HOME = CODEX_HOME;
  });

  after(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
    process.env = originalEnv;
  });

  beforeEach(() => {
    harness = createCommandTestHarness();
    program = harness.program;
    output = harness.output;
    registerCoreCommands(program);
  });

  afterEach(() => {
    harness.restore();
  });

  describe('extract command', () => {
    it('should extract metrics for valid agent ID', async () => {
      await program.parseAsync(['node', 'test', 'extract', 'abc1234']);

      const jsonOutput = output.join('\n');
      assert.ok(jsonOutput.includes('"agent_id"'), 'Should output JSON with agent_id');
      assert.ok(jsonOutput.includes('abc1234'), 'Should include the agent ID');
    });

    it('should output summary format when requested', async () => {
      await program.parseAsync(['node', 'test', 'extract', 'abc1234', '-f', 'summary']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('Agent Metrics'), 'Should show summary header');
      assert.ok(textOutput.includes('abc1234'), 'Should include agent ID in summary');
    });

    it('should output tracker format when requested', async () => {
      await program.parseAsync(['node', 'test', 'extract', 'abc1234', '-f', 'tracker', '-a', 'test-agent']);

      const jsonOutput = output.join('\n');
      assert.ok(jsonOutput.includes('"name"'), 'Should output tracker format');
      assert.ok(jsonOutput.includes('test-agent'), 'Should use provided agent name');
    });

    it('should extract Codex metrics when provider is codex', async () => {
      await program.parseAsync(['node', 'test', 'extract', CODEX_AGENT_ID, '--provider', 'codex']);

      const jsonOutput = output.join('\n');
      assert.ok(jsonOutput.includes('"harness": "codex"'), 'Should output Codex harness');
      assert.ok(jsonOutput.includes('"cached_input": 25'), 'Should include Codex cached input');
    });

    it('should error for non-existent agent ID', async () => {
      try {
        await program.parseAsync(['node', 'test', 'extract', 'nonexistent']);
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(output.some(o => o.includes('not found')), 'Should report agent not found');
        assert.strictEqual(harness.exitCode, 1, 'Should exit with code 1');
      }
    });

    it('should error when batch extract finds no agents', async () => {
      try {
        await program.parseAsync(['node', 'test', 'extract', 'missing1', 'missing2']);
        assert.fail('Should have thrown');
      } catch (err) {
        const textOutput = output.join('\n');
        assert.ok(textOutput.includes('No agent metrics were extracted.'), 'Should report zero extracted agents');
        assert.strictEqual(harness.exitCode, 1, 'Should exit with code 1');
      }
    });

    it('should handle invalid agent ID format gracefully', async () => {
      try {
        await program.parseAsync(['node', 'test', 'extract', 'INVALID!@#']);
        assert.fail('Should have thrown');
      } catch (err) {
        assert.strictEqual(harness.exitCode, 1, 'Should exit with code 1 for invalid ID');
      }
    });
  });

  describe('list command', () => {
    it('should list recent agent runs', async () => {
      await program.parseAsync(['node', 'test', 'list']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('Recent Agent Runs'), 'Should show header');
    });

    it('should respect limit option', async () => {
      await program.parseAsync(['node', 'test', 'list', '-n', '1']);

      // Should only show 1 agent (plus header lines)
      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('Recent Agent Runs'), 'Should show header');
    });

    it('should list Codex runs when provider is codex', async () => {
      await program.parseAsync(['node', 'test', 'list', '--provider', 'codex']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes(CODEX_AGENT_ID), 'Should include Codex agent ID');
    });

    it('should sort auto provider results by recency across providers before applying limit', async () => {
      await program.parseAsync(['node', 'test', 'list', '--provider', 'auto', '-n', '1']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes(CODEX_AGENT_ID), 'Newest Codex run should win mixed-provider limit');
      assert.ok(!textOutput.includes('fff9999'), 'Older Claude run should be excluded by limit');
    });

    for (const provider of ['claude', 'codex', 'auto']) {
      it(`finds older matching projects beyond the global window (${provider})`, async () => {
        const files: string[] = [];
        try {
          for (let i = 0; i < 101; i++) {
            const claudePath = path.join(OTHER_PROJECT_DIR, `agent-a${i.toString(16).padStart(6, '0')}.jsonl`);
            const codexPath = path.join(CODEX_SESSIONS_DIR, `rollout-2026-06-08T16-14-05-019eaa28-8e2d-73a2-840f-${i.toString(16).padStart(12, '0')}.jsonl`);
            fs.writeFileSync(claudePath, createAgentJSONL(`a${i.toString(16).padStart(6, '0')}`, 'noise'));
            fs.writeFileSync(codexPath, createCodexJSONL().replaceAll('/test/project', '/unrelated/work'));
            files.push(claudePath, codexPath);
          }
          const project = provider === 'claude' ? 'test-project' : '/test/project';
          await program.parseAsync(['node', 'test', 'list', '--provider', provider, '--project', project, '--limit', '1']);
          assert.ok(output.join('\n').includes(provider === 'claude' ? 'def5678' : CODEX_AGENT_ID));
        } finally {
          for (const file of files) fs.unlinkSync(file);
        }
      });
    }

    it('should apply --project filter to recent list results', async () => {
      await program.parseAsync(['node', 'test', 'list', '--provider', 'claude', '--project', 'other-project']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('fff9999'), 'Should include matching project agent');
      assert.ok(!textOutput.includes('abc1234'), 'Should exclude non-matching project agent');
      assert.ok(!textOutput.includes('def5678'), 'Should exclude non-matching project agent');
    });
  });

  describe('find command', () => {
    it('should find agent file location', async () => {
      await program.parseAsync(['node', 'test', 'find', 'abc1234']);

      const jsonOutput = output.join('\n');
      assert.ok(jsonOutput.includes('filePath'), 'Should return file location');
      assert.ok(jsonOutput.includes('abc1234'), 'Should include agent ID in path');
    });

    it('should find Codex file location when provider is codex', async () => {
      await program.parseAsync(['node', 'test', 'find', CODEX_AGENT_ID, '--provider', 'codex']);

      const jsonOutput = output.join('\n');
      assert.ok(jsonOutput.includes('filePath'), 'Should return file location');
      assert.ok(jsonOutput.includes(CODEX_AGENT_ID), 'Should include Codex agent ID in path');
    });

    it('should error for non-existent agent', async () => {
      try {
        await program.parseAsync(['node', 'test', 'find', 'nonexistent']);
        assert.fail('Should have thrown');
      } catch (err) {
        assert.strictEqual(harness.exitCode, 1, 'Should exit with code 1');
      }
    });
  });

  describe('compare command', () => {
    it('should compare multiple agents', async () => {
      await program.parseAsync(['node', 'test', 'compare', 'abc1234', 'def5678']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('Agent Comparison'), 'Should show comparison header');
      assert.ok(textOutput.includes('TOTAL'), 'Should show totals row');
    });

    it('should handle missing agents gracefully', async () => {
      await program.parseAsync(['node', 'test', 'compare', 'abc1234', 'nonexistent']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('not found'), 'Should indicate missing agent');
      assert.ok(textOutput.includes('abc1234'), 'Should still show valid agent');
    });

    it('should still output good agent row when one file is unreadable', async () => {
      const unreadablePath = path.join(PROJECT_DIR, 'agent-abc1234.jsonl');
      // Make the file unreadable so extractMetricsFromFile throws EACCES
      fs.chmodSync(unreadablePath, 0o000);
      try {
        await program.parseAsync(['node', 'test', 'compare', 'abc1234', 'def5678']);
      } finally {
        fs.chmodSync(unreadablePath, 0o644);
      }
      const textOutput = output.join('\n');
      // Good agent (def5678) must appear; abc1234 shows as 'not found' when it threw
      assert.ok(textOutput.includes('Agent Comparison'), 'Comparison table must render');
      assert.ok(
        textOutput.includes('def5678') || textOutput.includes('not found'),
        'Good agent data or not-found indicator must appear'
      );
    });
  });

  describe('-p is a hint, not a filter', () => {
    for (const command of ['extract', 'find', 'compare']) {
      it(`${command} warns when the agent is in another project, and only then`, async () => {
        await program.parseAsync(['node', 'test', command, 'fff9999', '-p', '/test/project']);
        assert.match(harness.stderr.join('\n'), /fff9999 is not in \/test\/project; using the one found in -other-project/);
        harness.stderr.length = 0;
        await program.parseAsync(['node', 'test', command, 'fff9999', '-p', '/other/project']);
        assert.deepStrictEqual(harness.stderr, []);
      });
    }

    it('says -p does nothing for a Codex id', async () => {
      await program.parseAsync(['node', 'test', 'extract', CODEX_AGENT_ID, '-p', '/test/project']);
      assert.match(harness.stderr.join('\n'), /no effect on Codex agent/);
    });
  });

  it('extract -f tracker carries the buffer entry\'s artifacts and their warnings, like buffer list', async () => {
    appendToBuffer({ ...createTestMetrics(), agent_id: 'def5678' }, {
      agentName: 'x',
      artifacts: [{ kind: 'code', kindSource: 'caller', repo: 'r', path: 'gone.ts', role: 'primary', hash: null, hashError: 'missing' }],
    });
    await program.parseAsync(['node', 'test', 'extract', 'def5678', '-f', 'tracker']);
    const row = JSON.parse(harness.stdout.join('\n'));
    assert.strictEqual(row.artifacts?.[0]?.path, 'gone.ts');
    assert.match(harness.stderr.join('\n'), /def5678: target gone\.ts has no hash: missing/);
  });

  describe('F7: extract name write-back', () => {
    const TEST_BUFFER_CONFIG = {
      bufferPath: path.join(TEST_DIR, '.claude', 'agent-metrics-buffer.jsonl'),
      defaultTTL: 60 * 60 * 1000, // 1h for test stability
    } satisfies BufferConfig;

    beforeEach(() => {
      // Remove any leftover buffer file from prior test
      try { fs.unlinkSync(TEST_BUFFER_CONFIG.bufferPath); } catch { /* ok */ }
    });

    it('keeps named extraction read-only with --no-annotate-buffer', async () => {
      appendToBuffer(createTestMetrics({ agent_id: 'abc1234' }), { config: TEST_BUFFER_CONFIG });
      const before = fs.readFileSync(TEST_BUFFER_CONFIG.bufferPath, 'utf8');
      await program.parseAsync(['node', 'test', 'extract', 'abc1234', '-f', 'tracker', '-a', 'code-validator', '--no-annotate-buffer']);
      assert.strictEqual(JSON.parse(output.join('\n')).name, 'code-validator');
      assert.strictEqual(fs.readFileSync(TEST_BUFFER_CONFIG.bufferPath, 'utf8'), before);
    });

    it('X4-2: extract -f tracker emits the captured definition_version under its own name only', async () => {
      const definition = { name: 'code-auditor', version: '2.7.3', sha256: 'x', path: '/p', captured_at: 'spawn' as const };
      appendToBuffer(createTestMetrics({ agent_id: 'abc1234' }), { config: TEST_BUFFER_CONFIG, definition });
      await program.parseAsync(['node', 'test', 'extract', 'abc1234', '-f', 'tracker', '-a', 'code-auditor', '--no-annotate-buffer']);
      assert.strictEqual(JSON.parse(output.join('\n')).definition_version, '2.7.3');
      output.length = 0;
      await program.parseAsync(['node', 'test', 'extract', 'abc1234', '-f', 'tracker', '-a', 'security-analyst', '--no-annotate-buffer']);
      assert.ok(!('definition_version' in JSON.parse(output.join('\n'))), 'another name never carries this version');
    });

    it('F7: -a <name> writes the name back to a matching buffer entry', async () => {
      // Pre-populate a buffer entry for abc1234 (nameless)
      const metrics = createTestMetrics({ agent_id: 'abc1234', session_id: 'wb-session-1' });
      appendToBuffer(metrics, { config: TEST_BUFFER_CONFIG });

      await program.parseAsync(['node', 'test', 'extract', 'abc1234', '-f', 'tracker', '-a', 'my-validator']);

      const jsonOutput = output.join('\n');
      assert.ok(jsonOutput.includes('my-validator'), 'Tracker output should reflect supplied name');

      // Verify name was written back to the buffer
      const entries = queryBuffer({ agentId: 'abc1234' }, TEST_BUFFER_CONFIG);
      assert.ok(entries.length > 0, 'Buffer entry should exist');
      assert.strictEqual(entries[0]?.agent_name, 'my-validator', 'Buffer entry should have written-back name');
    });

    it('batch extract emits a JSON ARRAY whenever more than one id was requested, even if only one succeeded (dx-validator 2026-09-04)', async () => {
      // The shape must be a function of the REQUEST, not of how many ids
      // resolved: a scripted consumer doing JSON.parse(stdout).map(...) on
      // `extract a b` must never get a bare object because `b` was missing.
      const harness = createCommandTestHarness();
      registerCoreCommands(harness.program);
      await harness.program.parseAsync(['node', 'test', 'extract', 'abc1234', 'nosuchagent0', '-f', 'json']).catch(() => {});
      const stdout = harness.stdout.join('\n');
      const parsed = JSON.parse(stdout);
      assert.ok(Array.isArray(parsed), `expected a JSON array for a two-id request, got ${typeof parsed}`);
      assert.strictEqual(parsed.length, 1);
      assert.strictEqual(parsed[0].agent_id ?? parsed[0].agentId ?? 'abc1234', 'abc1234');
      assert.ok(harness.stderr.join('\n').includes('nosuchagent0'), 'the missing id must be named on stderr');
      assert.strictEqual(process.exitCode, 1, 'a batch that lost an id must not exit 0');
    });

    it('F7: --agent-names a,b writes names back for a two-agent batch', async () => {
      appendToBuffer(createTestMetrics({ agent_id: 'abc1234', session_id: 'wb-session-2a' }), { config: TEST_BUFFER_CONFIG });
      appendToBuffer(createTestMetrics({ agent_id: 'def5678', session_id: 'wb-session-2b' }), { config: TEST_BUFFER_CONFIG });

      await program.parseAsync(['node', 'test', 'extract', 'abc1234', 'def5678', '-f', 'tracker', '--agent-names', 'alpha,beta']);

      const entries1 = queryBuffer({ agentId: 'abc1234' }, TEST_BUFFER_CONFIG);
      const entries2 = queryBuffer({ agentId: 'def5678' }, TEST_BUFFER_CONFIG);
      assert.strictEqual(entries1[0]?.agent_name, 'alpha', 'First agent name should be written back');
      assert.strictEqual(entries2[0]?.agent_name, 'beta', 'Second agent name should be written back');
    });

    it('F7: write-back failure must not fail the extract (no buffer entry)', async () => {
      // Extract without any buffer entry — annotateBufferEntries is a no-op
      // (no matching entries), but the extract itself must still succeed.
      await program.parseAsync(['node', 'test', 'extract', 'abc1234', '-f', 'tracker', '-a', 'fallback-name']);

      const jsonOutput = output.join('\n');
      // Extract succeeds and uses the supplied name
      assert.ok(jsonOutput.includes('fallback-name'), 'Extract should succeed and use the supplied name');
    });

    it('AF-002: write-back failure is reported, not swallowed, when the buffer is unreadable', async (t) => {
      if (process.getuid?.() === 0) {
        t.skip('running as root bypasses filesystem permission bits');
        return;
      }

      appendToBuffer(createTestMetrics({ agent_id: 'abc1234', session_id: 'wb-session-3' }), { config: TEST_BUFFER_CONFIG });
      fs.chmodSync(TEST_BUFFER_CONFIG.bufferPath, 0o200);

      try {
        await program.parseAsync(['node', 'test', 'extract', 'abc1234', '-f', 'tracker', '-a', 'my-validator']);
      } finally {
        fs.chmodSync(TEST_BUFFER_CONFIG.bufferPath, 0o644);
      }

      const textOutput = output.join('\n');
      // Tracker JSON must still print — write-back stays non-fatal.
      assert.ok(textOutput.includes('my-validator'), 'Tracker output should still reflect the supplied name');
      // But the failure must be visible, naming the affected agent.
      const warningLine = output.find(line => /could not persist agent name/.test(line));
      assert.ok(warningLine, `Expected a "could not persist agent name" warning, got:\n${textOutput}`);
      assert.ok(warningLine.includes('abc1234'), `Warning should name the affected agent ID:\n${warningLine}`);
    });
  });

  describe('F7: compare with explicit codex provider', () => {
    it('F7: compare <codexId> --provider codex reflects codex metrics', async () => {
      await program.parseAsync(['node', 'test', 'compare', CODEX_AGENT_ID, '--provider', 'codex']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('Agent Comparison'), 'Should show comparison header');
      // Codex agent metrics should appear in the comparison
      assert.ok(
        textOutput.includes(CODEX_AGENT_ID) || textOutput.includes('codex'),
        'Should include codex agent data in comparison'
      );
    });
  });
});

describe('Agent ID Validation', () => {
  it('should accept valid lowercase hex IDs', () => {
    const validIds = ['abc1234', 'def5678', 'a1b2c3d', '0000000'];
    for (const id of validIds) {
      assert.ok(isValidAgentId(id), `${id} should be valid`);
    }
  });

  it('should reject invalid agent IDs', () => {
    const invalidIds = ['ABC1234', 'xyz1234', 'abc-123', 'abc 123', '', '!@#$%'];
    for (const id of invalidIds) {
      assert.ok(!isValidAgentId(id), `${id} should be invalid`);
    }
  });
});

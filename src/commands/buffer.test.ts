/**
 * Buffer Commands Tests
 *
 * Tests for buffer status, list, session, clear, gc commands.
 *
 * Note: These tests verify command registration and basic execution.
 * Buffer operations use the default system path (~/.claude/agent-metrics-buffer.jsonl),
 * so content-specific tests are limited to avoid affecting real user data.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { registerBufferCommands } from './buffer.js';
import { appendToBuffer } from '../buffer.js';
import { createCommandTestHarness, createTestMetrics, type CommandTestHarness } from '../test-utils.js';

const TEST_DIR = path.join(os.tmpdir(), 'agent-metrics-buffer-commands-test-' + Date.now());

describe('Buffer Commands', () => {
  let harness: CommandTestHarness;
  let program: CommandTestHarness['program'];
  let output: CommandTestHarness['output'];
  const originalEnv = { ...process.env };

  beforeEach(() => {
    fs.mkdirSync(TEST_DIR, { recursive: true });
    process.env.HOME = TEST_DIR;
    harness = createCommandTestHarness();
    program = harness.program;
    output = harness.output;
    registerBufferCommands(program);
  });

  afterEach(() => {
    harness.restore();
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
    process.env = { ...originalEnv };
  });

  describe('buffer status command', () => {
    it('should show buffer statistics', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'status']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('Buffer') || textOutput.includes('entries'),
        'Should produce output about buffer status');
    });
  });

  describe('buffer list command', () => {
    it('should execute list command', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'list']);

      // Should execute without error
      assert.strictEqual(harness.exitCode, null, 'Should not exit with error');
    });

    it('should output json format when requested', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'list', '-f', 'json']);

      const jsonOutput = output.join('\n');
      // Should be valid JSON (even if empty array)
      const parsed = JSON.parse(jsonOutput);
      assert.ok(Array.isArray(parsed), 'Should output JSON array');
    });

    it('should output tracker format when requested', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'list', '-f', 'tracker']);

      const jsonOutput = output.join('\n');
      const parsed = JSON.parse(jsonOutput);
      assert.ok(Array.isArray(parsed), 'Should output JSON array');
    });

    it('should accept --since with valid format', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'list', '--since', '30m']);

      // Should execute without error
      assert.strictEqual(harness.exitCode, null, 'Should not exit with error for valid format');
    });

    it('should accept --since with hours format', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'list', '--since', '2h']);

      // Should execute without error
      assert.strictEqual(harness.exitCode, null, 'Should not exit with error for valid format');
    });

    it('should filter to a single run token with --run (exact match)', async () => {
      // HOME is TEST_DIR (beforeEach), so the default buffer path is isolated.
      appendToBuffer(createTestMetrics(), { runId: 'run-a' });
      appendToBuffer(createTestMetrics(), { runId: 'run-b' });

      await program.parseAsync(['node', 'test', 'buffer', 'list', '--run', 'run-a', '-f', 'json']);

      const parsed = JSON.parse(output.join('\n'));
      assert.ok(Array.isArray(parsed));
      assert.strictEqual(parsed.length, 1, 'only the run-a entry should match');
      assert.strictEqual(parsed[0].run_id, 'run-a');
    });

    it('should lowercase --run before matching (case-insensitive at the surface)', async () => {
      appendToBuffer(createTestMetrics(), { runId: 'run-a' });

      await program.parseAsync(['node', 'test', 'buffer', 'list', '--run', 'RUN-A', '-f', 'json']);

      const parsed = JSON.parse(output.join('\n'));
      assert.strictEqual(parsed.length, 1, 'uppercase --run must still match the lowercased stored token');
    });

    for (const [name, args] of [
      ['list -f', ['list', '-f', 'trakcer']],
      ['session -f', ['session', 'session-1', '-f', 'trakcer']],
    ] as const) {
      it(`${name} refuses an unknown format instead of printing the table`, async () => {
        await assert.rejects(program.parseAsync(['node', 'test', 'buffer', ...args]), /Allowed choices are table, json, tracker/);
      });
    }

    it('refuses a --run value that is not a token instead of printing []', async () => {
      await assert.rejects(program.parseAsync(['node', 'test', 'buffer', 'list', '--run', 'my run', '-f', 'tracker']), /EXIT:1/);
      assert.match(harness.stderr.join('\n'), /Invalid --run: 'my run'/);
    });

    it('should return [] for an unknown --run token', async () => {
      appendToBuffer(createTestMetrics(), { runId: 'run-a' });

      await program.parseAsync(['node', 'test', 'buffer', 'list', '--run', 'no-such', '-f', 'tracker']);

      const parsed = JSON.parse(output.join('\n'));
      assert.deepStrictEqual(parsed, [], 'unknown token yields empty tracker output');
    });

    it('Fix 5: -f tracker output excludes run_id (buffer-query key only, not part of the tracker save_run schema)', async () => {
      appendToBuffer(createTestMetrics(), { runId: 'run-a' });
      appendToBuffer(createTestMetrics(), { runId: 'run-b' });

      await program.parseAsync(['node', 'test', 'buffer', 'list', '--run', 'run-a', '-f', 'tracker']);

      // stdout is what consumers splice; the legacy-count warning goes to stderr (review run #11).
      const parsed = JSON.parse(harness.stdout.join('\n'));
      assert.strictEqual(parsed.length, 1, 'only the run-a entry should match');
      assert.ok(!('run_id' in parsed[0]), 'tracker output must not carry run_id');
      assert.ok(harness.stderr.some(l => /counted per transcript line/.test(l)), 'a legacy (unmarked) entry is named on stderr');
    });

    it('should reject invalid --since format', async () => {
      try {
        await program.parseAsync(['node', 'test', 'buffer', 'list', '--since', 'invalid']);
        assert.fail('Should have thrown');
      } catch {
        assert.strictEqual(harness.exitCode, 1, 'Should exit with code 1');
        assert.ok(output.some(o => o.includes('Invalid')), 'Should show error message');
      }
    });

    it('issue 57cf9181: rejects a well-formed --since that overflows to an out-of-range Date', async () => {
      try {
        await program.parseAsync(['node', 'test', 'buffer', 'list', '--since', '99999999999999999999m']);
        assert.fail('Should have thrown');
      } catch {
        assert.strictEqual(harness.exitCode, 1, 'Should exit with code 1, not silently return the unfiltered list');
        assert.ok(output.some(o => o.includes('Invalid')), 'Should show an error message');
      }
    });

    it('control: --since 2h (well within range) still works', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'list', '--since', '2h']);

      assert.strictEqual(harness.exitCode, null, 'Should not exit with error for valid, in-range duration');
    });

    it('control: --since 2400000000h (just under the h overflow threshold) is accepted', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'list', '--since', '2400000000h']);

      assert.strictEqual(harness.exitCode, null, 'Should not exit with error for a huge-but-still-valid-Date duration');
    });

    it('should accept --all flag for expired entries', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'list', '-a', '-f', 'json']);

      const jsonOutput = output.join('\n');
      const parsed = JSON.parse(jsonOutput);
      assert.ok(Array.isArray(parsed), 'Should output JSON array');
    });
  });

  describe('buffer session command', () => {
    it('should return empty for non-existent session', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'session', 'non-existent-session-id', '-f', 'json']);

      const jsonOutput = output.join('\n');
      const parsed = JSON.parse(jsonOutput);
      assert.strictEqual(parsed.length, 0, 'Should return empty array');
    });

    it('should output tracker format when requested', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'session', 'some-session', '-f', 'tracker']);

      const jsonOutput = output.join('\n');
      const parsed = JSON.parse(jsonOutput);
      assert.ok(Array.isArray(parsed), 'Should output JSON array');
    });

    it('Fix 5: -f tracker output excludes run_id', async () => {
      const metrics = createTestMetrics({ session_id: 'run-id-session' });
      appendToBuffer(metrics, { runId: 'run-a' });

      await program.parseAsync(['node', 'test', 'buffer', 'session', 'run-id-session', '-f', 'tracker']);

      const parsed = JSON.parse(harness.stdout.join('\n'));
      assert.strictEqual(parsed.length, 1);
      assert.ok(!('run_id' in parsed[0]), 'tracker output must not carry run_id');
    });
  });

  describe('buffer clear command', () => {
    it('should require a clear option', async () => {
      try {
        await program.parseAsync(['node', 'test', 'buffer', 'clear']);
        assert.fail('Should have thrown');
      } catch {
        assert.strictEqual(harness.exitCode, 1, 'Should exit with code 1');
        assert.ok(output.some(o => o.includes('Specify')), 'Should show usage message');
      }
    });

    it('should accept --session option', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'clear', '-s', 'non-existent-session']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('Cleared'), 'Should report cleared');
    });

    it('should accept --agents option', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'clear', '--agents', 'abc1234', 'def5678']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('Cleared'), 'Should report cleared');
    });

    it('should accept --expired option', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'clear', '--expired']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('expired'), 'Should report expired entries cleared');
    });
  });

  describe('buffer clear --expired command', () => {
    it('should clear expired entries', async () => {
      await program.parseAsync(['node', 'test', 'buffer', 'clear', '--expired']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('expired'), 'Should report expired entries cleared');
    });
  });
});

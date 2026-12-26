/**
 * Status Commands Tests
 *
 * Tests for status and report commands.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { registerStatusCommands } from './status.js';
import { createCommandTestHarness, createTestMetrics, type CommandTestHarness } from '../test-utils.js';

describe('Status Commands', () => {
  let harness: CommandTestHarness;
  let program: CommandTestHarness['program'];
  let output: CommandTestHarness['output'];

  beforeEach(() => {
    harness = createCommandTestHarness();
    program = harness.program;
    output = harness.output;
    registerStatusCommands(program);
  });

  afterEach(() => {
    harness.restore();
  });

  describe('status command', () => {
    it('should show buffer status with expected fields', async () => {
      await program.parseAsync(['node', 'test', 'status']);

      const textOutput = output.join('\n');
      assert.ok(textOutput.includes('Buffer'), 'Should include Buffer in output');
      assert.ok(textOutput.includes('entries'), 'Should include entries count');
    });
  });

  describe('report command', () => {
    it('should execute report command and show header', async () => {
      await program.parseAsync(['node', 'test', 'report']);

      const textOutput = output.join('\n');
      assert.ok(output.length > 0, 'Should produce at least one line of output');
      assert.ok(textOutput.includes('Agent') || textOutput.includes('Recent') || textOutput.includes('No'),
        'Should show agent report or empty state');
    });

    it('should respect --limit option', async () => {
      await program.parseAsync(['node', 'test', 'report', '-n', '5']);

      assert.strictEqual(harness.exitCode, null, 'Should not exit with error for valid limit');
    });

    it('should reject invalid --limit value', async () => {
      try {
        await program.parseAsync(['node', 'test', 'report', '-n', '0']);
        assert.fail('Should have thrown for limit 0');
      } catch (err) {
        assert.strictEqual(harness.exitCode, 1, 'Should exit with code 1 for invalid limit');
      }
    });

    it('should accept --session filter', async () => {
      await program.parseAsync(['node', 'test', 'report', '-s', 'some-session-id']);

      assert.strictEqual(harness.exitCode, null, 'Should not exit with error');
    });

    describe('--current', () => {
      const capture = (sessionId: string, agentId: string, capturedAt: string): string => JSON.stringify({
        session_id: sessionId, agent_id: agentId, project_path: `/work/${sessionId}`, captured_at: capturedAt, end_time: capturedAt,
        expires_at: '2999-01-01T00:00:00.000Z', metrics: { ...createTestMetrics(), agent_id: agentId, session_id: sessionId },
      });
      const home = process.env.HOME;
      const session = process.env.CLAUDE_CODE_SESSION_ID;
      let dir: string;
      beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-report-current-'));
        process.env.HOME = dir;
        delete process.env.CLAUDE_CODE_SESSION_ID;
        fs.mkdirSync(path.join(dir, '.claude'));
        // sess-old's agent resumed: its slot in the file is first, its capture is the newest.
        fs.writeFileSync(path.join(dir, '.claude', 'agent-metrics-buffer.jsonl'), [
          capture('sess-old', 'aaaa1111', '2026-12-01T00:00:00.000Z'),
          capture('sess-mid', 'bbbb2222', '2026-12-02T00:00:00.000Z'),
          capture('sess-old', 'aaaa1111', '2026-12-03T00:00:00.000Z'),
        ].join('\n') + '\n');
      });
      afterEach(() => {
        process.env.HOME = home;
        if (session === undefined) delete process.env.CLAUDE_CODE_SESSION_ID; else process.env.CLAUDE_CODE_SESSION_ID = session;
        fs.rmSync(dir, { recursive: true, force: true });
      });

      it('outside a session, shows the newest capture, not the last slot, and says so', async () => {
        await program.parseAsync(['node', 'test', 'report', '--current']);
        const text = output.join('\n');
        assert.match(text, /Session: sess-old in \/work\/sess-old \(newest capture, any project\)/);
        assert.ok(text.includes('aaaa1111') && !text.includes('bbbb2222'), text);
      });

      it('inside a Claude Code session, shows that session', async () => {
        process.env.CLAUDE_CODE_SESSION_ID = 'sess-mid';
        await program.parseAsync(['node', 'test', 'report', '--current']);
        const text = output.join('\n');
        assert.match(text, /Session: sess-mid .*this Claude Code session/);
        assert.ok(text.includes('bbbb2222') && !text.includes('aaaa1111'), text);
      });

      it('a session with no captures says so instead of showing another one', async () => {
        process.env.CLAUDE_CODE_SESSION_ID = 'sess-new';
        await program.parseAsync(['node', 'test', 'report', '--current']);
        const text = output.join('\n');
        assert.match(text, /No agents captured in this session yet/);
        assert.ok(!text.includes('aaaa1111') && !text.includes('bbbb2222'), text);
      });
    });

    it('should reject Codex provider with explicit guidance', async () => {
      try {
        await program.parseAsync(['node', 'test', 'report', '--provider', 'codex']);
        assert.fail('Should have thrown for unsupported Codex report');
      } catch {
        const textOutput = output.join('\n');
        assert.strictEqual(harness.exitCode, 1, 'Should exit with code 1');
        assert.ok(textOutput.includes('list --provider codex'), 'Should point to Codex list');
        assert.ok(textOutput.includes('extract <id> --provider codex'), 'Should point to Codex extract');
        assert.ok(textOutput.includes('future Codex hook spec'), 'Should mention future hook direction');
      }
    });

    it('should reject invalid provider values', async () => {
      try {
        await program.parseAsync(['node', 'test', 'report', '--provider', 'invalid']);
        assert.fail('Should have thrown for invalid provider');
      } catch {
        assert.strictEqual(harness.exitCode, null, 'Commander should reject before process.exit override');
      }
    });
  });
});

/**
 * Library argument guards (run #25): a wrong argument used to fail deep inside, as
 * "Cannot read properties of undefined", or return an empty result that read as "no agents".
 */
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { appendToBuffer, queryBuffer, trackerSpliceWarnings, type BufferEntry } from './buffer.js';
import { extractAgentMetrics, extractMultipleAgentMetrics, toTrackerFormat } from './extractor.js';
import { findAgentFile } from './utils.js';
import { createTestMetrics } from './test-utils.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- what an untyped caller can pass
const bad = (v: unknown): any => v;

describe('library argument guards', () => {
  it('name the function and the argument', async () => {
    assert.throws(() => findAgentFile(bad(undefined)), { name: 'TypeError', message: /findAgentFile/ });
    assert.throws(() => toTrackerFormat(bad(null), 'x'), { name: 'TypeError', message: /toTrackerFormat/ });
    assert.throws(() => appendToBuffer(bad({})), { name: 'TypeError', message: /appendToBuffer/ });
    assert.throws(() => queryBuffer(bad(null)), { name: 'TypeError', message: /queryBuffer/ });
    assert.throws(() => queryBuffer({ since: new Date('nope') }), { name: 'TypeError', message: /queryBuffer.*since/ });
    await assert.rejects(extractAgentMetrics(bad(42)), { name: 'TypeError', message: /extractAgentMetrics/ });
    await assert.rejects(extractAgentMetrics('abc1234', bad({ provider: 'gemini' })), { name: 'TypeError', message: /provider/ });
    await assert.rejects(extractMultipleAgentMetrics(bad('abc1234')), { name: 'TypeError', message: /extractMultipleAgentMetrics/ });
  });
});

describe('trackerSpliceWarnings: a target with no hash', () => {
  const entry = (over: Partial<BufferEntry>): BufferEntry => ({
    session_id: 's', agent_id: 'abc1234', captured_at: '', end_time: '', expires_at: '', metrics: { ...createTestMetrics(), tokens: { ...createTestMetrics().tokens, counting: 'per-response' } }, ...over,
  });
  const artifact = { kind: 'code', kindSource: 'caller' as const, repo: 'r', path: 'a.ts', role: 'primary' as const };

  it('is reported once, with its cause; a hashed one is not', () => {
    assert.deepStrictEqual(trackerSpliceWarnings([entry({ artifacts: [{ ...artifact, hash: null, hashError: 'missing' }] })]),
      ['Warning: abc1234: target a.ts has no hash: missing']);
    assert.deepStrictEqual(trackerSpliceWarnings([entry({ artifacts: [{ ...artifact, hash: 'f'.repeat(64) }] })]), []);
    const unjoined = 'not hashed at spawn: no record';
    assert.deepStrictEqual(trackerSpliceWarnings([entry({ target_errors: [unjoined], artifacts: [{ ...artifact, hash: null, hashError: unjoined }] })]),
      [`Warning: abc1234: ${unjoined}`]);
  });
});

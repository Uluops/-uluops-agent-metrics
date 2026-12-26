/**
 * Where an agent's start is read from (tracker f578bc4b). Record orders are the ones seen in
 * retained transcripts (Claude Code 2.1.316 and 2.1.354).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { extractMetricsFromFile } from './extractor.js';

const T0 = Date.parse('2026-12-26T19:00:00.000Z');
let dir: string;

/** One record per [type, seconds after T0, promptId?]. */
async function extract(records: Array<[string, number, string?]>) {
  const file = path.join(dir, 'agent-startaaaa0001.jsonl');
  fs.writeFileSync(file, records.map(([type, s, promptId], i) => JSON.stringify({
    type, agentId: 'startaaaa0001', sessionId: 's', cwd: '/x', version: '2.1.354', gitBranch: 'main', uuid: `u${i}`,
    timestamp: new Date(T0 + s * 1000).toISOString(),
    ...(promptId ? { promptId } : {}),
    ...(type === 'attachment' ? { attachment: { type: 'queued_command' } } : { message: { role: type, content: 'x' } }),
  })).join('\n') + '\n');
  return extractMetricsFromFile(file);
}
const at = (s: number): string => new Date(T0 + s * 1000).toISOString();

describe('start_time (f578bc4b)', () => {
  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-start-')); });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('control: replayed queued_command records before the prompt do not count', async () => {
    const m = await extract([['attachment', 0], ['attachment', 70], ['user', 2637, 'p1'], ['attachment', 2637], ['assistant', 2641]]);
    assert.strictEqual(m.start_time, at(2637));
    assert.strictEqual(m.duration_ms, 4000);
    assert.strictEqual(m.prompt_id, 'p1', 'prompt_id comes from the prompt, not from a replayed record');
    assert.strictEqual(m.execution.line_count, 5, 'they are still lines');
  });

  it("control: a relayed user request keeps its own time, so the start is the task after it", async () => {
    const m = await extract([['attachment', 240], ['user', 0, 'p1'], ['user', 641, 'p1'], ['assistant', 645]]);
    assert.strictEqual(m.start_time, at(641));
    assert.strictEqual(m.duration_ms, 4000);
  });

  it('control: a fork opens with its parent\'s tool call; it starts at the message after it', async () => {
    const m = await extract([['assistant', 0], ['user', 16, 'p1'], ['assistant', 18], ['user', 19, 'p1'], ['assistant', 20]]);
    assert.strictEqual(m.start_time, at(16));
    assert.strictEqual(m.duration_ms, 4000);
  });

  it('later user messages do not move the start, and a transcript with none starts at its first record', async () => {
    assert.strictEqual((await extract([['user', 0], ['assistant', 1], ['user', 50], ['assistant', 60]])).duration_ms, 60_000);
    assert.strictEqual((await extract([['assistant', 0], ['assistant', 5]])).duration_ms, 5000);
  });
});

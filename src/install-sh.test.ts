/** `install.sh --unlink` against a temp HOME and a stub npm (tracker 21ed3370). */
import { describe, it, after } from 'node:test';
import assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'install.sh');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'am-unlink-'));

function unlink(name: string, command: string) {
  const home = path.join(ROOT, name);
  const hook = path.join(home, '.claude', 'tools', 'agent-metrics', 'dist', 'hook.js');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.mkdirSync(bin);
  fs.writeFileSync(hook, '');
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ hooks: { SubagentStop: [{ hooks: [{ type: 'command', command }] }] } }));
  // Never the real npm: `npm uninstall -g` would remove the developer's own CLI.
  fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh\necho "$@" >> "${home}/npm.log"\n`, { mode: 0o755 });
  const r = spawnSync('/bin/bash', [SCRIPT, '--unlink'], { env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` }, encoding: 'utf8' });
  return { status: r.status, out: r.stdout, hookKept: fs.existsSync(hook), npm: fs.readFileSync(path.join(home, 'npm.log'), 'utf8') };
}

describe('install.sh --unlink', { skip: process.platform === 'win32' }, () => {
  after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

  it('control: keeps a hook copy that setup has pinned, and says why', () => {
    const r = unlink('pinned', 'node -e "agent-metrics-hook/1 pin=abc"');
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.hookKept, true);
    assert.match(r.out, /pins the hook/);
    assert.match(r.npm, /uninstall -g @uluops\/agent-metrics/);
  });

  it('removes a hook copy that is not pinned', () => {
    const r = unlink('plain', 'node ~/.claude/tools/agent-metrics/dist/hook.js');
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.hookKept, false);
  });
});

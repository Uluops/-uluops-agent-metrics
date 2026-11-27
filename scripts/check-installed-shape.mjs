#!/usr/bin/env node
/**
 * Proves the hook works as `@uluops/setup` installs it: `dist/*.js` (plus `commands/`
 * and `display/`) copied into a directory with NO node_modules (setup's
 * `copyToolFiles`). The D67 PreToolUse path imports sdk-core's artifact functions,
 * which `npm run build` bundles into `dist/sdk-core-artifacts.js`. If that bundle step
 * is skipped, tsc's re-export of `@uluops/sdk-core/artifacts` is what ships, and every
 * installed hook fails to declare a target: the tests, which run inside the package
 * with node_modules present, cannot see it.
 *
 * Runs a PreToolUse payload with one `[target:]` tag through the copied hook and
 * requires the recorded artifact to carry a sha256 hash, and stdout to be empty.
 *
 * --control: replaces the copied bundle with the unbundled re-export and expects the
 * check to FAIL. Exits 0 only if it did.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const isControl = process.argv.includes('--control');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'am-installed-shape-'));
const tool = path.join(work, 'tool', 'dist');
const home = path.join(work, 'home');
fs.mkdirSync(tool, { recursive: true });
fs.mkdirSync(home, { recursive: true });

function copyJs(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(src)) {
    if (!f.endsWith('.js') || f.includes('.test.') || f === 'test-utils.js') continue;
    fs.copyFileSync(path.join(src, f), path.join(dest, f));
  }
}

function check() {
  copyJs(dist, tool);
  for (const sub of ['commands', 'display']) if (fs.existsSync(path.join(dist, sub))) copyJs(path.join(dist, sub), path.join(tool, sub));
  fs.writeFileSync(path.join(work, 'tool', 'package.json'), JSON.stringify({ type: 'module' }));
  if (isControl) fs.writeFileSync(path.join(tool, 'sdk-core-artifacts.js'), "export { describeArtifact, ARTIFACT_KINDS } from '@uluops/sdk-core/artifacts';\n");

  const target = path.join(work, 'spec.md');
  fs.writeFileSync(target, 'installed-shape\n');
  const payload = {
    hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_installed_shape', cwd: work,
    tool_input: { description: 'd', subagent_type: 'general-purpose', prompt: `[target:spec:${target}]` },
  };
  const r = spawnSync(process.execPath, [path.join(tool, 'hook.js')], {
    input: JSON.stringify(payload), env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: 15_000, cwd: work,
  });
  if (r.status !== 0) return `hook exited ${r.status}: ${r.stderr}`;
  if (r.stdout !== '') return `hook printed to stdout on PreToolUse: ${r.stdout}`;
  const manifest = path.join(home, '.claude', 'agent-metrics-targets.jsonl');
  if (!fs.existsSync(manifest)) return `no target manifest written; stderr: ${r.stderr.trim()}`;
  const rec = JSON.parse(fs.readFileSync(manifest, 'utf8').trim().split('\n').pop());
  const hash = rec?.artifacts?.[0]?.hash;
  if (typeof hash !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(hash)) return `artifact has no hash: ${JSON.stringify(rec)}`;
  return null;
}

let failure;
try { failure = check(); } finally { fs.rmSync(work, { recursive: true, force: true }); }

if (isControl) {
  if (failure) { console.log(`--control: the unbundled hook failed as expected (${failure.split('\n')[0].slice(0, 160)})`); process.exit(0); }
  console.error('--control: the unbundled hook PASSED; this check cannot tell a bundled dist from an unbundled one');
  process.exit(1);
}
if (failure) { console.error(`FAIL (installed shape): ${failure}`); process.exit(1); }
console.log('OK: the hook, installed without node_modules, declares a [target:] tag with a sha256 hash and prints nothing');

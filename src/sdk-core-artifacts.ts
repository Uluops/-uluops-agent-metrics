/**
 * The single import of `@uluops/sdk-core/artifacts` (effectiveness-analytics D57): the
 * shared repo-canonicalization and spawn-hash functions every writer uses, so this
 * package never reimplements them.
 *
 * **Bundled, not required at runtime.** `@uluops/setup` installs agent-metrics by
 * copying `dist/*.js` into `~/.claude/tools/agent-metrics/` with no `node_modules`, so a
 * bare import of `@uluops/sdk-core` would not resolve in an installed hook. `npm run
 * build` therefore replaces tsc's output for this one file with an esbuild bundle of
 * the module (Node built-ins only), and sdk-core is an exact-pinned devDependency.
 * `check:installed-shape` catches a dist whose copy of this file still imports `@uluops/`: it
 * runs the hook without `node_modules`. (`npm test` leaves that unbundled copy; `npm run build`
 * replaces it.)
 * Tests run against tsc's output, which re-exports from `node_modules`; same code.
 */
export { describeArtifact, ARTIFACT_KINDS } from '@uluops/sdk-core/artifacts';

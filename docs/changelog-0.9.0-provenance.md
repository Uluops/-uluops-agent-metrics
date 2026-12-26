# Provenance of 0.9.0

Moved verbatim from the [changelog](../CHANGELOG.md) on 2026-12-26.

- Iteration 1: eight fixes, produced and verified by the `issue-remediation`
  pipeline (tracker `agent-metrics`), each with a regression test proven to
  fail against the pre-fix code and pass after.
- Iteration 2: six further code changes closing eleven tracker issues
  (several were sibling low/medium pairs on the same code path), same
  pipeline and discipline — every regression test proven to fail against
  the pre-fix code and pass after the fix, including two control tests
  (a genuinely-malformed transcript line still warns; a non-`session_meta`
  Codex record still produces no stderr) verifying the fixes didn't
  overcorrect. `npm run build` + full suite green (346 tests, up from 326).
- Iteration 3: eight tracker issues closed — `queryBuffer`'s `endTime`
  window fails closed on absent/unparseable `end_time` (two issues, one
  predicate); the `GC_INTERVAL_MS` comment corrected to say the throttle is
  per-process (the cross-process mechanism is deferred to the spec queue);
  README import blocks completed (`annotateBufferEntries`,
  `LockAcquisitionError` as a value import) with the `check:readme-exports`
  gate added so the next export cannot land undocumented; the `[0.8.0]`
  hook-internal symbols qualified in place; CLI-layer `-f tracker` `run_id`
  exclusion and the run-token 64-char cap pinned by tests (the latter
  proven against a `{2,127}` regex mutation that would otherwise truncate
  silently); and `prepublishOnly` reordered to `test && build && check:pack`
  so test artifacts can no longer reach the tarball by build ordering, with
  the `check:pack` gate added. Suite 346 → 354, every new test proven
  fail-first.
- Iteration 4: four tracker-issue fixes closed (three unused type imports;
  `safeNum` admitting `Infinity`; `buffer list --since` overflow;
  query/display-half of the unparseable-`captured_at` issue — the
  `isExpired` retention-policy half is deliberately deferred to the spec
  queue), one contextual issue's documentation half only (error-signalling
  JSDoc + README, left open — see the issue's own note), and one untracked
  finding from this iteration's investigation: `cleanupExpired` /
  `clearSession` / `clearAgents` / `annotateBufferEntries` were silently
  deleting quarantined (skip-on-read) buffer lines on every triggered
  rewrite — fixed via a new internal `readBufferWithQuarantine`. Also named
  three previously-anonymous option/query types (`AppendOptions`,
  `BufferQuery`, in-file-only `MetricsCaptureOptions`) and deduplicated a
  test-only helper (`hook.test.ts`'s `createTestTranscript`, no production
  code touched). Same pipeline and discipline — every regression test
  proven to fail against the pre-fix code and pass after, with named
  negative controls (e.g. `1e10` still round-trips; `2400000000h` is still
  accepted; a valid `captured_at` still renders/sorts/filters normally).
  `npm run lint` + `npm test` + `npm run build` + `npm run check:pack` +
  `npm run check:readme-exports` all clean; full suite green (367 tests, up
  from 354 — the pre-existing suite's 354 all still pass unmodified, one
  duplicate helper aside).
- Iteration 5 (final): six tracker issues closed — `LogLevel`/`LoggerConfig`
  JSDoc summaries (census: 19/19 index.ts-re-exported types now documented,
  was 17/19); `configureLogger` now rejects `undefined` and invalid
  `minLevel` values at the merge point instead of silently applying them
  (warn-and-retain, never throws, sibling keys unaffected); five `@see
  README.md § ...` JSDoc tags added (discretionary polish on an
  already-observation-stamped issue, no test); the duplicated unique-temp-name
  construction in `buffer.ts` extracted into one internal `bufferTempPath`
  helper, and the `.tmp`-file-lingering test at `buffer.test.ts` — which
  asserted against a fixed suffix (`<bufferPath>.tmp`) that no code has ever
  produced, so it passed vacuously even with the atomic rename disabled —
  replaced with a sibling-directory scan that does fail under that same
  negative control; `readStdin`'s 1MB stdin cap now bounds memory (checked
  before the chunk is appended, first statement of the handler returns early
  once already resolved) instead of only resolution latency, with a stderr
  diagnostic added at the cap matching the existing hard-deadline path's;
  and five README CLI-example gaps (a missing `-p` flag on the `extract`
  table row and four missing example invocations) closed per an exact
  census of the 17 Commands Reference rows. Same pipeline and discipline —
  every regression test proven to fail against the pre-fix code and pass
  after, including two negative-control demonstrations for the temp-path
  fix (a fixed-suffix regression on `bufferTempPath` alone, and a
  disabled-rename regression reproducing the exact "21 !== 1" cap-diagnostic
  symptom the stdin fix's own restructuring avoids). `npm run lint` +
  `npm test` + `npm run build` + `npm run check:pack` + `npm run
  check:readme-exports` all clean; full suite green (375 tests, up from 367
  — the pre-existing suite's 367 all still pass unmodified).

---
title: Rebuild a draw from a snapshot
---

`rebuildDrawDefinition(drawDefinition)` takes a stored draw as its only argument. It returns either a detached candidate and its ordered `setMatchUpStatus` directives, or an unresolved reason, with a match ID when available. It runs synchronously in a fresh Factory state. A migration assistant or ingest adapter can inspect the result before deciding whether to persist it.

```ts
const result = rebuildDrawDefinition(storedDraw);
if (result.status === 'candidate') {
  inspectCandidate(result.drawDefinition, result.directives);
} else {
  recordForReview(storedDraw.drawId, result.reason, result.matchUpId);
}
```

## What a candidate establishes

The helper resets a scratch copy, restores each match's scoring format and uses the Factory outcome writer to rebuild progression. It clears BYEs explicitly marked as produced by earlier results so replay must earn those placements again. Feeder results take precedence over timestamps. Among eligible results it uses `schedule.scoredTime`, with match ID as a stable tie-breaker. Before entering an outcome it checks both side identities against structure position assignments. It skips a result already produced by a feeder. Scores in progress participate in the same checks as final scores.

The replay must reproduce the observed match status, score, winner, side identities, draw positions, status reasons and position assignments checked by the helper. When the snapshot contains exits, it tries both values of `propagateExitStatus`. Conflicting successful provenance maps produce `ambiguous-exit-origin`. Existing native entries must agree with the candidate.

The returned draw starts as a deep copy of the entire original snapshot. Only replayed `sideExitProvenance` entries are added. Match notes, assigned officials, court assignments, start times, original timestamps, score detail, legacy timeItems, extensions and provider-specific fields stay attached to their original records. The scratch copy is discarded. Re-running the ordered commands on a reset draw is useful for inspecting progression. Use the returned draw to obtain the annotation-preserving result.

The prototype supports position-based singles and doubles single elimination, first-round and first-match loser consolation, feed-in championship, compass, double elimination and round robin. Team ties, voluntary consolation and side-only imports without position assignments return unresolved. A missing inherited scoring format or another scoring refusal can also prevent reconstruction. The method uses evidence inside the draw and Factory defaults. A candidate establishes one compatible reconstruction. Policies inherited from an event or tournament, per-call overrides, past corrections and manual placements can require information outside the snapshot to establish historical intent.

## Measure a population

From `packages/competition-factory`, run `node scripts/migrations/assessDrawRebuild.mjs draws.jsonl` after building the package. Each line can contain a draw directly, or an object with `drawDefinition` and an optional independent `referenceDraw`. The runner masks match provenance on input and reports candidate counts, unresolved reasons, differences from reference receipts and changes to any other draw fields. Only the draw reaches the rebuild method. Production exports without a reference measure coverage and metadata preservation.

Generate known-history controls from two separately built Factory CommonJS entry points and repeat the assessment with more seeds as needed.

```sh
node scripts/migrations/generateRebuildControls.mjs /path/to/7.51.0/index.js /path/to/8.x/index.js 64 > draws.jsonl
node scripts/migrations/assessDrawRebuild.mjs draws.jsonl /path/to/8.x/index.js
```

The generator starts both engines with the same seeded legacy draw and submits the same outcome commands. Each row pairs a 7.x snapshot with an 8.x reference. The reference is available exclusively to the measurement step.

---
title: Rebuild a draw from a snapshot
---

`rebuildDrawDefinition(drawDefinition)` uses a stored draw as its only evidence. It returns either a detached candidate and its ordered `setMatchUpStatus` directives, or an unresolved reason, with a match ID when available. It runs synchronously in a fresh Factory state. A migration assistant or ingest adapter can inspect the result before deciding whether to persist it.

```ts
import { rebuildDrawDefinition } from 'competition-factory';

declare function inspectCandidate(drawDefinition: unknown, directives: unknown[]): void; // your application's own
declare function recordForReview(drawId: string, reason?: string, matchUpId?: string): void; // your application's own

const storedDraw = drawDefinition; // a draw read from your store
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

The returned draw starts as a deep copy of the entire original snapshot. For positioned draws, the helper can restore replayed `sideExitProvenance` entries and FMLC reservation BYE markers. Match notes, assigned officials, court assignments, start times, original timestamps, score detail, legacy timeItems, extensions and provider-specific fields stay attached to their original records. The scratch copy is discarded. Re-running the ordered commands on a reset draw is useful for inspecting progression. Use the returned draw to obtain the annotation-preserving result.

The helper supports position-based singles and doubles in single elimination, first-round and first-match loser consolation (FMLC), modified feed-in championship (MFIC), feed-in championship (FIC, including the SF, QF and R16 cutoffs), compass, double elimination and round robin. Team ties and voluntary consolation currently return unresolved. A receiving structure with a BYE of unknown origin and an exit elsewhere in the draw can return `unattributed-downstream-bye`. Once the BYE's marker is missing, an independently placed BYE and one produced by play can have the same visible bracket.

## Import a bracket that names participants on its sides

For a single main knockout structure that lacks position assignments, the helper can derive coordinates from a full binary bracket. All round numbers and first-round entrants must be known, apart from an explicit opening BYE. Each feeder needs a numbered slot, a compatible stored draw position, or a winner identifiable on the receiving side. An undecided match can have an empty side when the feeder slots establish its place. Match storage order plays no role.

A successful result lists structures whose assignments were inferred in `normalizedStructureIds`. When one structure was normalized, its ID is also available in `normalizedStructureId`. Its draw carries the position assignments, match positions, winner links and structure attributes needed for Factory to run that bracket. These are canonical coordinates consistent with the supplied sides. When a draw omits later rounds, repeats an entrant or contradicts a stored seat or feeder, the helper reports the uncertainty with a reason and, where available, a match ID. Source match IDs, side numbering, notes and officials survive reconstruction.

### Compass and feed-in consolation draws

For Compass, FMLC, MFIC and FIC, retain the structure links (including their `TOP_DOWN` or `BOTTOM_UP` feed profile and any `FIRST_MATCHUP` condition), each match's round number and round position, and the numbered participant sides. Pending matches can have empty sides. A structure with intact position assignments can supply its sides through the Factory read model. Match and structure arrays can appear in any order.

The helper starts with the opening main-draw entrants and BYEs. Factory's bracket generator supplies the reserved positions for each receiving round. The outcome writer then routes winners and losers through the stored links. For example, an FMLC second-round loss after an opening BYE can send a player to consolation. When both potential losers have already won a played match, Factory can reserve the consolation seat with a BYE even before that second-round result arrives. The rebuild replays those wins to recover the reservation marker. MFIC and FIC follow their configured feed directions, and a Compass loser can feed another direction from a playoff structure.

The candidate must reproduce the observed participants on both sides of every match, including those waiting for a feeder. Missing or contradictory links, unknown opening entrants and conflicting stored seats return unresolved. The same caution about downstream BYEs of unknown origin applies when an exit is present.

Scoring validation is enabled by default. If a provider supplies scored sets but omits the governing match format, the default result reports `ERR_MISSING_MATCHUP_FORMAT`. An importer that accepts the provider's scores can call `rebuildDrawDefinition(draw, { allowUnverifiedScoreFormat: true })`. Only a call refused for that specific reason is retried with `disableScoreValidation`, and its directive records the flag. Replay still compares the recorded winner and sets. A provider's two columns of game totals can render differently from Factory's score strings. The helper accepts this spelling when both columns reproduce the structured sets and preserves the original strings.

## Verify an in-flight draw

Run the draw integrity query on the source and on the candidate with the same draw ID and context. The integrity query is available on the public `drawsGovernor`. Each finding carries a severity, issue type, fingerprint and applicable IDs. Compare findings by fingerprint and inspect their details. An existing error may remain actionable even when the rebuild introduced none.

```ts
import { drawsGovernor, rebuildDrawDefinition } from 'competition-factory';

const storedDraw = drawDefinition; // a draw read from your store
const before = drawsGovernor.getDrawInconsistencies({ drawDefinition: storedDraw });
const result = rebuildDrawDefinition(storedDraw);

if (result.status === 'candidate' && !before.error) {
  const drawDefinition = result.drawDefinition;
  const after = drawsGovernor.getDrawInconsistencies({ drawDefinition });

  if (!after.error) {
    const existing = new Set(before.inconsistencies?.map((issue) => issue.fingerprint));
    const introduced = after.inconsistencies?.filter((issue) => !existing.has(issue.fingerprint)) ?? [];
    console.log(after.valid, introduced);
  }
}
```

Review `error` results and `SCAN_ERROR` findings as failed inspections. A new error such as `DANGLING_LINK` or `DROPPED_PROGRESSION` warrants investigating the reported structure or match. Compare completeness before and after when both snapshots have usable geometry. Unplayed matches are expected during competition. A clean structural scan establishes consistency with Factory's checks. Multiple histories can still explain the same bracket.

When the full tournament is available, replace the draw **by ID in a disposable copy** and run `tournamentGovernor.getTournamentInconsistencies({ tournamentRecord })` before persistence. This adds checks that need the event or tournament context, including participant types and shared identities. For a known-history fixture, clear or correct the same upstream outcome on separate copies of the reference and candidate and compare the downstream results and provenance. [Integrity queries and findings](../governors/query-governor.md#the-integrity-query-hierarchy-draw--event--tournament)

## Test with the current Factory

Build the package and run these commands from `packages/competition-factory`.

```sh
node scripts/migrations/generateRebuildControls.mjs 64 > draws.jsonl
node scripts/migrations/assessDrawRebuild.mjs draws.jsonl --integrity
```

The generator plays eight seeded draw types using the installed build and saves the writer's result as `referenceDraw`. It also projects single elimination and each of the four linked formats to side-only imports and checks the winner and loser targets, assignments and draw positions across every structure against the positioned reference. The test utility `stripDrawRebuildEvidence` makes an independent input. By default it masks native and legacy match exit evidence, BYE and decline markers on positions, and writer clocks including `schedule.scoredTime`. It traverses nested structures and team lines. Operational data such as assigned officials, scheduled times, timeItem values and vendor extension payloads survives. Use `{ timestamps: false }` to keep clocks or `{ provenance: false }` to keep the known origins. These controls run with one Factory checkout.

The assessor also accepts raw JSONL draws or rows with a `drawDefinition` field. It blinds each input and keeps the reference outside the rebuild call. For candidates it counts missing, incorrect and extra provenance entries, checks preservation of the source fields, and optionally reports newly introduced integrity errors. It exits unsuccessfully on a failed comparison. Draws with unresolved evidence have their own counts. Without a reference, the report measures coverage, field preservation and optional structural checks. Pass `--allow-unverified-score-format` to exercise the import option and count the affected directives.

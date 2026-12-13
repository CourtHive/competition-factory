---
name: migrating-to-8
description: Upgrade an application from competition-factory 7.x to 8.0 — the package rename, retired governor and engine routes and their replacements (tools.formats, tools.matchUps, tools.scoring, setMatchUpStatus), keyed status codes, catalogue moves and behaviour changes — by working through the 8.0.0 migration guide. Use when upgrading a 7.x codebase, when a call returns ERR_METHOD_REMOVED or ERR_METHOD_NOT_LOADED, or when 7.x code no longer type-checks against 8.0.
---

# Migrating from 7.x to 8.0

8.0.0 is published as `competition-factory`; 7.51.0 is the last release under the 7.x package name. The
[8.0.0 migration guide](https://courthive.github.io/competition-factory/docs/migration-8.0.0) is the source of truth:
every change in it is one line saying what to do, with a link to the change. Its sources are the fragments in
[`documentation/docs/_migration-8/`](https://github.com/CourtHive/competition-factory/tree/dev/documentation/docs/_migration-8)
in the repository, one file per area. Read the guide; this skill is the order to work in.

## Order of work

1. **Stay on 7.51.0 first.** Every route 8.0.0 removes still works there and its `@deprecated` tag names the
   replacement. Clear the deprecations your type checker and editor report.
2. **Change the package.** Replace the 7.x package with `competition-factory` in `dependencies` and in every import
   specifier, keeping subpaths (`competition-factory/tools/formats`, `competition-factory/constants` …). Upgrade
   `courthive-components` to its factory-8 release at the same time if you use it.
3. **Work through the guide by governor** ([By governor](https://courthive.github.io/competition-factory/docs/migration-8.0.0#by-governor)),
   then the behaviour changes. The
   [engine API transition index](https://courthive.github.io/competition-factory/docs/implementation/engine-api-transition-8)
   lists every removed method with its replacement.
4. **Run your tests against 8.0.** A retired route answers with an error instead of throwing, so watch results for
   `ERR_METHOD_REMOVED`.

## The changes most code meets

| 7.x                                                                          | 8.0                                                                              |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `matchUpFormatCode.parse` / `stringify` / `isValid`, `matchUpFormatGovernor` | `tools.formats.parse` / `stringify` / `isValidMatchUpFormat`                     |
| `utilities`                                                                  | `tools`, helpers grouped as `tools.<domain>`, each keeping its arguments         |
| `setMatchUpState`                                                            | `setMatchUpStatus`                                                               |
| `getMatchUpType({ matchUp })`, `participantScheduledMatchUps({ matchUps })`  | `tools.matchUps.getMatchUpType`, `tools.matchUps.participantScheduledMatchUps`   |
| `parseMatchUpFormat`, score analysis helpers on `scoreGovernor`              | `tools.formats.parse`, the same names on `tools.scoring`                         |
| `generateOutcome` on `mocksGovernor`                                         | `simulationGovernor`; seeded calls stay on `mocksEngine`                         |
| `matchUpStatusCodes: [...]` (positional)                                     | `sideStatusCodes: { 2: 'W1' }` or `matchUpStatusCode` for a match-wide reason    |
| named tie formats, organisation policies in `fixtures`                       | `@courthive/competition-catalogue` (`resolveTieFormat(name)`; `TEMPLATE_` names) |
| `tournamentEngineUntyped`                                                    | the typed `tournamentEngine`; type a local as `FactoryEngine` for the open shape |
| `getNotices` on a custom state provider                                      | `getPayloads`                                                                    |

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tools, tournamentEngine } from 'competition-factory';

// format codes: tools.formats is the one format surface
assert.equal(tools.formats.parse('SET3-S:6/TB7')?.bestOf, 3);
assert.ok(tools.formats.isValidMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB7' }));

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, idPrefix: 'm' }], setState: true });

// a retired route refuses, names itself and links to its migration entry; it never throws
const retired = tournamentEngine.executionQueue([
  { method: 'setMatchUpState', params: { drawId, matchUpId: 'm-1-1' } },
]);
assert.equal(retired.error?.code, 'ERR_METHOD_REMOVED');

// its replacement, with an exit reason keyed by the side that exits
const result = tournamentEngine.setMatchUpStatus({
  outcome: { matchUpStatus: 'WALKOVER', winningSide: 1, sideStatusCodes: { 2: 'W1' } },
  matchUpId: 'm-1-1',
  drawId,
});
assert.ok(result.success);

// stateless helpers move to tools.<domain> and keep their original arguments
const { matchUps = [] } = tournamentEngine.allTournamentMatchUps();
assert.equal(tools.matchUps.getMatchUpType({ matchUp: matchUps[0] }).matchUpType, 'SINGLES');
```

## Behaviour that changed under the same name

These do not fail to compile; they answer differently. Each is a line in the guide's
[behaviour changes](https://courthive.github.io/competition-factory/docs/migration-8.0.0#behaviour-changes):

- A refused result writes nothing (`setMatchUpStatus` refuses before it writes).
- A walkover or default entered before the opponent arrives waits for them: no `winningSide` until they do. Read the
  exiting side from `sideExitProvenance`.
- Placements check entries: placing a participant not entered in the event or draw is refused
  (`PARTICIPANT_ENTRY_NOT_FOUND`).
- `swapDrawPositionAssignments` takes two different positions of the structure; `positionActions` offers
  `REMOVE_SEED` only at a seeded seat.
- Date helpers take the reference instant (`tools.dateTime`, `tools.plainDate`): the factory reads no clock.
- Records are plain data: convert a hydrated database document before `setState`.

## Records written by 7.x

Two kinds of stored 7.x data need attention, both described under
[Records written before 8.0.0](https://courthive.github.io/competition-factory/docs/migration-8.0.0#records-written-before-800):
positional side exit receipts (migrate them, or pass `force: true` on the write that touches them), and an exit
awarded to an empty side (`getDrawInconsistencies` reports it as `WINNING_SIDE_WITHOUT_PARTICIPANT`; clear and
re-enter it).

## When a call fails after the upgrade

- `ERR_METHOD_REMOVED`: the route is retired. `context.method` names it and `context.migration` links to its entry.
- `ERR_METHOD_NOT_LOADED`: a custom engine lacks the governor; `result.governors` lists which to `importMethods`.
- `INVALID_VALUES` with `context.params`: public methods take ids, not resolved draw state or internal flags.

## Further reading

- [Migration to 8.0.0](https://courthive.github.io/competition-factory/docs/migration-8.0.0)
- [Engine API transition at 8.0.0](https://courthive.github.io/competition-factory/docs/implementation/engine-api-transition-8)
- [Migration fragments in the repository](https://github.com/CourtHive/competition-factory/tree/dev/documentation/docs/_migration-8)
- [Engine methods](https://courthive.github.io/competition-factory/docs/engines/engine-methods)

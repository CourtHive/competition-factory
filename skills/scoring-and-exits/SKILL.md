---
name: scoring-and-exits
description: Enter, correct and clear competition-factory results with setMatchUpStatus — scores, retirements, walkovers, defaults and double exits, TEAM duals scored through their lines, and matchUpActions to discover which scoring and line-up actions a matchUp allows. Use when recording or correcting a result, handling an exit and its propagation, scoring a team competition, or building a scoring UI that offers only the actions the rules allow.
---

# Entering and correcting scores

Every result goes through one method: `setMatchUpStatus({ drawId, matchUpId, outcome })`. In one call it records the
score, advances the winner, directs the loser into a linked structure, and carries exits on. A correction is the same
call with a different outcome, and it takes back exactly what the earlier result placed. A refused result writes
nothing.

## The outcome

```text
outcome = {
  score: { sets: [{ side1Score, side2Score, side1TiebreakScore?, side2TiebreakScore?, winningSide? }] },
  winningSide: 1 | 2,
  matchUpStatus?: 'COMPLETED' | 'RETIRED' | 'WALKOVER' | 'DEFAULTED' | 'DOUBLE_WALKOVER' | 'DOUBLE_DEFAULT' | …,
  sideStatusCodes?: { 1?: code, 2?: code },   // reason for a side's exit, e.g. { 2: 'W1' }
  matchUpStatusCode?: code,                    // reason for a match-wide status (ABANDONED, CANCELLED …)
}
```

Per-side score strings are derived from `sets`; do not send them. Scores are validated against the matchUp's
effective [matchUpFormat](../matchup-format-codes/SKILL.md): a set the format cannot produce, or a completed match whose
last set is unfinished, is refused with `INVALID_SCORE` and an `info` naming the set.

## Score, check, correct

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine, tools } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, idPrefix: 'm' }], setState: true });

// tools.scoring.parseScoreString turns a score string into sets (positional argument)
const sets = tools.scoring.parseScoreString('6-3 3-6 7-6(4)');
const scored = tournamentEngine.setMatchUpStatus({
  outcome: { score: { sets }, winningSide: 1 },
  matchUpId: 'm-1-1',
  drawId,
});
assert.ok(scored.success);

const { matchUp } = tournamentEngine.findMatchUp({ matchUpId: 'm-1-1' });
assert.equal(matchUp?.matchUpStatus, 'COMPLETED');
assert.equal(matchUp?.score?.scoreStringSide1, '6-3 3-6 7-6(4)');

// the winner is already in the final
const { matchUp: final } = tournamentEngine.findMatchUp({ matchUpId: 'm-2-1', inContext: true });
assert.equal(final?.sides?.[0]?.participantId, matchUp?.sides?.[0]?.participantId);

// a set the format cannot produce is refused, and nothing is written
const refused = tournamentEngine.setMatchUpStatus({
  outcome: { score: { sets: tools.scoring.parseScoreString('7-3 6-4') }, winningSide: 1 },
  matchUpId: 'm-1-2',
  drawId,
});
assert.equal(refused.error?.code, 'ERR_INVALID_SCORE');
assert.equal(tournamentEngine.findMatchUp({ matchUpId: 'm-1-2' }).matchUp?.score?.sets, undefined);

// a correction is the same call; a changed winner moves the other participant on instead
const corrected = tournamentEngine.setMatchUpStatus({
  outcome: { score: { sets: tools.scoring.parseScoreString('3-6 4-6') }, winningSide: 2 },
  matchUpId: 'm-1-1',
  drawId,
});
assert.ok(corrected.success);
```

`mocksEngine.generateOutcomeFromScoreString({ matchUpFormat, scoreString, winningSide })` returns a whole `outcome` in
one step, convenient in tests.

**A winner who has already played on.** Changing the winner of a matchUp whose winner has a result in the next round is
refused with `UNCHANGED_CANNOT_CHANGE_WINNING_SIDE`. Pass `allowChangePropagation: true` to swap the participants
downstream, or clear the later result first. A score change that keeps the same winner is always accepted.

## Exits: walkovers, defaults, retirements

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, idPrefix: 'm' }], setState: true });

// a walkover: no score, the winner advances, the reason is keyed by the side that exits
let result = tournamentEngine.setMatchUpStatus({
  outcome: { matchUpStatus: 'WALKOVER', winningSide: 1, sideStatusCodes: { 2: 'W1' } },
  matchUpId: 'm-1-1',
  drawId,
});
assert.ok(result.success);

// a retirement keeps the partial score; its last set may be unfinished
result = tournamentEngine.setMatchUpStatus({
  outcome: {
    matchUpStatus: 'RETIRED',
    winningSide: 2,
    score: {
      sets: [
        { side1Score: 2, side2Score: 6, winningSide: 2 },
        { side1Score: 1, side2Score: 3 },
      ],
    },
  },
  matchUpId: 'm-1-2',
  drawId,
});
assert.ok(result.success);

// a double walkover sends nobody on: the next matchUp becomes a walkover for whoever arrives there
result = tournamentEngine.setMatchUpStatus({
  outcome: { matchUpStatus: 'DOUBLE_WALKOVER' },
  matchUpId: 'm-1-3',
  drawId,
});
assert.ok(result.success);
const { matchUp: next } = tournamentEngine.findMatchUp({ matchUpId: 'm-2-2' });
assert.equal(next?.matchUpStatus, 'WALKOVER');
```

How far an exit travels is set by policy and by two call flags:

- `propagateExitStatus: true` carries a `WALKOVER` or `DEFAULTED` loser into the matchUp they are fed to (a consolation
  draw), as an exit rather than as a player who may still play.
- With `propagateExitStatus` on, `propagateRetirementAsExit: true` does the same for a `RETIRED` loser.
- An attached scoring policy that sets either flag overrides the call.

A walkover or default entered before the opponent arrives waits for them: it is stored with no `winningSide`, and the
side that exits is read from its `sideExitProvenance` entry, not from `winningSide`. See
[Exit propagation](https://courthive.github.io/competition-factory/docs/concepts/exit-propagation).

## Ask matchUpActions first

`matchUpActions({ drawId, matchUpId })` lists what may be done to a matchUp now, each with its `method` and a `payload`
to complete. `SCORE` is offered only when the matchUp can be scored; `CLEAR_SCORE` carries a complete payload that
resets the result.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [
    {
      drawSize: 4,
      idPrefix: 'm',
      outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-1 6-1', winningSide: 1 }],
    },
  ],
  setState: true,
});

const { validActions = [] } = tournamentEngine.matchUpActions({ drawId, matchUpId: 'm-1-1' });
const clear = validActions.find((action) => action.type === 'CLEAR_SCORE');
assert.ok(clear?.method && clear.payload);

const cleared = tournamentEngine.executionQueue([{ method: clear.method, params: clear.payload }]);
assert.ok(cleared.success);
assert.equal(tournamentEngine.findMatchUp({ matchUpId: 'm-1-1' }).matchUp?.matchUpStatus, 'TO_BE_PLAYED');
```

When a result upstream holds a seat (an exit recorded before the opponent arrived), `CLEAR_SCORE` is not offered there:
clear the exit first.

## TEAM duals and their lines

A TEAM matchUp (a dual) holds `tieMatchUps`, one per line of its `tieFormat`. Place players on lines, score the lines,
and the dual's score and winner follow from the collection values. `matchUpActions` with a `sideNumber` offers the
line-up actions for a line: `ASSIGN` (`assignTieMatchUpParticipantId`, add `participantId`), `REMOVE_PARTICIPANT`,
`REPLACE_PARTICIPANT` (add `newParticipantId`) and `SUBSTITUTION`.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine, tools } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [
    {
      drawSize: 2,
      eventType: 'TEAM',
      tieFormat: {
        winCriteria: { valueGoal: 2 },
        collectionDefinitions: [
          {
            collectionName: 'Singles',
            matchUpType: 'SINGLES',
            matchUpCount: 2,
            matchUpValue: 1,
            matchUpFormat: 'SET3-S:6/TB7',
          },
          {
            collectionName: 'Doubles',
            matchUpType: 'DOUBLES',
            matchUpCount: 1,
            matchUpValue: 1,
            matchUpFormat: 'SET3-S:6/TB7',
          },
        ],
      },
    },
  ],
  setState: true,
});

const { matchUps = [] } = tournamentEngine.allTournamentMatchUps();
const dual = matchUps.find((matchUp) => matchUp.matchUpType === 'TEAM');
const lines = dual?.tieMatchUps ?? [];
assert.equal(lines.length, 3);

// fill every line from the players each side's team offers: one per singles side, two per doubles side
for (const line of lines) {
  for (const sideNumber of [1, 2]) {
    for (let seat = 0; seat < (line.matchUpType === 'DOUBLES' ? 2 : 1); seat++) {
      const { validActions = [] } = tournamentEngine.matchUpActions({ drawId, matchUpId: line.matchUpId, sideNumber });
      const assign = validActions.find((action) => action.type === 'ASSIGN');
      const participantId = (assign?.availableParticipantIds as string[] | undefined)?.[0];
      assert.ok(assign?.method && participantId);
      const placed = tournamentEngine.executionQueue([
        { method: assign.method, params: { ...assign.payload, participantId } },
      ]);
      assert.ok(placed.success);
    }
  }
}

// two singles wins reach the valueGoal of 2: the dual is decided by its lines
for (const line of lines.filter((line) => line.matchUpType === 'SINGLES')) {
  const result = tournamentEngine.setMatchUpStatus({
    outcome: { score: { sets: tools.scoring.parseScoreString('6-3 6-4') }, winningSide: 1 },
    matchUpId: line.matchUpId,
    drawId,
  });
  assert.ok(result.success);
}

const { matchUp: decided } = tournamentEngine.findMatchUp({ matchUpId: dual?.matchUpId ?? '' });
assert.equal(decided?.winningSide, 1);
assert.equal(decided?.score?.scoreStringSide1, '2-0');
```

A line is scored, walked over or defaulted with `setMatchUpStatus` exactly like any matchUp; it needs its players
first (`MISSING_ASSIGNMENTS` otherwise). An exit on a line counts toward the dual like any other result. To enter a
dual's result without its lines, see
[Manual team results](https://courthive.github.io/competition-factory/docs/concepts/manual-team-results).

## Further reading

- [setMatchUpStatus reference](https://courthive.github.io/competition-factory/docs/governors/matchup-governor#setmatchupstatus)
- [matchUpActions policy and every action](https://courthive.github.io/competition-factory/docs/policies/matchUpActions)
- [Outcome pipeline](https://courthive.github.io/competition-factory/docs/concepts/outcome-pipeline)
- [Exit propagation](https://courthive.github.io/competition-factory/docs/concepts/exit-propagation)
- [tieFormat](https://courthive.github.io/competition-factory/docs/concepts/tieFormat) and [lineUps](https://courthive.github.io/competition-factory/docs/concepts/lineUp)

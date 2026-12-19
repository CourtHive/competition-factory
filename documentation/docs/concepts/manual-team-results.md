---
title: Manual TEAM results
---

A TEAM matchUp can have a manually chosen score and winner while its individual `tieMatchUps` continue
to be scored. Use `disableAutoCalc: true` on the parent TEAM mutation to preserve that result through
subsequent line scoring, score corrections and clearing a line result.

<!-- docs-fences:setup -->

```ts
const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [{ drawSize: 4, eventType: 'TEAM' }],
  setState: true,
});
const {
  matchUps: [teamMatchUp],
} = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: ['TEAM'], roundNumbers: [1] } });
const matchUpId = teamMatchUp.matchUpId; // parent TEAM matchUp

const result = tournamentEngine.setMatchUpStatus({
  drawId,
  matchUpId,
  disableAutoCalc: true, // beside outcome
  outcome: {
    winningSide: 2,
    score: {
      sets: [{ setNumber: 1, side1Score: 2, side2Score: 2, winningSide: 2 }],
      // a winner on a level score records how it was decided
      overtime: { decidedIn: 'EXTERNAL', decidedBy: { method: 'COMPETITION_RULE', rule: 'fewer sets lost' } },
    },
  },
});
expect(result.success).toBe(true);
```

This can represent a competition awarding a level meeting to a team under its own rules. The caller
chooses `winningSide`; the engine does not invent the competition's tie-breaking decision. A winner on a
level score must record how it was decided: `score.overtime` with `decidedIn: 'EXTERNAL'` and `decidedBy`
(`method` one of `SHOOTOUT`, `COMPETITION_RULE`, `LOTS`, `OFFICIAL_DECISION`; optional `rule`, `note`).
Without it the call is refused with `INVALID_SCORE`, unless the lines themselves name that winner (see
[A level tie decided by tally](./tieFormat.mdx#a-level-tie-decided-by-tally)). A
score that is not level needs no such record, and score strings are derived by the factory. A
winner-only override is also supported by omitting `score`. A completed drawn result without a winner is a separate
case; it is not established by this example.

Apply later line results through their ordinary mutations. Do not reassert the parent winner after
each line edit: manual mode already protects it. A line is written as it is under any other dual: given a
winner and no `matchUpStatus`, it is `COMPLETED`, and a status the call names (`RETIRED`, `IN_PROGRESS`)
is kept. The line's result does not change the parent's. The public `setMatchUpStatus` path preserves the
override when clearing a child result with `TO_BE_PLAYED` and an empty score. This describes clearing a
line's match result, rather than every point-history undo operation or bulk reset API.

## Returning to automatic scoring

```ts
tournamentEngine.enableTieAutoCalc({ drawId, matchUpId });
```

This explicitly resumes calculation from the current lines. It may change or remove the parent winner;
normal progression checks still apply, including restrictions when dependent matchUps are active.
When no line holds a result, the parent returns to `TO_BE_PLAYED` with no score at all, as a parent never scored
holds none: neither a `0-0` tally nor the score entered by hand is kept. A parent with a decided line takes its tally.
`setMatchUpStatus({ drawId, matchUpId, enableAutoCalc: true })` is also an explicit resume request.
Passing `disableAutoCalc: false` does not replace these operations.

Clearing a score and resuming automatic calculation are distinct actions. In particular, do not rely
on clearing the parent score through `setMatchUpStatus` to remove manual mode. Read back the result
and handle errors before updating the UI.

Clearing the parent itself (`setMatchUpStatus` with `matchUpStatus: TO_BE_PLAYED`, no winner and no score) clears its
lines too, as it does under automatic scoring: every line's score, winner and result status goes with the parent's
result, in the same write. The parent stays in manual mode.

A line's result is won by a team. A line given a `winningSide` that names a side of the parent holding no team (its
opponent not yet arrived, or gone) is refused with `ERR_MISSING_ASSIGNMENTS`, and nothing is written. And when a team
leaves the parent (a source result cleared or changed takes it back out) and leaves that side with no team, every line
holding a result is cleared with it, as the parent's own clear clears them, whether or not the parent is scored by hand.

## Diagnostics and consumers

`getDualIssues` returns `MANUAL_SCORE` while automatic scoring is disabled. It can also return
`MANUAL_SCORE_DIVERGES` when the entered team score differs from the lines' computed score. These
explain the override; divergence does not require rewriting the manual winner after a line mutation.

TMX's scorecard **Override** sends the parent mutation above, and **Restore** sends `enableTieAutoCalc`.
The courthive-components header editor provides callbacks for this flow. A consuming application must
persist those callbacks through its mutation queue and refresh from factory state.

For a whole competition that publishes team results without line detail, use
[`scoreSource: REPORTED`](./tieFormat.mdx#score-source--derived-vs-reported) on the tieFormat instead.

Related: [matchUp governor](../governors/matchup-governor.md), [tieMatchUps](./tieMatchUp.mdx),
[tieFormat](./tieFormat.mdx).

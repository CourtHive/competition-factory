import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { COMPLETED, DOUBLE_DEFAULT, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'drawn-dual';

function won(winningSide: 1 | 2): MatchUpOutcome {
  const [side1Score, side2Score] = winningSide === 1 ? [12, 8] : [8, 12];
  return {
    score: { sets: [{ setNumber: 1, side1Score, side2Score, winningSide }] },
    matchUpStatus: COMPLETED,
    winningSide,
  };
}

/** Enter results on the lines of one dual in a group, and read what its teams' standings hold. */
function standings(entries: [line: number, outcome: MatchUpOutcome][]) {
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        tieFormat: {
          winCriteria: { valueGoal: 2 },
          collectionDefinitions: [
            {
              matchUpFormat: 'SET1-S:T10',
              collectionName: 'Singles',
              collectionId: 'singles',
              matchUpType: SINGLES,
              matchUpCount: 3,
              matchUpValue: 1,
            },
          ],
        },
        drawType: ROUND_ROBIN,
        eventType: TEAM,
        drawSize: 4,
        drawId,
      },
    ],
    nonRandom: 9,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const read = () =>
    defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps?.find((matchUp) => matchUp.tieMatchUps));
  const { tieMatchUps, drawPositions } = read();
  for (const [line, outcome] of entries) {
    const { matchUpId } = defined(tieMatchUps)[line];
    expect(engine.setMatchUpStatus({ matchUpId, outcome, drawId }).success).toBe(true);
  }
  const { matchUpStatus, winningSide } = read();
  const [group] = defined(engine.getEvent({ drawId }).drawDefinition?.structures?.[0].structures);
  const tallies = defined(group.positionAssignments)
    .filter(({ drawPosition }) => drawPositions?.includes(drawPosition))
    .map((assignment) => assignment.tally ?? assignment.extensions?.find(({ name }) => name === 'tally')?.value);
  return { matchUpStatus, winningSide, tallies };
}

// A line that had decided the dual becomes a double exit. One line each is left, so the teams have drawn.
it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'a dual left level by a %s is drawn in the standings, whatever was entered first',
  (matchUpStatus) => {
    const corrected = standings([
      [0, won(1)],
      [1, won(2)],
      [2, won(1)],
      [0, { matchUpStatus }],
    ]);
    expect(corrected).toMatchObject({ matchUpStatus: COMPLETED, winningSide: undefined });
    expect(corrected.tallies.map((tally) => tally.matchUpsDrawn)).toEqual([1, 1]);
    expect(corrected).toEqual(
      standings([
        [0, { matchUpStatus }],
        [1, won(2)],
        [2, won(1)],
      ]),
    );
  },
);

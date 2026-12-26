import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { COMPLETED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

/**
 * The total of all lines decides these duals. Two players defaulted after play keep the points they had played, so the
 * total can still decide the dual, and its winner stays where the win sent them.
 */
const drawId = 'defaulted-line';
const noScore = { scoreStringSide1: '', scoreStringSide2: '' };

const duals = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((matchUp) => matchUp.tieMatchUps);

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

it.each<[string, MatchUpOutcome, object, 1 | 2 | undefined]>([
  ['keeps its points', { matchUpStatus: DOUBLE_DEFAULT }, { status: COMPLETED, score: '32-28' }, 1],
  ['loses them', { matchUpStatus: DOUBLE_DEFAULT, score: noScore }, { status: IN_PROGRESS, score: '20-20' }, undefined],
  ['was never played', { matchUpStatus: DOUBLE_WALKOVER }, { status: IN_PROGRESS, score: '20-20' }, undefined],
])('a line that %s decides whether its dual still has a winner', (_name, outcome, expected, winningSide) => {
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        tieFormat: {
          winCriteria: { aggregateValue: true },
          collectionDefinitions: [
            {
              matchUpFormat: 'SET1-S:T10',
              collectionName: 'Singles',
              collectionId: 'singles',
              matchUpType: SINGLES,
              matchUpCount: 3,
              scoreValue: 1,
            },
          ],
        },
        drawType: SINGLE_ELIMINATION,
        eventType: TEAM,
        drawSize: 4,
        drawId,
      },
    ],
    nonRandom: 9,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const [dual] = duals();
  const lines = defined(dual.tieMatchUps).map(({ matchUpId }) => matchUpId);
  [
    [12, 8],
    [8, 12],
    [12, 8],
  ].forEach(([side1Score, side2Score], index) => {
    const winner = side1Score > side2Score ? 1 : 2;
    const sets = [{ setNumber: 1, side1Score, side2Score, winningSide: winner }];
    enter(lines[index], { matchUpStatus: COMPLETED, winningSide: winner, score: { sets } });
  });
  const team = dual.sides?.[0].participantId;
  const next = () => duals().find(({ matchUpId }) => matchUpId === dual.winnerMatchUpId)?.sides;
  expect(next()?.some((side) => side.participantId === team)).toBe(true);

  enter(lines[0], outcome);
  const [after] = duals();
  expect({ status: after.matchUpStatus, score: after.score?.scoreStringSide1 }).toEqual(expected);
  expect(after.winningSide).toBe(winningSide);
  expect(!!next()?.some((side) => side.participantId === team)).toBe(!!winningSide);
  expect(engine.getDrawInconsistencies({ drawId }).inconsistencies).toEqual([]);
});

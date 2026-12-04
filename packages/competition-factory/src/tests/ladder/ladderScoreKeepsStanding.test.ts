import { getTournamentInconsistencies } from '@Query/tournaments/getTournamentInconsistencies';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { defined } from '@Tests/helpers/defined';
import { expect, test, describe } from 'vitest';

// constants
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { CLEAR_SCORE, SCORE } from '@Constants/matchUpActionConstants';
import { LADDER } from '@Constants/drawDefinitionConstants';

const ISO = (d: number) => `2026-03-0${d}T10:00:00.000Z`;

/** A four-rung RANK ladder with an accepted challenge of #1 by #2 */
function acceptedChallenge() {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: LADDER, drawSize: 4 }],
  });
  tournamentEngine.setState(tournamentRecord);
  for (const { participantId } of defined(tournamentRecord.participants).slice(0, 4))
    expect(tournamentEngine.addLadderParticipant({ participantId, addedAt: ISO(1), drawId }).success).toEqual(true);

  const standing: any[] = tournamentEngine.getLadderStanding({ drawId });
  const [defender, challenger] = standing.map(({ participantId }) => participantId);
  const issued: any = tournamentEngine.issueChallenge({
    challengerParticipantId: challenger,
    defenderParticipantId: defender,
    issuedAt: ISO(1),
    drawId,
  });
  expect(issued.success).toEqual(true);
  const { matchUpId } = issued;
  expect(tournamentEngine.acceptChallenge({ matchUpId, respondedAt: ISO(2), drawId }).success).toEqual(true);
  return { drawId, matchUpId, challenger, defender };
}

const structureOf = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
const standingOf = (drawId: string) => JSON.stringify(structureOf(drawId).positionAssignments);
const matchUpOf = (drawId: string, matchUpId: string) =>
  tournamentEngine.findMatchUp({ drawId, matchUpId, inContext: false }).matchUp;

/**
 * The draw as the round trip must give it back. Set aside: the clocks and audit trail a write stamps, and the empty
 * `score` a clear leaves on any matchUp, whatever its draw type
 */
const comparable = (drawId: string) => {
  const drawDefinition = structuredClone(tournamentEngine.getEvent({ drawId }).drawDefinition);
  delete drawDefinition.updatedAt;
  delete drawDefinition.factory;
  for (const structure of drawDefinition.structures) {
    delete structure.updatedAt;
    for (const matchUp of structure.matchUps ?? []) {
      delete matchUp.updatedAt;
      delete matchUp.timeItems;
      if (matchUp.score && !Object.keys(matchUp.score).length) delete matchUp.score;
    }
  }
  return drawDefinition;
};

const expectClean = (drawId: string) => {
  const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;
  const { inconsistencies = [] } = getTournamentInconsistencies({ tournamentRecord }) as any;
  expect(inconsistencies).toEqual([]);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  expect(getInvariantViolations({ matchUps, drawDefinition })).toEqual([]);
};

describe('scoring a LADDER challenge leaves the standing where it is', () => {
  test('setMatchUpStatus: a score, then a clear, never touch positionAssignments', () => {
    const { drawId, matchUpId } = acceptedChallenge();
    const before = standingOf(drawId);
    const record = comparable(drawId);
    expect(JSON.parse(before).map(({ drawPosition }) => drawPosition)).toEqual([1, 2, 3, 4]);

    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide: 2 });
    let result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
    expect(result.success).toEqual(true);
    expect(matchUpOf(drawId, matchUpId).matchUpStatus).toEqual(COMPLETED);
    expect(standingOf(drawId)).toEqual(before);
    expectClean(drawId);

    result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } },
      matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(standingOf(drawId)).toEqual(before);
    expect(comparable(drawId)).toEqual(record);
    expectClean(drawId);
  });

  test('the offered SCORE and CLEAR_SCORE payloads: the same', () => {
    const { drawId, matchUpId } = acceptedChallenge();
    const before = standingOf(drawId);
    const record = comparable(drawId);

    const offered = tournamentEngine.matchUpActions({ drawId, matchUpId }).validActions;
    const score = offered.find(({ type }) => type === SCORE);
    expect(score).toBeDefined();
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide: 1 });
    let result: any = tournamentEngine[score.method]({ ...score.payload, outcome });
    expect(result.success).toEqual(true);
    expect(standingOf(drawId)).toEqual(before);
    expectClean(drawId);

    const clear = tournamentEngine
      .matchUpActions({ drawId, matchUpId })
      .validActions.find(({ type }) => type === CLEAR_SCORE);
    expect(clear).toBeDefined();
    result = tournamentEngine[clear.method](clear.payload);
    expect(result.success).toEqual(true);
    expect(standingOf(drawId)).toEqual(before);
    expect(comparable(drawId)).toEqual(record);
    expectClean(drawId);
  });

  test('the confirm path is unchanged: confirming completes the matchUp and leaves the standing to movement', () => {
    const { drawId, matchUpId, challenger, defender } = acceptedChallenge();
    const before = standingOf(drawId);

    let result: any = tournamentEngine.submitResult({
      outcome: { winningSide: 1 },
      participantId: challenger,
      submittedAt: ISO(4),
      matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(standingOf(drawId)).toEqual(before);

    result = tournamentEngine.confirmResult({ participantId: defender, confirmedAt: ISO(5), matchUpId, drawId });
    expect(result.success).toEqual(true);
    expect(matchUpOf(drawId, matchUpId).matchUpStatus).toEqual(COMPLETED);
    expect(standingOf(drawId)).toEqual(before);
    expectClean(drawId);

    // movement is where the standing changes
    result = tournamentEngine.applyLadderMovement({ drawId, matchUpId, appliedAt: ISO(6), trigger: 'RESULT' });
    expect(result.success).toEqual(true);
    const [first, second] = tournamentEngine.getLadderStanding({ drawId }).map(({ participantId }) => participantId);
    expect([first, second]).toEqual([challenger, defender]);
    expectClean(drawId);
  });
});

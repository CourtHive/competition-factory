import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { checkDoUndoIdentity } from '@Tests/testHarness/exitPropagation/properties';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_R16,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
  COMPASS,
  OLYMPIC,
  PLAYOFF,
} from '@Constants/drawDefinitionConstants';

/**
 * A MAIN-DRAW BYE REPLACED BESIDE A DOUBLE BYE IN ITS LOSER TARGET LEAVES THE DRAW AS GENERATION WOULD.
 *
 * Eight seats and five participants put BYEs at seats 2, 4 and 7, so `Main|1|1` and `Main|1|2` each send a BYE to the
 * same first-round loser matchUp: a double BYE, one of whose BYEs stands in the next round. Replacing the BYE at seat 2
 * (an alternate, or a participant assigned over it) takes its loser seat's BYE back. What is left is an empty seat
 * beside the other BYE, and generation of that occupancy puts the empty seat in the next round.
 *
 * Found by randomized testing: the removal took the advanced BYE out of the next round and left the empty seat where it
 * was, so the next result's settle carried it, and a do/undo of an unrelated matchUp changed the draw
 * (`Consolation|2|1` [2, -] became [2, 4]).
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const drawId = 'replaced-bye';

const outcome = {
  matchUpStatus: COMPLETED,
  winningSide: 1,
  score: {
    scoreStringSide1: '6-1 6-1',
    scoreStringSide2: '1-6 1-6',
    sets: [
      { setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 },
      { setNumber: 2, side1Score: 6, side2Score: 1, winningSide: 1 },
    ],
  },
};

const drawTypes = [
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_R16,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
  COMPASS,
  OLYMPIC,
  PLAYOFF,
];

function freshDraw(drawType: string) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize: 8, participantsCount: 5, alternatesCount: 2, drawId }],
    participantsProfile: { participantsCount: 10 },
    setState: true,
    nonRandom: 1,
  });
  const mainStructure = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
  const byes = mainStructure.positionAssignments.filter((assignment: any) => assignment.bye);
  expect(byes.map((assignment: any) => assignment.drawPosition)).toEqual([2, 4, 7]);
  return mainStructure.structureId;
}

function validAction(structureId: string, drawPosition: number, type: string) {
  const { validActions } = tournamentEngine.positionActions({ drawId, structureId, drawPosition });
  const action = validActions.find((candidate: any) => candidate.type === type);
  expect(action).toBeDefined();
  return action;
}

const participantAt = (drawPosition: number) =>
  tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures[0].positionAssignments.find(
      (assignment: any) => assignment.drawPosition === drawPosition,
    ).participantId;

/** the participant at `drawPosition` becomes a BYE, and is left unplaced */
function byeAt(structureId: string, drawPosition: number) {
  const participantId = participantAt(drawPosition);
  const byed = tournamentEngine.removeDrawPositionAssignment({
    replaceWithBye: true,
    structureId,
    drawPosition,
    drawId,
  });
  expect(byed.success).toEqual(true);
  return participantId;
}

/** an alternate takes the BYE's seat */
function replaceWithAlternate(structureId: string, drawPosition: number) {
  const action = validAction(structureId, drawPosition, 'ALTERNATE');
  const alternateParticipantId = action.availableAlternatesParticipantIds[0];
  return tournamentEngine[action.method]({ ...action.payload, alternateParticipantId });
}

/** an unplaced participant is assigned over the BYE */
function replaceByAssignment(structureId: string, drawPosition: number, participantId: string) {
  const action = validAction(structureId, drawPosition, 'ASSIGN');
  expect(action.availableParticipantIds).toContain(participantId);
  return tournamentEngine[action.method]({ ...action.payload, participantId });
}

function issues(): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  return [
    ...(tournamentEngine.getStructureInconsistencies({ drawId }).inconsistencies ?? []).map((v: any) => v.issueType),
    ...(tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).map((v: any) => v.issueType),
    ...getInvariantViolations({ matchUps, drawDefinition }).map((v: any) => v.rule),
  ];
}

/** every empty seat beside a BYE is in the matchUp its own matchUp feeds, as generation places it */
function emptySeatsLeftBehind(): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  const byId = new Map(matchUps.map((matchUp: any) => [matchUp.matchUpId, matchUp]));
  const behind: string[] = [];
  for (const structure of drawDefinition.structures) {
    const assignmentAt = (drawPosition: number) =>
      structure.positionAssignments?.find((assignment: any) => assignment.drawPosition === drawPosition);
    const isEmpty = (drawPosition: number) => {
      const assignment = assignmentAt(drawPosition);
      return !!assignment && !assignment.bye && !assignment.participantId && !assignment.qualifier;
    };
    for (const matchUp of matchUps.filter((candidate: any) => candidate.structureId === structure.structureId)) {
      const [first, second] = matchUp.drawPositions ?? [];
      if (!first || !second || matchUp.winningSide) continue;
      const seat =
        (isEmpty(first) && assignmentAt(second)?.bye && first) ||
        (isEmpty(second) && assignmentAt(first)?.bye && second);
      const winnerMatchUp: any = matchUp.winnerMatchUpId && byId.get(matchUp.winnerMatchUpId);
      if (!seat || winnerMatchUp?.structureId !== structure.structureId) continue;
      if (!winnerMatchUp.drawPositions?.includes(seat))
        behind.push(`${structure.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition} dp ${seat}`);
    }
  }
  return behind;
}

/** a main-draw matchUp the replacement did not touch: scored and cleared, it must leave the draw as it was */
function doUndoElsewhere(structureId: string, replacedSeat: number) {
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  const target = matchUps.find(
    (matchUp: any) =>
      matchUp.structureId === structureId &&
      matchUp.matchUpStatus === TO_BE_PLAYED &&
      !matchUp.drawPositions.includes(replacedSeat) &&
      matchUp.sides?.every((side: any) => side.participantId),
  );
  expect(target).toBeDefined();
  expect(checkDoUndoIdentity({ drawId, matchUpId: target.matchUpId, outcome } as any)).toEqual([]);
  expect(issues()).toEqual([]);
}

const cases = drawTypes.flatMap((drawType) => ['ALTERNATE', 'ASSIGN'].map((route) => ({ drawType, route })));

describe('a main-draw BYE replaced beside a double BYE in its loser target', () => {
  it.each(cases)(
    '$drawType by $route: the emptied loser seat goes on, and a do/undo is an identity',
    ({ drawType, route }) => {
      const structureId = freshDraw(drawType);
      expect(emptySeatsLeftBehind()).toEqual([]);

      // seat 5's participant is the one assigned over the BYE at seat 2
      const unplaced = route === 'ASSIGN' ? byeAt(structureId, 5) : undefined;
      const replaced =
        route === 'ALTERNATE' ? replaceWithAlternate(structureId, 2) : replaceByAssignment(structureId, 2, unplaced);
      expect(replaced.success).toEqual(true);
      expect(emptySeatsLeftBehind()).toEqual([]);
      expect(issues()).toEqual([]);

      doUndoElsewhere(structureId, 2);
    },
  );

  /**
   * With seat 1 a BYE too, `Main|1|1` is a double BYE, and the loser seat it feeds a round on is a BYE. Replacing the
   * BYE at seat 4 empties a loser seat that already stood in round 2 beside that BYE: generation puts it in round 3.
   * Found by randomized testing (`Consolation|3|1` [-] became [4, -] across a do/undo).
   */
  it.each(cases)('$drawType by $route: the emptied seat goes on past a second BYE', ({ drawType, route }) => {
    const structureId = freshDraw(drawType);
    const unplaced = byeAt(structureId, 1);
    expect(emptySeatsLeftBehind()).toEqual([]);

    const replaced =
      route === 'ALTERNATE' ? replaceWithAlternate(structureId, 4) : replaceByAssignment(structureId, 4, unplaced);
    expect(replaced.success).toEqual(true);
    expect(emptySeatsLeftBehind()).toEqual([]);
    expect(issues()).toEqual([]);

    doUndoElsewhere(structureId, 4);
  });
});

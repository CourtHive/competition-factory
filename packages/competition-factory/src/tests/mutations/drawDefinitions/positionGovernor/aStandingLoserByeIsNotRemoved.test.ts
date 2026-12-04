import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { checkDoUndoIdentity } from '@Tests/testHarness/exitPropagation/properties';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { CONTRADICTORY_POSITION_ACTION, DRAW_POSITION_ACTIVE } from '@Constants/errorConditionConstants';
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A LOSER SEAT'S BYE IS NOT REMOVED WHILE THE MATCHUP FEEDING IT SENDS NOBODY.
 *
 * In a COMPASS draw of 16 with 13 participants, every BYE outside East stands on a loser seat whose feeder holds a BYE
 * (or holds one further back), so nobody will ever arrive there. Found by randomized testing: with every matchUp
 * completed, `removeDrawPositionAssignment` of a BYE in South was accepted and left an empty seat that its opponent
 * waited on for good (STALLED_POSITION). `positionActions` does not offer REMOVE there, and a direct call is refused
 * with CONTRADICTORY_POSITION_ACTION, writing nothing.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const drawId = 'compass';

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

function generate(completeAllMatchUps: boolean) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: COMPASS, drawSize: 16, participantsCount: 13, drawId }],
    completeAllMatchUps,
    setState: true,
    nonRandom: 1,
  });
}

const drawDefinition = () => tournamentEngine.getEvent({ drawId }).drawDefinition;

/** each BYE seat outside the main structure */
function loserByeSeats() {
  return drawDefinition()
    .structures.filter((structure: any) => structure.stage !== 'MAIN' || structure.stageSequence !== 1)
    .flatMap((structure: any) =>
      (structure.positionAssignments ?? [])
        .filter((assignment: any) => assignment.bye)
        .map((assignment: any) => ({
          structureName: structure.structureName,
          structureId: structure.structureId,
          drawPosition: assignment.drawPosition,
        })),
    );
}

function issues(): string[] {
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  return [
    ...(tournamentEngine.getStructureInconsistencies({ drawId }).inconsistencies ?? []).map((v: any) => v.issueType),
    ...(tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).map((v: any) => v.issueType),
    ...getInvariantViolations({ matchUps, drawDefinition: drawDefinition() }).map((v: any) => v.rule),
  ];
}

describe('COMPASS 16/13: a BYE on a loser seat whose feeder sends nobody', () => {
  it.each([
    { label: 'every matchUp completed', completeAllMatchUps: true },
    { label: 'nothing played', completeAllMatchUps: false },
  ])('is not offered for removal and a direct removal is refused ($label)', ({ completeAllMatchUps }) => {
    generate(completeAllMatchUps);
    const seats = loserByeSeats();
    expect(seats.map(({ structureName }) => structureName)).toEqual(
      expect.arrayContaining(['West', 'South', 'Southeast']),
    );

    const standing: string[] = [];
    for (const { structureName, structureId, drawPosition } of seats) {
      generate(completeAllMatchUps);
      expect(issues()).toEqual([]);
      const { validActions } = tournamentEngine.positionActions({ drawId, structureId, drawPosition });
      expect(validActions.map((action: any) => action.type)).not.toContain('REMOVE');

      const before = JSON.stringify(drawDefinition());
      const result = tournamentEngine.removeDrawPositionAssignment({ drawId, structureId, drawPosition });
      // a BYE whose opponent has since played on from it is refused first as held (`heldByeSeatRefusal`)
      if (result.error === DRAW_POSITION_ACTIVE) {
        expect(completeAllMatchUps).toEqual(true);
      } else {
        expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
        expect(result.context?.standingBye).toEqual({ structureId, drawPosition });
        standing.push(`${structureName} ${drawPosition}`);
      }
      expect(JSON.stringify(drawDefinition())).toEqual(before);
      expect(issues()).toEqual([]);
    }
    // South's BYEs face no later result, so they are refused for the BYE standing, whatever was played
    expect(standing).toEqual(expect.arrayContaining(['South 1', 'South 2', 'South 4']));
  });

  it('leaves a do/undo elsewhere an identity after the refusal', () => {
    generate(false);
    const [{ structureId, drawPosition }] = loserByeSeats().filter(({ structureName }) => structureName === 'South');
    const result = tournamentEngine.removeDrawPositionAssignment({ drawId, structureId, drawPosition });
    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);

    const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
    const target = matchUps.find(
      (matchUp: any) =>
        matchUp.matchUpStatus === TO_BE_PLAYED &&
        matchUp.roundNumber === 1 &&
        matchUp.sides?.every((side: any) => side.participantId),
    );
    expect(target).toBeDefined();
    expect(checkDoUndoIdentity({ drawId, matchUpId: target.matchUpId, outcome } as any)).toEqual([]);
    expect(issues()).toEqual([]);
  });
});

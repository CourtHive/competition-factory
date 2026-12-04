import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { checkDoUndoIdentity } from '@Tests/testHarness/exitPropagation/properties';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { BYE, COMPLETED, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * A BYE PLACED BESIDE A WAITING EXIT CARRIES IT ON — found by randomized testing.
 *
 * A WALKOVER or DEFAULTED recorded against a participant whose opponent has not arrived waits for the opponent. When a
 * position action then fills the empty feeder with BYEs, the waiting matchUp becomes a BYE and the participant who
 * exited advances past it. The exit should travel with them ("A carry comes home with its carrier"), but the placement
 * left the next round TO_BE_PLAYED; the exit arrived there only when an unrelated result later settled the draw, so
 * scoring and clearing a first-round matchUp elsewhere did not return the draw to where it was.
 */

const score = (winningSide: number) => ({
  matchUpStatus: COMPLETED,
  winningSide,
  score: {
    scoreStringSide1: '6-1 6-1',
    scoreStringSide2: '1-6 1-6',
    sets: [
      { setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 },
      { setNumber: 2, side1Score: 6, side2Score: 1, winningSide: 1 },
    ],
  },
});

describe('a BYE placed beside a waiting exit', () => {
  for (const exitStatus of [WALKOVER, DEFAULTED])
    for (const how of ['replaceWithBye', 'assignDrawPositionBye'])
      it(`carries a ${exitStatus} on (${how})`, () => {
        const {
          drawIds: [drawId],
        } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true, nonRandom: 1 });
        const drawDefinitionOf = (): any => tournamentEngine.getEvent({ drawId }).drawDefinition;
        const structureId = drawDefinitionOf().structures[0].structureId;
        const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
        const at = (roundNumber: number, roundPosition: number) =>
          matchUps().find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition);

        // R2.2 holds the winner of R1.4; it exits there before R1.3 is decided
        let result: any = tournamentEngine.setMatchUpStatus({
          drawId,
          matchUpId: at(1, 4).matchUpId,
          outcome: score(1),
        });
        expect(result.success).toEqual(true);
        const lone = at(2, 2).sides.find((side: any) => side.participantId);
        result = tournamentEngine.setMatchUpStatus({
          outcome: { matchUpStatus: exitStatus, winningSide: 3 - lone.sideNumber },
          matchUpId: at(2, 2).matchUpId,
          drawId,
        });
        expect(result.success).toEqual(true);
        expect(at(2, 2).winningSide).toBeUndefined();

        // R1.3 becomes a double BYE
        result = tournamentEngine.removeDrawPositionAssignment({ drawId, structureId, drawPosition: 5 });
        expect(result.success).toEqual(true);
        result = tournamentEngine.removeDrawPositionAssignment({
          replaceWithBye: true,
          drawPosition: 6,
          structureId,
          drawId,
        });
        expect(result.success).toEqual(true);
        result =
          how === 'replaceWithBye'
            ? tournamentEngine.removeDrawPositionAssignment({
                drawId,
                structureId,
                drawPosition: 5,
                replaceWithBye: true,
              })
            : tournamentEngine.assignDrawPositionBye({ drawId, structureId, drawPosition: 5 });
        expect(result.success).toEqual(true);

        // the exiter crossed R2.2 and the exit went with them
        expect(at(2, 2).matchUpStatus).toEqual(BYE);
        const next = at(3, 1);
        expect(next.matchUpStatus).toEqual(exitStatus);
        expect(next.matchUpStatus).not.toEqual(TO_BE_PLAYED);
        const carrier = next.sides.find((side: any) => side.participantId === lone.participantId);
        expect(carrier?.participantId).toEqual(lone.participantId);

        // scoring and clearing an unrelated matchUp returns the draw to where it was
        expect(checkDoUndoIdentity({ drawId, matchUpId: at(1, 1).matchUpId, outcome: score(1) } as any)).toEqual([]);

        const drawDefinition = drawDefinitionOf();
        const { inconsistencies = [] } = getDrawInconsistencies({ drawDefinition, drawId }) as any;
        expect(inconsistencies).toEqual([]);
        expect(getInvariantViolations({ matchUps: matchUps(), drawDefinition })).toEqual([]);
      });

  for (const how of ['replaceWithBye', 'assignDrawPositionBye'])
    it(`refused (${how}), leaves the record as it was`, () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true, nonRandom: 1 });
      const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
      const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
      const at = (roundNumber: number, roundPosition: number) =>
        matchUps().find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition);
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: at(1, 4).matchUpId, outcome: score(1) });
      const lone = at(2, 2).sides.find((side: any) => side.participantId);
      tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: WALKOVER, winningSide: 3 - lone.sideNumber },
        matchUpId: at(2, 2).matchUpId,
        drawId,
      });

      // a seat whose matchUp has a result cannot take a BYE
      const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      const result: any =
        how === 'replaceWithBye'
          ? tournamentEngine.removeDrawPositionAssignment({
              drawId,
              structureId,
              drawPosition: 7,
              replaceWithBye: true,
            })
          : tournamentEngine.assignDrawPositionBye({ drawId, structureId, drawPosition: 7 });
      expect(result.error).toBeDefined();
      expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
    });
});

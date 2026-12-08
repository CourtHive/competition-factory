import tournamentEngine from '@Engines/syncEngine';
import { expect } from 'vitest';

// constants
import type { MatchUp, Participant, PositionAssignment } from '@Types/tournamentTypes';
import { DOUBLES_MATCHUP, SINGLES_MATCHUP } from '@Constants/matchUpTypes';
import type { HydratedSide } from '@Types/hydrated';

export function assignIndividualParticipants(params) {
  const { doublesMatchUpCount, singlesMatchUpCount, teamParticipants, drawDefinition, teamMatchUps } = params;
  const { positionAssignments } = drawDefinition.structures[0];
  const { drawId } = drawDefinition;

  // a team without a position in the draw stands on no side, and a side without a drawPosition holds no team
  const teamAtDrawPosition = (drawPosition?: number) =>
    drawPosition === undefined
      ? undefined
      : teamParticipants.find((teamParticipant: Participant) => {
          const assignment = positionAssignments.find(
            (assignment: PositionAssignment) => assignment.participantId === teamParticipant.participantId,
          );
          return assignment?.drawPosition === drawPosition;
        });
  const assignSinglesParticipants = (singlesMatchUp, i: number) => {
    const tieMatchUpId = singlesMatchUp.matchUpId;
    singlesMatchUp.sides.forEach((side: HydratedSide) => {
      const { drawPosition } = side;

      const teamParticipant = teamAtDrawPosition(drawPosition);
      if (teamParticipant) {
        const individualParticipantId = teamParticipant.individualParticipantIds[i];
        const result = tournamentEngine.assignTieMatchUpParticipantId({
          participantId: individualParticipantId,
          tieMatchUpId,
          drawId,
        });
        expect(result.success).toEqual(true);
      }
    });
  };

  const assignDoublesParticipants = (doublesMatchUp, i: number) => {
    const tieMatchUpId = doublesMatchUp.matchUpId;
    doublesMatchUp.sides.forEach((side: HydratedSide) => {
      const { drawPosition } = side;
      const teamParticipant = teamAtDrawPosition(drawPosition);
      if (teamParticipant) {
        const individualParticipantIds = teamParticipant.individualParticipantIds.slice(i * 2, i * 2 + 2);
        individualParticipantIds.forEach((individualParticipantId: string) => {
          const result = tournamentEngine.assignTieMatchUpParticipantId({
            participantId: individualParticipantId,
            tieMatchUpId,
            drawId,
          });
          expect(result.success).toEqual(true);
        });
      }
    });
  };

  // a team match without tie lines has nothing to assign
  const assignParticipants = (dualMatchUp) => {
    const tieMatchUps = dualMatchUp.tieMatchUps ?? [];
    // assign team participants to singles matchUps
    const singlesMatchUps = tieMatchUps.filter(({ matchUpType }: MatchUp) => matchUpType === SINGLES_MATCHUP);
    singlesMatchUps.slice(0, singlesMatchUpCount ?? singlesMatchUps.length).forEach(assignSinglesParticipants);

    // assign team participants to doubles matchUps
    const doublesMatchUps = tieMatchUps.filter(({ matchUpType }: MatchUp) => matchUpType === DOUBLES_MATCHUP);
    doublesMatchUps.slice(0, doublesMatchUpCount ?? doublesMatchUps.length).forEach(assignDoublesParticipants);
  };

  // assign individual participants to all first round East matchUps
  teamMatchUps.forEach(assignParticipants);
}

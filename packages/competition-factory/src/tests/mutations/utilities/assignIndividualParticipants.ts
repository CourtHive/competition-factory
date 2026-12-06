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

  // TODO(B10): An unassigned team in the roster causes either line lookup to throw while reading its draw position.
  const findAssignment = (participantId: string) => {
    return positionAssignments.find((assignment: PositionAssignment) => assignment.participantId === participantId);
  };
  const assignSinglesParticipants = (singlesMatchUp, i: number) => {
    const tieMatchUpId = singlesMatchUp.matchUpId;
    singlesMatchUp.sides.forEach((side: HydratedSide) => {
      const { drawPosition } = side;

      const teamParticipant = teamParticipants.find((teamParticipant: Participant) => {
        const assignment = findAssignment(teamParticipant.participantId);
        return assignment.drawPosition === drawPosition;
      });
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
      const teamParticipant = teamParticipants.find((teamParticipant: Participant) => {
        const assignment = findAssignment(teamParticipant.participantId);
        return assignment.drawPosition === drawPosition;
      });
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

  // TODO(B10): A team match without tie lines throws before the fixture can assign any participants.
  const assignParticipants = (dualMatchUp) => {
    // assign team participants to singlesG matchUps
    const singlesMatchUps = dualMatchUp.tieMatchUps.filter(
      ({ matchUpType }: MatchUp) => matchUpType === SINGLES_MATCHUP,
    );
    singlesMatchUps.slice(0, singlesMatchUpCount ?? singlesMatchUps.length).forEach(assignSinglesParticipants);

    // assign team participants to doubles matchUps
    const doublesMatchUps = dualMatchUp.tieMatchUps.filter(
      ({ matchUpType }: MatchUp) => matchUpType === DOUBLES_MATCHUP,
    );
    doublesMatchUps.slice(0, doublesMatchUpCount ?? doublesMatchUps.length).forEach(assignDoublesParticipants);
  };

  // assign individual participants to all first round East matchUps
  teamMatchUps.forEach(assignParticipants);
}

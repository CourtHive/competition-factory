import tournamentEngine from '@Engines/syncEngine';
import { expect } from 'vitest';

// constants
import type { Participant, PositionAssignment } from '@Types/tournamentTypes';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import { DOUBLES_MATCHUP, SINGLES_MATCHUP } from '@Constants/matchUpTypes';

// the fields read here: a hydrated tieMatchUp, a team participant, and the draw's first structure
type TieMatchUp = Pick<HydratedMatchUp, 'matchUpId'> & {
  /** compared with the matchUp type constants */
  matchUpType?: string;
  sides?: Pick<HydratedSide, 'drawPosition'>[];
};
type TeamParticipant = Pick<Participant, 'participantId' | 'individualParticipantIds'>;
type AssignIndividualParticipantsArgs = {
  drawDefinition: { drawId: string; structures?: { positionAssignments?: PositionAssignment[] }[] };
  teamParticipants: TeamParticipant[];
  teamMatchUps: { matchUpId?: string; tieMatchUps?: TieMatchUp[] }[];
  singlesMatchUpCount?: number;
  doublesMatchUpCount?: number;
};

export function assignIndividualParticipants(params: AssignIndividualParticipantsArgs) {
  const { doublesMatchUpCount, singlesMatchUpCount, teamParticipants, drawDefinition, teamMatchUps } = params;
  const positionAssignments = drawDefinition.structures?.[0]?.positionAssignments;
  if (!positionAssignments) throw new Error('the draw has no first structure with position assignments');
  const { drawId } = drawDefinition;
  const sidesOf = (tieMatchUp: TieMatchUp) => {
    if (!tieMatchUp.sides) throw new Error(`tieMatchUp ${tieMatchUp.matchUpId} has no sides`);
    return tieMatchUp.sides;
  };

  // a team without a position in the draw stands on no side, and a side without a drawPosition holds no team
  const teamAtDrawPosition = (drawPosition?: number) =>
    drawPosition === undefined
      ? undefined
      : teamParticipants.find((teamParticipant) => {
          const assignment = positionAssignments.find(
            (assignment) => assignment.participantId === teamParticipant.participantId,
          );
          return assignment?.drawPosition === drawPosition;
        });
  const assignSinglesParticipants = (singlesMatchUp: TieMatchUp, i: number) => {
    const tieMatchUpId = singlesMatchUp.matchUpId;
    sidesOf(singlesMatchUp).forEach((side) => {
      const { drawPosition } = side;

      const teamParticipant = teamAtDrawPosition(drawPosition);
      if (teamParticipant) {
        const individualParticipantId = teamParticipant.individualParticipantIds?.[i];
        const result = tournamentEngine.assignTieMatchUpParticipantId({
          participantId: individualParticipantId,
          tieMatchUpId,
          drawId,
        });
        expect(result.success).toEqual(true);
      }
    });
  };

  const assignDoublesParticipants = (doublesMatchUp: TieMatchUp, i: number) => {
    const tieMatchUpId = doublesMatchUp.matchUpId;
    sidesOf(doublesMatchUp).forEach((side) => {
      const { drawPosition } = side;
      const teamParticipant = teamAtDrawPosition(drawPosition);
      if (teamParticipant) {
        const individualParticipantIds = teamParticipant.individualParticipantIds?.slice(i * 2, i * 2 + 2) ?? [];
        individualParticipantIds.forEach((individualParticipantId) => {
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
  const assignParticipants = (dualMatchUp: AssignIndividualParticipantsArgs['teamMatchUps'][number]) => {
    const tieMatchUps = dualMatchUp.tieMatchUps ?? [];
    // assign team participants to singles matchUps
    const singlesMatchUps = tieMatchUps.filter(({ matchUpType }) => matchUpType === SINGLES_MATCHUP);
    singlesMatchUps.slice(0, singlesMatchUpCount ?? singlesMatchUps.length).forEach(assignSinglesParticipants);

    // assign team participants to doubles matchUps
    const doublesMatchUps = tieMatchUps.filter(({ matchUpType }) => matchUpType === DOUBLES_MATCHUP);
    doublesMatchUps.slice(0, doublesMatchUpCount ?? doublesMatchUps.length).forEach(assignDoublesParticipants);
  };

  // assign individual participants to all first round East matchUps
  teamMatchUps.forEach(assignParticipants);
}

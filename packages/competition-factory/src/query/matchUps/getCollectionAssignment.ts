import { getCollectionPositionAssignments } from '@Query/hierarchical/tieFormats/getCollectionPositionAssignments';
import { getCachedParticipantLookup, HydrationCache } from '@Query/matchUps/hydrationCache';
import { findPairedParticipant } from '@Query/participant/getPairedParticipant';
import { getTeamLineUp } from '@Query/drawDefinition/getTeamLineUp';
import { attributeFilter } from '@Tools/attributeFilter';

// constants and types
import { DrawDefinition, Participant, PositionAssignment, TeamCompetitor } from '@Types/tournamentTypes';
import { ParticipantMap, Substitution } from '@Types/factoryTypes';
import type { HydratedSide } from '@Types/hydrated';
import { DOUBLES } from '@Constants/matchUpTypes';

type GetDrawPositionCollectionAssignmentArgs = {
  positionAssignments: PositionAssignment[];
  tournamentParticipants?: Participant[];
  /** the read's cache: the pair and the team are then found in its lookup over `tournamentParticipants`, not by a scan */
  hydrationCache?: HydrationCache;
  /** `participant` template of a supplied participant privacy policy; undefined means no filtering. */
  participantTemplate?: any;
  participantMap?: ParticipantMap;
  drawDefinition?: DrawDefinition;
  collectionPosition?: number;
  drawPositions?: number[];
  collectionId: string;
  matchUpType?: string;
  unresolvedChoice?: boolean;
  sideLineUps?: any;
};

type TeamCollectionAssignment = {
  [key: string]: {
    substitutions: Substitution[];
    teamParticipant: Participant;
    participantId?: string;
  };
};

export function getCollectionAssignment({
  tournamentParticipants,
  positionAssignments,
  participantTemplate,
  collectionPosition,
  drawPositions = [],
  hydrationCache,
  participantMap,
  drawDefinition,
  collectionId,
  sideLineUps,
  matchUpType,
  unresolvedChoice,
}: GetDrawPositionCollectionAssignmentArgs): {
  drawPositionCollectionAssignment?: TeamCollectionAssignment;
  sideNumberCollectionAssignment?: TeamCollectionAssignment;
} {
  if (!collectionId || !collectionPosition || unresolvedChoice) return {};

  // `teamParticipant` lands on `sides[].teamParticipant` of every tie matchUp. Two of the three ways
  // it is resolved below reach straight into the RAW participant (`participantMap`, then a scan of
  // `tournamentParticipants`), so without this it carried `penalties`, `timeItems` and everything else
  // the policy denies — on the same hydrated matchUps whose `sides[].participant` was filtered
  // correctly beside it.
  const filterTeamParticipant = (teamParticipant: Partial<Participant> | false | undefined) =>
    participantTemplate && teamParticipant
      ? attributeFilter({ source: teamParticipant, template: participantTemplate })
      : teamParticipant;

  const getAssignment = ({
    attribute,
    lineUp,
    teamParticipant: rawTeamParticipant,
  }: {
    /** the key the assignment is filed under: a side number or a draw position */
    attribute?: number;
    lineUp?: TeamCompetitor[];
    teamParticipant?: Partial<Participant> | false;
  }) => {
    // an object's keys are strings: a side without a number is filed under 'undefined', as it always has been
    const key = String(attribute);
    const teamParticipant = filterTeamParticipant(rawTeamParticipant);
    const { assignedParticipantIds, substitutions } = getCollectionPositionAssignments({
      collectionPosition,
      collectionId,
      lineUp,
    });
    if (matchUpType === DOUBLES) {
      if (assignedParticipantIds?.length <= 2) {
        const pairedParticipantId = participantMap?.[assignedParticipantIds[0]]?.pairIdMap?.[assignedParticipantIds[1]];
        const pairedParticipant = pairedParticipantId && participantMap[pairedParticipantId]?.participant;
        const participant =
          pairedParticipant ||
          // resort to the participant list: the read's lookup over it when there is one, else a scan
          findPairedParticipant({
            participantLookup: getCachedParticipantLookup({ hydrationCache, tournamentParticipants }),
            participantIds: assignedParticipantIds,
            tournamentParticipants,
          }).participant;

        const participantId = participant?.participantId;
        return {
          [key]: { participantId, teamParticipant, substitutions },
        };
      } else if (assignedParticipantIds?.length > 2) {
        return { [key]: { teamParticipant, substitutions } };
      }
    } else {
      const participantId = assignedParticipantIds?.[0];
      if (!participantId && !teamParticipant) return undefined;

      return { [key]: { participantId, teamParticipant, substitutions } };
    }
    return undefined;
  };

  // the first participant with this id, or with none when the position is unassigned, as the scan answers
  const firstWithParticipantId = (teamParticipantId?: string) => {
    const participantLookup = getCachedParticipantLookup({ hydrationCache, tournamentParticipants });
    return participantLookup
      ? participantLookup.firstById.get(teamParticipantId)
      : tournamentParticipants?.find(({ participantId }) => participantId === teamParticipantId);
  };

  if (!drawPositions?.length) {
    const sideNumberCollectionAssignment =
      sideLineUps
        ?.map((side: HydratedSide) => {
          const { teamParticipant, sideNumber } = side;
          // the team as hydration builds it carries `participantId`
          const lineUp =
            side.lineUp ?? getTeamLineUp({ participantId: teamParticipant?.participantId, drawDefinition })?.lineUp;

          return getAssignment({ attribute: sideNumber, lineUp, teamParticipant });
        })
        .filter(Boolean) ?? [];
    return { sideNumberCollectionAssignment: Object.assign({}, ...sideNumberCollectionAssignment) };
  }

  const drawPositionCollectionAssignment: any =
    drawPositions
      ?.map((drawPosition) => {
        const teamParticipantId = positionAssignments.find(
          (assignment) => assignment.drawPosition === drawPosition,
        )?.participantId;

        const side = sideLineUps?.find((lineUp: HydratedSide) => lineUp?.drawPosition === drawPosition);

        const teamParticipant =
          side?.teamParticipant ||
          (teamParticipantId && participantMap?.[teamParticipantId]?.participant) ||
          firstWithParticipantId(teamParticipantId);

        const lineUp =
          side?.lineUp ||
          getTeamLineUp({
            participantId: teamParticipantId,
            drawDefinition,
          })?.lineUp;
        return getAssignment({ attribute: drawPosition, lineUp, teamParticipant });
      })
      .filter(Boolean) ?? [];

  return { drawPositionCollectionAssignment: Object.assign({}, ...drawPositionCollectionAssignment) };
}

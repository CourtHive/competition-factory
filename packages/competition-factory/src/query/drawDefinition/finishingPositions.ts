import { getParticipantIdMatchUps } from './participantIdMatchUps';
import { pushGlobalLog } from '@Functions/global/globalLog';

import { getDevContext } from '@Global/state/globalState';

// constants and types
import { getPositionAssignments } from '@Query/structure/getPositionAssignments';
import { MISSING_DRAW_DEFINITION, ErrorType } from '@Constants/errorConditionConstants';

// Extend MatchUp to include optional containerStructureId
import { CONTAINER, MAIN, PLAY_OFF } from '@Constants/drawDefinitionConstants';
import { BYE, COMPLETED } from '@Constants/matchUpStatusConstants';
import { getEventData } from '@Query/event/getEventData';
import type { DrawData, StructureData, StructureParticipantResult } from '@Types/viewTypes';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import type {
  DrawDefinition,
  DrawLink,
  Event,
  PositionAssignment,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';

type GetParticipantIdFinishingPositionsArgs = {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  byeAdvancements?: boolean;
  event?: Event;
};
export function getParticipantIdFinishingPositions({
  byeAdvancements = false,
  tournamentRecord,
  drawDefinition,
  event,
}: GetParticipantIdFinishingPositionsArgs):
  | { error: ErrorType }
  | {
      [participantId: string]: {
        finishingPositionRange: number[] | undefined;
        relevantMatchUps: HydratedMatchUp[];
        finishingPositionRanges: number[][];
      };
    } {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const { participantIds, participantIdMatchUps } = getParticipantIdMatchUps({
    tournamentParticipants: tournamentRecord?.participants,
    drawDefinition,
  });

  const hasContainerMatchUps = Object.values(participantIdMatchUps).some((value) =>
    (value as HydratedMatchUp[]).some((matchUp) => matchUp.containerStructureId),
  );
  const eventInfo: any = hasContainerMatchUps && getEventData({ tournamentRecord, event });
  // drawDataStructures contains detail on participantResults which include groupOrder and
  // provisionalOrder which can be used to determine finishing positions for container matchUps
  const drawDataStructures = eventInfo?.eventData?.drawsData?.find(
    (draw: DrawData) => draw.drawId === drawDefinition.drawId,
  )?.structures;

  // containedStructures is necessary to determine bracket sizes which is necessary to determine finishing positions for container matchUps
  const mainStructure = drawDefinition?.structures?.find(
    (structure) => structure.stage === MAIN && structure.stageSequence === 1,
  );
  const containedStructures = mainStructure?.structureType === CONTAINER && mainStructure.structures;

  // positionAssignments contains the participantResults which include groupOrder and provisionalOrder
  // which can be used to determine finishing positions for container matchUps
  const positionAssignments: PositionAssignment[] | undefined = hasContainerMatchUps
    ? getPositionAssignments({ tournamentRecord, drawDefinition, structureId: mainStructure?.structureId })
        ?.positionAssignments
    : undefined;
  const drawPositionsCount = positionAssignments?.length || 0;

  const participantIdFinishingPositions =
    participantIds?.map((participantId) => {
      const matchUps = participantIdMatchUps[participantId];
      const relevantMatchUps = matchUps.filter(
        (matchUp: HydratedMatchUp) =>
          ([COMPLETED, BYE] as HydratedMatchUp['matchUpStatus'][]).includes(matchUp.matchUpStatus) ||
          matchUp.winningSide,
      );
      const finishingPositionRanges = relevantMatchUps.map((matchUp) => {
        const isByeMatchUp = matchUp.sides.find((side: HydratedSide) => side.bye);
        const participantSide = matchUp.sides.find(
          (side: HydratedSide) => side.participantId === participantId,
        ).sideNumber;
        const isContainerMatchUp = matchUp.containerStructureId;
        if (isContainerMatchUp) {
          const containedFinishingPosition = containerFinishingPosition({
            containedStructures,
            drawPositionsCount,
            drawDataStructures,
            drawDefinition,
            participantId,
            matchUp,
          });
          if (containedFinishingPosition) return containedFinishingPosition;
        }

        const advancingSide = matchUp.winningSide || (byeAdvancements && isByeMatchUp && participantSide);

        // TODO(B10): A completed elimination matchUp without a finishing range throws when reading its winner or loser.
        return advancingSide === participantSide
          ? matchUp.finishingPositionRange.winner
          : matchUp.finishingPositionRange.loser;
      });

      const diff = (range: number[]) => Math.abs(range[0] - range[1]);
      const finishingPositionRange = finishingPositionRanges.reduce(
        (finishingPositionRange: number[] | undefined, range: number[]) => {
          if (!finishingPositionRange) return range;
          return diff(finishingPositionRange) < diff(range) ? finishingPositionRange : range;
        },
        undefined,
      );

      return {
        [participantId]: {
          finishingPositionRanges,
          finishingPositionRange,
          relevantMatchUps,
        },
      };
    }) ?? [];

  return Object.assign({}, ...participantIdFinishingPositions);
}

function containerFinishingPosition({
  containedStructures,
  drawPositionsCount,
  drawDataStructures,
  drawDefinition,
  participantId,
  matchUp,
}) {
  // TODO(B10): Qualifying groups with an elimination MAIN pass false here, and the finishing-position query throws.
  const containedStructure = containedStructures?.find(
    (structure: Structure) => structure.structureId === matchUp.structureId,
  );
  const bracketSize = containedStructure?.positionAssignments?.length;
  const participantResult = drawDataStructures
    .find((structure: StructureData) => structure.structureId === matchUp.containerStructureId)
    ?.participantResults?.find(
      (result: StructureParticipantResult) => result.participantId === participantId,
    )?.participantResult;
  const { ties, groupOrder, provisionalOrder } = participantResult ?? {};
  const bracketsCount = containedStructures?.length;

  // TODO(B10): DrawDefinition stores structures in the plural. A round-robin playoff is missed on an ordinary draw.
  const playoffStructure = drawDefinition.structure?.find((structure: Structure) => structure.stage === PLAY_OFF);

  if (getDevContext())
    pushGlobalLog({
      method: 'finishingPositions',
      drawPositionsCount,
      provisionalOrder,
      bracketsCount,
      bracketSize,
      groupOrder,
      ties,
    });

  if (drawPositionsCount === bracketSize && groupOrder) {
    // if there is only one bracket, then the groupOrder is the finishing position
    return [groupOrder, groupOrder];
  } else if (bracketsCount > 1 && groupOrder && !playoffStructure) {
    // if there are multiple brackets and the participant has a groupOrder,
    // and there is no playoff structure, then we can determine finishing position by multiplying the bracket size by the number of brackets
    // TODO(B10): In two completed four-player groups every player receives [1, 2], including both last-place finishers.
    return [1, bracketsCount];
  } else if (bracketsCount > 1 && groupOrder && playoffStructure) {
    // if there are multiple brackets and the participant has a groupOrder,
    // we need to understand how many players from each bracket advance to the playoff structure in order to determine finishing position
    const advancingPositions = drawDefinition.links?.find(
      (link: DrawLink) => link.source.structureId === matchUp.containerStructureId,
    )?.source?.finishingPositions;
    const totalAdvancingPositions = advancingPositions.length * bracketsCount;
    // TODO(B10): This tests array indices. With [1] advancing, group winners can receive an inverted range [3, 2].
    if (groupOrder in advancingPositions) {
      return [1, totalAdvancingPositions];
    } else {
      const finishingOffset = (bracketSize - groupOrder) * bracketsCount;
      return [totalAdvancingPositions + 1, drawPositionsCount - finishingOffset];
    }
  }

  return undefined;
}

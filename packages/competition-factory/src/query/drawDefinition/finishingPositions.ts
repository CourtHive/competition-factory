import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { finishingPositionsOf } from '@Helpers/drawTopology/linkTraversal';
import { getParticipantIdMatchUps } from './participantIdMatchUps';
import { pushGlobalLog } from '@Functions/global/globalLog';

import { getDevContext } from '@Global/state/globalState';

// constants and types
import { getPositionAssignments } from '@Query/structure/getPositionAssignments';
import { MISSING_DRAW_DEFINITION, ErrorType } from '@Constants/errorConditionConstants';

// Extend MatchUp to include optional containerStructureId
import { CONTAINER, PLAY_OFF } from '@Constants/drawDefinitionConstants';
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

  // a container matchUp is placed within its own container: its groups give the bracket sizes, and its position
  // assignments the number of positions. The container can be MAIN or QUALIFYING.
  const containerProfiles = new Map<string, { containedStructures: Structure[]; drawPositionsCount: number }>();
  const getContainerProfile = (containerStructureId: string) => {
    if (!containerProfiles.has(containerStructureId)) {
      const container = drawDefinition.structures?.find((s) => s.structureId === containerStructureId);
      const containedStructures = (container?.structureType === CONTAINER && container.structures) || [];
      const positionAssignments: PositionAssignment[] | undefined = getPositionAssignments({
        structureId: containerStructureId,
        tournamentRecord,
        drawDefinition,
      })?.positionAssignments;
      containerProfiles.set(containerStructureId, {
        drawPositionsCount: positionAssignments?.length ?? 0,
        containedStructures,
      });
    }
    return containerProfiles.get(containerStructureId)!;
  };

  const participantIdFinishingPositions =
    participantIds?.map((participantId) => {
      const matchUps = participantIdMatchUps[participantId];
      const relevantMatchUps = matchUps.filter(
        (matchUp: HydratedMatchUp) =>
          ([COMPLETED, BYE] as HydratedMatchUp['matchUpStatus'][]).includes(matchUp.matchUpStatus) ||
          matchUp.winningSide,
      );
      const finishingPositionRanges = relevantMatchUps
        .map((matchUp: HydratedMatchUp) => {
          // read in context, a matchUp has its sides, and the participant's own is one of them
          const isByeMatchUp = matchUp.sides?.find((side: HydratedSide) => side.bye);
          const participantSide = matchUp.sides?.find(
            (side: HydratedSide) => side.participantId === participantId,
          )?.sideNumber;
          const containerStructureId = matchUp.containerStructureId;
          if (containerStructureId) {
            const containedFinishingPosition = containerFinishingPosition({
              ...getContainerProfile(containerStructureId),
              drawDataStructures,
              drawDefinition,
              participantId,
              matchUp,
            });
            if (containedFinishingPosition) return containedFinishingPosition;
          }

          const advancingSide = matchUp.winningSide || (byeAdvancements && isByeMatchUp && participantSide);

          // a stored matchUp can lack a finishing range: it contributes none
          return advancingSide === participantSide
            ? matchUp.finishingPositionRange?.winner
            : matchUp.finishingPositionRange?.loser;
        })
        .filter(Boolean);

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
}: {
  drawDataStructures: StructureData[];
  containedStructures: Structure[];
  drawDefinition: DrawDefinition;
  matchUp: HydratedMatchUp;
  drawPositionsCount: number;
  participantId: string;
}) {
  const containedStructure = containedStructures?.find(
    (structure: Structure) => structure.structureId === matchUp.structureId,
  );
  const bracketSize = positionAssignmentsOf(containedStructure)?.length;
  const participantResult = drawDataStructures
    .find((structure: StructureData) => structure.structureId === matchUp.containerStructureId)
    ?.participantResults?.find(
      (result: StructureParticipantResult) => result.participantId === participantId,
    )?.participantResult;
  const { ties, groupOrder, provisionalOrder } = participantResult ?? {};
  const bracketsCount = containedStructures?.length;

  const playoffStructure = drawDefinition.structures?.find((structure: Structure) => structure.stage === PLAY_OFF);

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
  } else if (bracketsCount > 1 && groupOrder) {
    // Several groups: the players who finish in the same group order share a block of positions, one per group, in
    // group-order sequence (winners first). Group orders that advance to a playoff share the top block instead.
    const advancingPositions: number[] =
      (playoffStructure
        ? finishingPositionsOf(
            drawDefinition.links?.find((link: DrawLink) => link.source.structureId === matchUp.containerStructureId)
              ?.source,
          )
        : undefined) ?? [];
    const totalAdvancingPositions = advancingPositions.length * bracketsCount;
    if (advancingPositions.includes(groupOrder)) return [1, totalAdvancingPositions];

    const nonAdvancingAbove = groupOrder - 1 - advancingPositions.filter((order) => order < groupOrder).length;
    const first = totalAdvancingPositions + nonAdvancingAbove * bracketsCount + 1;
    return [first, first + bracketsCount - 1];
  }

  return undefined;
}

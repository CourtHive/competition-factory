import { modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { findStructure } from '@Acquire/findStructure';
import { randomMember } from '@Tools/arrays';

// constants and types
import type { OutcomeContext } from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import type { DrawDefinition, Event, PositionAssignment, Structure, Tournament } from '@Types/tournamentTypes';
import { MISSING_PARTICIPANT_ID, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DRAW } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

export function placeQualifier(params: OutcomeContext): ResultType & { qualifierPlaced?: boolean } {
  const { inContextDrawMatchUps, drawDefinition } = params;
  const winnerTargetLink = params.targetData.targetLinks?.winnerTargetLink;

  // a qualifying structure that links to no DRAW-fed MAIN seat has nowhere to place its winner
  if (winnerTargetLink?.target.feedProfile !== DRAW) {
    return { ...SUCCESS, qualifierPlaced: undefined };
  }

  const refusal = qualifierPlacementRefusal(params);
  if (refusal) return refusal;
  const winningQualifierId = winningQualifierIdOf(params);

  // only a reserved seat that can still take the qualifier is a candidate: picking among all reserved seats could
  // land on a started match and leave an open seat elsewhere unfilled
  const candidates = openQualifierMatchUps({ inContextDrawMatchUps, winnerTargetLink, drawDefinition });
  if (candidates.error) return decorateResult({ result: candidates, stack: 'placeQualifier' });
  const mainDrawTargetMatchUp = randomMember(candidates.matchUps);
  if (!mainDrawTargetMatchUp) return { ...SUCCESS, qualifierPlaced: undefined };

  return assignQualifierToPosition({
    mainDrawTargetMatchUp,
    winningQualifierId,
    drawDefinition,
    params,
  });
}

/** What the qualifier checks read of an outcome: the qualifying matchUp, its winner and where the winner goes. */
export type QualifierOutcome = {
  targetData?: { targetLinks?: { winnerTargetLink?: { target?: { feedProfile?: string } } } };
  inContextMatchUp?: { sides?: HydratedSide[] };
  winningSide?: number;
};

function winningQualifierIdOf({ inContextMatchUp, winningSide }: QualifierOutcome): string | undefined {
  return inContextMatchUp?.sides?.find(({ sideNumber }: HydratedSide) => sideNumber === winningSide)?.participantId;
}

/**
 * A qualifying winner placed into a reserved MAIN seat must be identified: without a participant the seat would be
 * claimed by nobody. Asked before the outcome is written, and again where the seat is filled.
 */
export function qualifierPlacementRefusal(params: QualifierOutcome): ResultType | undefined {
  const winnerTargetLink = params.targetData?.targetLinks?.winnerTargetLink;
  if (winnerTargetLink?.target?.feedProfile !== DRAW) return undefined;
  if (winningQualifierIdOf(params)) return undefined;
  return decorateResult({
    info: 'the qualifying winner has no participant to place',
    result: { error: MISSING_PARTICIPANT_ID },
    stack: 'placeQualifier',
  });
}

function openQualifierMatchUps({
  inContextDrawMatchUps,
  winnerTargetLink,
  drawDefinition,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  winnerTargetLink: { target: { structureId?: string; roundNumber?: number } };
  drawDefinition: DrawDefinition;
}): ResultType & { matchUps: (HydratedMatchUp & { sides: HydratedSide[] })[] } {
  const reserved = inContextDrawMatchUps.filter(
    (m): m is HydratedMatchUp & { sides: HydratedSide[] } =>
      m.structureId === winnerTargetLink.target.structureId &&
      m.roundNumber === winnerTargetLink.target.roundNumber &&
      m.matchUpStatus === TO_BE_PLAYED &&
      // a target without hydrated sides holds no reserved seat
      !!m.sides?.some(({ participantId, qualifier }: HydratedSide) => qualifier && !participantId),
  );
  const matchUps: (HydratedMatchUp & { sides: HydratedSide[] })[] = [];
  for (const matchUp of reserved) {
    const downstream = getTargetsDownstream({ matchUpId: matchUp.matchUpId, inContextDrawMatchUps, drawDefinition });
    if (downstream.error) return { ...downstream, matchUps: [] };
    if (!downstream.activeDownstream) matchUps.push(matchUp);
  }
  return { matchUps };
}

function assignQualifierToPosition({
  mainDrawTargetMatchUp,
  winningQualifierId,
  drawDefinition,
  params,
}: {
  mainDrawTargetMatchUp: HydratedMatchUp & { sides: HydratedSide[] };
  winningQualifierId?: string;
  drawDefinition: DrawDefinition;
  params: { tournamentRecord?: Tournament; event?: Event };
}): ResultType & { qualifierPlaced?: boolean } {
  const targetDrawPosition = mainDrawTargetMatchUp.sides.find(
    (side) => side.qualifier && !side.participantId,
  )?.drawPosition;

  const { structure } = findStructure({
    structureId: mainDrawTargetMatchUp.structureId,
    drawDefinition,
  });
  if (!structure) return { error: STRUCTURE_NOT_FOUND };

  const positionAssignments = getPositionAssignments({ structure }).positionAssignments;
  let qualifierPlaced;

  for (const positionAssignment of positionAssignments ?? []) {
    if (positionAssignment.drawPosition === targetDrawPosition && !positionAssignment.participantId) {
      positionAssignment.participantId = winningQualifierId;
      updateStructureAssignments(structure, positionAssignments);

      modifyPositionAssignmentsNotice({
        tournamentId: params.tournamentRecord?.tournamentId,
        event: params.event,
        drawDefinition,
        structure,
      });
      qualifierPlaced = true;
    }
  }

  return { ...SUCCESS, qualifierPlaced };
}

function updateStructureAssignments(
  structure: {
    positionAssignments?: PositionAssignment[];
    structures?: (Pick<Structure, 'structureId'> & { positionAssignments?: PositionAssignment[] })[];
  },
  positionAssignments?: PositionAssignment[],
) {
  if (structure.positionAssignments) {
    structure.positionAssignments = positionAssignments;
  } else if (structure.structures) {
    const assignmentMap: Record<number, string | undefined> = Object.assign(
      {},
      ...(positionAssignments ?? []).map((assignment) => ({
        [assignment.drawPosition]: assignment.participantId,
      })),
    );
    for (const subStructure of structure.structures) {
      subStructure.positionAssignments?.forEach(
        (assignment) => (assignment.participantId = assignmentMap[assignment.drawPosition]),
      );
    }
  }
}

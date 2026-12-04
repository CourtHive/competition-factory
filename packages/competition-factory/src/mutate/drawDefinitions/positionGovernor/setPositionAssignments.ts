import { modifyDrawNotice, modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { byeBesideByeRefusal } from '@Query/drawDefinition/positionActions/byeBesideByeAcrossWinnerLink';
import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { drawPositionAssignmentRefusal } from '@Query/drawDefinition/drawPositionAssignmentRefusal';
import { assignDrawPositionBye } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { assignDrawPosition } from '@Mutate/matchUps/drawPositions/positionAssignment';
import { luckyDrawByeLimitReached } from '@Query/drawDefinition/isLuckyBasedDraw';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { findStructure } from '@Acquire/findStructure';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { intersection } from '@Tools/arrays';

// constants and types
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  DRAW_POSITION_ACTIVE,
  DRAW_POSITION_ASSIGNED,
  INVALID_VALUES,
  LUCKY_DRAW_BYE_LIMIT,
  MISSING_DRAW_DEFINITION,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import {
  DrawDefinition,
  Event,
  PositionAssignment,
  SeedAssignment,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';

export function setPositionAssignments({
  structurePositionAssignments,
  provisionalPositioning,
  tournamentRecord,
  drawDefinition,
  event,
}: SetPositionAssignmentsArgs): ResultType {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!Array.isArray(structurePositionAssignments)) return { error: INVALID_VALUES };

  // The whole payload is validated before anything is written: every structure, every assignment, in
  // order, against the seats as the earlier assignments will have left them. A refusal leaves the
  // record as it was; nothing here snapshots or restores.
  const refusal = payloadRefusal({
    structurePositionAssignments,
    provisionalPositioning,
    tournamentRecord,
    drawDefinition,
    event,
  });
  if (refusal) return refusal;

  for (const structureAssignments of structurePositionAssignments) {
    const { structureId, positionAssignments, seedAssignments } = structureAssignments;
    if (!positionAssignments) continue;

    const structure = findStructure({ drawDefinition, structureId }).structure as Structure; // validated above
    const recordedAssignments = getPositionAssignments({ structure }).positionAssignments;

    // a structure seeded when it was positioned (a draw generated before its entries) carries its seeds with its
    // positions, so a positioning computed apart (applyPositioning: false) is replayed whole
    if (Array.isArray(seedAssignments)) {
      structure.seedAssignments = makeDeepCopy(seedAssignments, false, true);
      structure.seedLimit = seedAssignments.length;
    }

    const matchUpsMap = getMatchUpsMap({ drawDefinition });
    const { matchUps: inContextDrawMatchUps } = getAllDrawMatchUps({
      inContext: true,
      drawDefinition,
      matchUpsMap,
    });

    for (const assignment of positionAssignments ?? []) {
      const { drawPosition, participantId, bye, qualifier } = assignment;

      if (bye) {
        const result = assignDrawPositionBye({
          tournamentRecord,
          drawDefinition,
          drawPosition,
          matchUpsMap,
          structureId,
          structure,
          event,
        });
        if (result?.error) return result;
      } else if (qualifier) {
        recordedAssignments?.forEach((assignment) => {
          if (assignment.drawPosition === drawPosition) {
            assignment.qualifier = true;
            delete assignment.participantId;
            delete assignment.bye;
            delete assignment.declinedParticipantId; // a decline goes with its BYE
            delete assignment.declinedMatchUpId;
            // the BYE is gone, so its provenance marker goes with it — see positionClear
            delete assignment.byeFromPropagation;
          }
        });
      } else if (participantId) {
        const result = assignDrawPosition({
          provisionalPositioning,
          inContextDrawMatchUps,
          tournamentRecord,
          drawDefinition,
          participantId,
          drawPosition,
          matchUpsMap,
          structureId,
          event,
        });
        if (result?.error) return result;
      }
    }
    modifyPositionAssignmentsNotice({
      tournamentId: tournamentRecord?.tournamentId,
      drawDefinition,
      structure,
      event,
    });
  }

  const structureIds = structurePositionAssignments.map(({ structureId }) => structureId);
  modifyDrawNotice({
    tournamentId: tournamentRecord?.tournamentId,
    eventId: event?.eventId,
    drawDefinition,
    structureIds,
  });

  return { ...SUCCESS };
}

const stack = 'setPositionAssignments';

type StructurePositionAssignments = {
  positionAssignments?: PositionAssignment[];
  seedAssignments?: SeedAssignment[];
  structureId: string;
};

type SetPositionAssignmentsArgs = {
  structurePositionAssignments: StructurePositionAssignments[];
  provisionalPositioning?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  event?: Event;
};

type AssignmentRefusalArgs = {
  provisionalPositioning?: boolean;
  assignment: PositionAssignment;
  activeDrawPositions: number[];
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  seats: PositionAssignment[];
  structure: Structure;
  structureId: string;
  event?: Event;
};

function payloadRefusal({
  structurePositionAssignments,
  provisionalPositioning,
  tournamentRecord,
  drawDefinition,
  event,
}: SetPositionAssignmentsArgs & { drawDefinition: DrawDefinition }): ResultType | undefined {
  for (const { structureId, positionAssignments, seedAssignments } of structurePositionAssignments) {
    if (!positionAssignments) continue;

    const result = findStructure({ drawDefinition, structureId });
    if (result.error) return result;
    const structure = result.structure;
    if (!structure) return { error: STRUCTURE_NOT_FOUND };

    const recordedAssignments = getPositionAssignments({ structure }).positionAssignments ?? [];
    const structureDrawPositions = recordedAssignments.map(({ drawPosition }) => drawPosition);
    const submittedDrawPositions = positionAssignments.map(({ drawPosition }) => drawPosition);
    if (intersection(structureDrawPositions, submittedDrawPositions).length !== structureDrawPositions.length) {
      return decorateResult({ result: { error: INVALID_VALUES }, info: 'drawPositions do not match', stack });
    }

    // the structure as the assignments will meet it: seeded from the payload when the payload seeds it
    const seededStructure = Array.isArray(seedAssignments)
      ? { ...structure, seedAssignments, seedLimit: seedAssignments.length }
      : structure;
    const seats: PositionAssignment[] = recordedAssignments.map((assignment) => ({ ...assignment }));
    const { activeDrawPositions } = getStructureDrawPositionProfiles({ drawDefinition, structureId });
    const context = {
      structure: seededStructure,
      provisionalPositioning,
      activeDrawPositions,
      tournamentRecord,
      drawDefinition,
      structureId,
      seats,
      event,
    };

    for (const assignment of positionAssignments) {
      const refusal = assignmentRefusal({ assignment, ...context });
      if (refusal) return refusal;
    }

    const besideBye = placedByeBesideBye({ recordedAssignments, drawDefinition, structure, seats });
    if (besideBye) return besideBye;
  }
  return undefined;
}

/**
 * A BYE the payload places beside a BYE, in a matchUp whose winner crosses a WINNER link, is refused as
 * `assignDrawPositionBye` refuses it (`byeBesideByeRefusal`), asked of the seats as the whole payload leaves them.
 */
function placedByeBesideBye({
  recordedAssignments,
  drawDefinition,
  structure,
  seats,
}: {
  recordedAssignments: PositionAssignment[];
  drawDefinition: DrawDefinition;
  seats: PositionAssignment[];
  structure: Structure;
}): ResultType | undefined {
  const recordedByes = new Set(recordedAssignments.filter((seat) => seat.bye).map((seat) => seat.drawPosition));
  const byes = seats.filter((seat) => seat.bye).map((seat) => seat.drawPosition);
  for (const drawPosition of byes.filter((position) => !recordedByes.has(position))) {
    // the placed BYE is asked as the seat it lands on: every other BYE the payload leaves is beside it
    const byeDrawPositions = byes.filter((position) => position !== drawPosition);
    const refusal = byeBesideByeRefusal({
      stack: 'setPositionAssignments',
      byeDrawPositions,
      drawDefinition,
      drawPosition,
      structure,
    });
    if (refusal) return refusal;
  }
  return undefined;
}

/**
 * One assignment, asked as `assignDrawPositionBye` / `assignDrawPosition` would ask it, of `seats` —
 * which it then updates as the assignment would, so the next assignment meets what this one left.
 */
function assignmentRefusal({
  provisionalPositioning,
  activeDrawPositions,
  tournamentRecord,
  drawDefinition,
  structureId,
  assignment,
  structure,
  seats,
  event,
}: AssignmentRefusalArgs): ResultType | undefined {
  const { drawPosition, participantId, bye, qualifier } = assignment;
  let seat = seats.find((s) => s.drawPosition === drawPosition);

  if (bye) {
    if (seat?.bye) return undefined;
    if (luckyDrawByeLimitReached({ drawType: drawDefinition.drawType, positionAssignments: seats, drawPosition }))
      return { error: LUCKY_DRAW_BYE_LIMIT };
    if (activeDrawPositions.includes(drawPosition)) return { error: DRAW_POSITION_ACTIVE };
    if (seat?.participantId || seat?.qualifier) return { error: DRAW_POSITION_ASSIGNED };
    if (!seat) seats.push((seat = { drawPosition }));
    seat.bye = true;
  } else if (qualifier) {
    if (!seat) return undefined;
    seat.qualifier = true;
    delete seat.participantId;
    delete seat.bye;
    delete seat.declinedParticipantId; // a decline goes with its BYE
    delete seat.declinedMatchUpId;
  } else if (participantId) {
    const refusal = drawPositionAssignmentRefusal({
      provisionalPositioning,
      tournamentRecord,
      drawDefinition,
      participantId,
      drawPosition,
      structureId,
      structure,
      seats,
      event,
    });
    if (refusal) return refusal;
    // a seat replaced from one participant to another must not be active
    const replaces = !!seat?.participantId && seat.participantId !== participantId;
    if (replaces && activeDrawPositions.includes(drawPosition)) return { error: DRAW_POSITION_ACTIVE };
    if (seat) {
      seat.participantId = participantId;
      delete seat.bye;
      delete seat.declinedParticipantId; // a decline goes with its BYE
      delete seat.declinedMatchUpId;
    }
  }
  return undefined;
}

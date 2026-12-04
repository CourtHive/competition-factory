import { crossByeAdvancementsAcrossLinks } from '@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement';
import { sendAwardedLosers, waitingExitIds } from '@Mutate/drawDefinitions/positionGovernor/sendAwardedLosers';
import { modifyDrawNotice, modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { byeBesideByeRefusal } from '@Query/drawDefinition/positionActions/byeBesideByeAcrossWinnerLink';
import { dueParticipantRefusal, reservedSeatRefusal } from '@Query/drawDefinition/positionActionRefusal';
import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { drawPositionAssignmentRefusal } from '@Query/drawDefinition/drawPositionAssignmentRefusal';
import { assignDrawPositionBye } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { assignDrawPosition } from '@Mutate/matchUps/drawPositions/positionAssignment';
import { luckyDrawByeLimitReached } from '@Query/drawDefinition/isLuckyBasedDraw';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { composeDrawMutation } from '@Mutate/drawDefinitions/composeThenWrite';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { findStructure } from '@Acquire/findStructure';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { intersection } from '@Tools/arrays';

// constants and types
import { WINNER } from '@Constants/drawDefinitionConstants';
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
  const params = { structurePositionAssignments, provisionalPositioning, tournamentRecord, drawDefinition, event };
  const refusal = payloadRefusal(params);
  if (refusal) return refusal;

  // What the BYEs' advancement sends across the draw's links is sent after the seats are written, so where the draw has
  // a WINNER link or an exit waiting for an opponent the whole is composed on a working copy first and written only if
  // it composed: a crossing that refuses leaves the record as it was (`composeDrawMutation`).
  const settles = drawDefinition.links?.some((link) => link.linkType === WINNER) || waitingExitIds(drawDefinition).size;
  return settles ? composeDrawMutation(params, writeAndSettle) : writeAssignments(params);
}

/**
 * The seats, then what their BYEs' advancement owes across the links, as `assignDrawPositionBye` sends it: a participant
 * now beside a BYE at the source round of a WINNER link crosses it (`crossByeAdvancementsAcrossLinks`), and an exit
 * waiting for an opponent that a BYE's advancement awarded sends its loser on (`sendAwardedLosers`).
 */
function writeAndSettle(params: ValidatedArgs): ResultType {
  const waiting = waitingExitIds(params.drawDefinition);
  const written = writeAssignments(params);
  if (written.error) return written;
  const { tournamentRecord, drawDefinition, event } = params;
  const crossed = crossByeAdvancementsAcrossLinks({ tournamentRecord, drawDefinition, event });
  if (crossed.error) return decorateResult({ result: crossed, stack });
  const sent = sendAwardedLosers({ tournamentRecord, drawDefinition, waiting, event });
  return sent ? decorateResult({ result: sent, stack }) : written;
}

function writeAssignments({
  structurePositionAssignments,
  provisionalPositioning,
  tournamentRecord,
  drawDefinition,
  event,
}: ValidatedArgs): ResultType {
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

type ValidatedArgs = SetPositionAssignmentsArgs & { drawDefinition: DrawDefinition };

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
}: ValidatedArgs): ResultType | undefined {
  // every structure's seats as the payload leaves them, so a later structure is asked of what an earlier one placed
  const payloadSeats = new Map<string, PositionAssignment[]>();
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
    const { activeDrawPositions, heldByeDrawPositions } = getStructureDrawPositionProfiles({
      drawDefinition,
      structureId,
    });

    // a BYE whose opponent has played on from it stays a BYE (`heldByeSeatRefusal`)
    const replacedHeldBye = positionAssignments.find(
      ({ drawPosition, participantId, qualifier, bye }) =>
        !bye && (participantId || qualifier) && heldByeDrawPositions?.includes(drawPosition),
    );
    if (replacedHeldBye)
      return decorateResult({
        info: "the BYE's opponent has a result since the BYE",
        context: { drawPosition: replacedHeldBye.drawPosition },
        result: { error: DRAW_POSITION_ACTIVE },
        stack,
      });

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

    payloadSeats.set(structureId, seats);
    const reserved = placedAtReservedSeat({
      provisionalPositioning,
      recordedAssignments,
      drawDefinition,
      payloadSeats,
      structureId,
    });
    if (reserved) return reserved;

    const besideBye = placedByeBesideBye({ recordedAssignments, drawDefinition, structure, seats });
    if (besideBye) return besideBye;
  }
  return undefined;
}

/**
 * A BYE or a participant the payload places on a seat that a matchUp not yet decided still owes a loser or winner is
 * refused as the direct path refuses it (`reservedSeatRefusal`, CONTRADICTORY_POSITION_ACTION with
 * `context.reservedFor`): the arrival would find no open seat. A participant still playing in a structure linked with
 * this one is refused as `assignDrawPosition` refuses them (`dueParticipantRefusal`): their next result there would send
 * them here a second time (not asked of a `provisionalPositioning`, which places exactly such participants). Each seat
 * the payload changes is asked of the draw as the payload leaves it, with that seat still open, as the direct path asks
 * it of the draw before it writes. A seat the payload leaves as it was is not asked.
 */
function placedAtReservedSeat({
  provisionalPositioning,
  recordedAssignments,
  drawDefinition,
  payloadSeats,
  structureId,
}: {
  payloadSeats: Map<string, PositionAssignment[]>;
  provisionalPositioning?: boolean;
  recordedAssignments: PositionAssignment[];
  drawDefinition: DrawDefinition;
  structureId: string;
}): ResultType | undefined {
  const recorded = new Map(recordedAssignments.map((seat) => [seat.drawPosition, seat]));
  const seats = payloadSeats.get(structureId) ?? [];
  const placed = seats.filter((seat) => {
    const before = recorded.get(seat.drawPosition);
    if (seat.bye) return !before?.bye;
    return !!seat.participantId && !seat.qualifier && seat.participantId !== before?.participantId;
  });
  for (const { drawPosition, participantId, bye } of placed) {
    const askedSeats = new Map(payloadSeats);
    askedSeats.set(
      structureId,
      seats.map((seat) => (seat.drawPosition === drawPosition ? { drawPosition } : seat)),
    );
    const view = payloadView(drawDefinition, askedSeats);
    const inContextDrawMatchUps = () => getAllDrawMatchUps({ inContext: true, drawDefinition: view }).matchUps ?? [];
    const reserved = reservedSeatRefusal({
      placing: bye ? 'BYE' : 'PARTICIPANT',
      inContextDrawMatchUps,
      drawDefinition: view,
      drawPosition,
      structureId,
      stack,
    });
    if (reserved) return reserved;
    // a provisional positioning places participants whose structure is still playing, which is what it is for
    if (bye || provisionalPositioning) continue;
    const due = dueParticipantRefusal({
      inContextDrawMatchUps,
      drawDefinition: view,
      participantId,
      structureId,
      stack,
    });
    if (due) return due;
  }
  return undefined;
}

/** the draw with each structure's own seats replaced by the payload's (a round robin container keeps its groups) */
function payloadView(drawDefinition: DrawDefinition, payloadSeats: Map<string, PositionAssignment[]>): DrawDefinition {
  const structures = drawDefinition.structures?.map((structure) => {
    const seats = payloadSeats.get(structure.structureId);
    return seats && positionAssignmentsOf(structure) ? { ...structure, positionAssignments: seats } : structure;
  });
  return { ...drawDefinition, structures };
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

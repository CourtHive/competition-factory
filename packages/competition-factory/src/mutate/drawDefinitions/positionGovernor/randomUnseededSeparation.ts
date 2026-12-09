import { getPositionAssignments, structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { generatePositioningCandidate } from '@Query/drawDefinition/avoidance/generatePositioningCandidate';
import { getUnplacedParticipantIds } from '@Query/drawDefinition/avoidance/getUnplacedParticipantIds';
import { addParticipantGroupings } from '@Query/drawDefinition/avoidance/addParticipantGroupings';
import { assignDrawPositionBye } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { assignDrawPosition } from '@Mutate/matchUps/drawPositions/positionAssignment';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { getAttributeGroupings } from '@Query/participants/getAttributeGrouping';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { deriveExponent, isPowerOf2, nearestPowerOf2 } from '@Tools/math';
import { decorateResult } from '@Functions/global/decorateResult';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { chunkArray, generateRange } from '@Tools/arrays';
import { findStructure } from '@Acquire/findStructure';
import { numericSort } from '@Tools/sorting';

// constants and types
import { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import { GROUP, PAIR, TEAM } from '@Constants/participantConstants';
import { IdCollections, MatchUpsMap } from '@Types/factoryTypes';
import { SeedBlockInfo } from '@Query/drawDefinition/seedGetter';
import { CONTAINER } from '@Constants/drawDefinitionConstants';
import type { AvoidancePolicy } from '@Types/policyShapes';
import { SUCCESS } from '@Constants/resultConstants';
import type {
  ContainerStructure,
  DrawDefinition,
  Entry,
  Event,
  MatchUp,
  PositionAssignment,
  Tournament,
} from '@Types/tournamentTypes';
import {
  INSUFFICIENT_DRAW_POSITIONS,
  MISSING_AVOIDANCE_POLICY,
  NO_CANDIDATES,
} from '@Constants/errorConditionConstants';

export type { AvoidancePolicy, PolicyAttribute } from '@Types/policyShapes';

type RandomUnseededDistribution = {
  inContextDrawMatchUps?: HydratedMatchUp[];
  participants: HydratedParticipant[];
  provisionalPositioning?: boolean;
  unseededParticipantIds: string[];
  unseededByePositions: number[];
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  seedBlockInfo?: SeedBlockInfo;
  structureId: string;
  drawSize: number;
  avoidance?: AvoidancePolicy;
  entries?: Entry[];
  event?: Event;
  random?: () => number;
};
export function randomUnseededSeparation({
  provisionalPositioning,
  unseededParticipantIds,
  inContextDrawMatchUps,
  unseededByePositions,
  tournamentRecord,
  drawDefinition,
  seedBlockInfo,
  participants,
  matchUpsMap,
  structureId,
  avoidance,
  drawSize,
  // entries, // entries for the specific stage of drawDefinition
  event,
  random,
}: RandomUnseededDistribution) {
  if (!avoidance) return { error: MISSING_AVOIDANCE_POLICY };
  const { candidatesCount = 1, policyAttributes, targetDivisions } = avoidance;
  let { roundsToSeparate } = avoidance;

  const stack = 'randomUnseededSeparation';

  // policyAttributes determines participant attributes which are to be used for avoidance
  // roundsToSeparate determines desired degree of separation between players with matching attribute values
  // targetDivisions derives roundsToSeparate from the number of rounds

  const { structure } = findStructure({ drawDefinition, structureId });
  const { matchUps } = getAllStructureMatchUps({
    provisionalPositioning,
    matchUpsMap,
    structure,
    event,
  });

  if (targetDivisions && isPowerOf2(targetDivisions) && !roundsToSeparate) {
    const exponent: number = deriveExponent(targetDivisions) || 0;
    const roundsCount = matchUps.reduce((count, matchUp) => Math.max(Number(matchUp.roundNumber), count), 0);
    roundsToSeparate = roundsCount < exponent ? 1 : roundsCount - exponent + 1;
  }

  const { positionAssignments } = structureAssignedDrawPositions({ structure });
  const participantsWithGroupings = addParticipantGroupings({
    participantsProfile: { convertExtensions: true },
    deepCopy: false,
    participants,
  }).participantsWithGroupings;

  const unassignedPositions = positionAssignments?.filter((assignment) => !assignment.participantId);

  const allDrawPositions = positionAssignments?.map((assignment) => assignment.drawPosition);

  const { drawPositionGroups, drawPositionChunks } =
    structure?.structureType === CONTAINER
      ? roundRobinParticipantGroups({ structure })
      : eliminationParticipantGroups({ matchUps, allDrawPositions, roundsToSeparate });

  const idCollections: IdCollections = {
    groupParticipants: participants
      .filter((participant) => participant.participantType === GROUP)
      .map((participant) => participant.participantId),
    teamParticipants: participants
      .filter((participant) => participant.participantType === TEAM)
      .map((participant) => participant.participantId),
    pairParticipants: participants
      .filter((participant) => participant.participantType === PAIR)
      .map((participant) => participant.participantId),
  };

  const allGroups = getAttributeGroupings({
    targetParticipantIds: unseededParticipantIds,
    policyAttributes,
    idCollections,
    participants,
  });

  if (allGroups.error) return decorateResult({ result: allGroups, stack });

  // past the error, the result is the groupings: participantIds keyed by attribute value
  const groupings = allGroups as { [key: string]: string[] };
  const participantIdGroups = Object.assign(
    {},
    ...unseededParticipantIds.map((participantId) => {
      const groups = Object.keys(groupings).filter((key) => (groupings[key] ?? []).includes(participantId));
      return { [participantId]: groups };
    }),
  );

  const unplacedParticipantIds = getUnplacedParticipantIds({
    participantIds: unseededParticipantIds,
    positionAssignments,
  });

  if (unplacedParticipantIds.length > (unassignedPositions?.length || 0)) {
    return { error: INSUFFICIENT_DRAW_POSITIONS };
  }

  let candidate;
  const opponentsToPlaceCount = unplacedParticipantIds.length;

  const noPairPriorityCandidates = generateRange(0, candidatesCount).map(() =>
    generatePositioningCandidate({
      initialPositionAssignments: positionAssignments,
      participantsWithGroupings,
      unseededParticipantIds,
      opponentsToPlaceCount,
      pairedPriority: false,
      unseededByePositions,
      participantIdGroups,
      drawPositionChunks,
      drawPositionGroups,
      policyAttributes,
      idCollections,
      allGroups,
      drawSize,
      random,
    }),
  );

  candidate = noPairPriorityCandidates.reduce<(typeof noPairPriorityCandidates)[number] | undefined>(
    (p, c) => (!p || (c.conflicts || 0) < (p.conflicts || 0) ? c : p),
    undefined,
  );

  if (!candidate || candidate.conflicts) {
    const pairedPriorityCandidates = generateRange(0, candidatesCount).map(() =>
      generatePositioningCandidate({
        initialPositionAssignments: positionAssignments,
        participantsWithGroupings,
        unseededParticipantIds,
        opponentsToPlaceCount,
        pairedPriority: true,
        unseededByePositions,
        participantIdGroups,
        drawPositionChunks,
        drawPositionGroups,
        policyAttributes,
        idCollections,
        allGroups,
        drawSize,
        random,
        // entries,
      }),
    );

    const candidates = noPairPriorityCandidates
      .concat(...pairedPriorityCandidates)
      .filter((candidate) => !candidate.errors?.length);

    candidate = candidates.reduce<(typeof candidates)[number] | undefined>(
      (p, c) => (!p || (c.conflicts || 0) < (p.conflicts || 0) ? c : p),
      undefined,
    );
  }

  if (!candidate) return { error: NO_CANDIDATES };

  const alreadyAssignedParticipantIds = new Set(
    (getPositionAssignments({ structure })?.positionAssignments ?? [])
      .filter((assignment) => assignment.participantId)
      .map((assignment) => assignment.participantId),
  );

  const filteredAssignments = candidate.positionAssignments.filter(
    (assignment) => !alreadyAssignedParticipantIds.has(assignment.participantId),
  );

  for (const assignment of filteredAssignments) {
    if (assignment.bye) {
      const result = assignDrawPositionBye({
        tournamentRecord,
        drawDefinition,
        seedBlockInfo,
        structureId,
        matchUpsMap,
        event,
        ...assignment,
      });
      if (result.error) return decorateResult({ result, stack });
    } else if (assignment.participantId) {
      const result = assignDrawPosition({
        automaticPlacement: true,
        inContextDrawMatchUps,
        tournamentRecord,
        drawDefinition,
        seedBlockInfo,
        structureId,
        matchUpsMap,
        event,
        ...assignment,
      });

      if (result.error) {
        return decorateResult({ result, stack, context: { assignment } });
      }
    }
  }

  // Report residual conflicts rather than swallowing them. The candidate applied above is the
  // lowest-conflict one generated, but "lowest" can still be non-zero when the repair loop in
  // generatePositioningCandidate runs out of options. Returning bare SUCCESS meant
  // automatedPositioning's `if (result.conflicts)` never fired, so a same-group first-round
  // pairing shipped as `{ success: true, conflicts: {} }` with no way for a caller to notice.
  return candidate.conflicts ? { ...SUCCESS, conflicts: candidate.conflicts } : { ...SUCCESS };
}

function roundRobinParticipantGroups({ structure: { structures } }: { structure: ContainerStructure }) {
  const drawPositionGroups = structures.map(
    (structure) =>
      positionAssignmentsOf(structure)?.map((assignment: PositionAssignment) => assignment.drawPosition) ?? [],
  );
  return { drawPositionGroups, drawPositionChunks: [drawPositionGroups] };
}

type EliminationGroupsArgs = { allDrawPositions: number[]; roundsToSeparate?: number; matchUps: MatchUp[] };

function eliminationParticipantGroups({ allDrawPositions, roundsToSeparate, matchUps }: EliminationGroupsArgs) {
  const drawPositionPairs = matchUps
    .filter((matchUp: MatchUp) => matchUp.roundNumber === 1)
    // a first-round matchUp of an elimination structure stores both its drawPositions
    .map((matchUp: MatchUp) => matchUp.drawPositions as number[]);
  const firstRoundMatchUpDrawPositions = drawPositionPairs.flat().sort(numericSort);
  const greatestFirstRoundDrawPosition = Math.max(...firstRoundMatchUpDrawPositions);
  const fedDrawPositions = allDrawPositions.filter(
    (drawPositon: number) => drawPositon > greatestFirstRoundDrawPosition,
  );

  const structureSize = firstRoundMatchUpDrawPositions.length;
  const rangeStart = structureSize === 2 ? 1 : 2;
  const roundSizes = generateRange(rangeStart, structureSize).filter((f) => f === nearestPowerOf2(f));

  const chunkSizes = roundSizes.slice(0, roundsToSeparate || roundSizes.length).reverse();
  const drawPositionChunks = chunkSizes.map((size) => chunkArray(firstRoundMatchUpDrawPositions, size));

  if (fedDrawPositions.length) {
    // This calculation will be based on "{ roundPosition, roundNumber } = matchUp"
    // ...for matchUps which include fedDrawPositions
    pushGlobalLog({ method: 'randomUnseededSeparation', fedDrawPositions });
  }

  return { drawPositionGroups: drawPositionPairs, drawPositionChunks };
}

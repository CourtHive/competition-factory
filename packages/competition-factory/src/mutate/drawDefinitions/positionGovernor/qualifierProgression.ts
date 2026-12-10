import { getPositionAssignments, structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { getSourceStructureIdsAndRelevantLinks } from '@Query/structure/getSourceStructureIdsAndRelevantLinks';
import { getAvailableQualifyingTargets } from '@Query/drawDefinition/getAvailableQualifyingTargets';
import { qualifierDrawPositionAssignment } from '@Mutate/matchUps/drawPositions/positionQualifier';
import { getQualifiersData } from '@Mutate/matchUps/drawPositions/positionQualifiers';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { isCompletedStructure } from '@Query/drawDefinition/structureActions';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { decorateResult } from '@Functions/global/decorateResult';
import { mapNumbersToIndexes } from '@Tools/mapNumbersToIndexes';
import { definedAttributes } from '@Tools/definedAttributes';
import { ResultType } from '@Types/factoryTypes';
import { generateRange } from '@Tools/arrays';

// constants and types
import { DRAW_DEFINITION, EVENT, TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import { MAIN, POSITION, QUALIFYING, WINNER } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_POSITION_ACTIONS } from '@Constants/policyConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import { TALLY } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  MISSING_MAIN_STRUCTURE,
  MISSING_QUALIFIED_PARTICIPANTS,
  NO_DRAW_POSITIONS_AVAILABLE_FOR_QUALIFIERS,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import type {
  DrawDefinition,
  DrawLink,
  Event,
  PositionAssignment,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';

export interface QualifierProgressionArgs {
  drawDefinition: DrawDefinition;
  tournamentRecord: Tournament;
  targetRoundNumber?: number;
  structureId?: string;
  event: Event;
  randomList?: number[];
}

export function qualifierProgression({
  targetRoundNumber = 1,
  tournamentRecord,
  drawDefinition,
  structureId,
  event,
  randomList,
}: QualifierProgressionArgs): ResultType {
  const paramsCheck = checkRequiredParameters({ drawDefinition, event, tournamentRecord }, [
    { [DRAW_DEFINITION]: true, [EVENT]: true, [TOURNAMENT_RECORD]: true },
  ]);
  if (paramsCheck.error) return paramsCheck;

  const assignedParticipants: { participantId: string; drawPosition: number }[] = [];
  const qualifyingParticipantIds: string[] = [];

  // the structure qualifiers are placed into: MAIN stageSequence 1 unless one is named, e.g. a QUALIFYING stage that
  // pre-qualifying feeds
  const targetStructure = structureId
    ? drawDefinition.structures?.find((structure) => structure.structureId === structureId)
    : drawDefinition.structures?.find((structure) => structure.stage === MAIN && structure.stageSequence === 1);

  if (!targetStructure)
    return decorateResult({ result: { error: structureId ? STRUCTURE_NOT_FOUND : MISSING_MAIN_STRUCTURE } });

  const appliedPolicies =
    getAppliedPolicies({ tournamentRecord, drawDefinition, structure: targetStructure, event }).appliedPolicies ?? {};

  const policy = appliedPolicies[POLICY_TYPE_POSITION_ACTIONS];
  const requireCompletedStructures = policy?.requireCompletedStructures;

  const {
    qualifierPositions,
    unassignedPositions,
    positionAssignments,
  }: {
    qualifierPositions: { drawPosition: number }[];
    unassignedPositions: { drawPosition: number }[];
    positionAssignments: PositionAssignment[];
  } = structureAssignedDrawPositions({ structure: targetStructure });

  const assignedParticipantIds = positionAssignments.map((assignment) => assignment.participantId).filter(Boolean);

  const { relevantLinks: eliminationSourceLinks } =
    getSourceStructureIdsAndRelevantLinks({
      structureId: targetStructure.structureId,
      targetRoundNumber,
      linkType: WINNER, // links that traverse by ROUND: the winners of an elimination qualifying round
      drawDefinition,
    }) ?? {};

  const { relevantLinks: roundRobinSourceLinks } =
    getSourceStructureIdsAndRelevantLinks({
      structureId: targetStructure.structureId,
      targetRoundNumber,
      linkType: POSITION, // links that traverse by FINISHING POSITION: out of a round robin, labelled POSITION or WINNER
      drawDefinition,
    }) ?? {};

  collectEliminationQualifiers({
    eliminationSourceLinks,
    requireCompletedStructures,
    assignedParticipantIds,
    qualifyingParticipantIds,
    drawDefinition,
  });

  collectRoundRobinQualifiers({
    roundRobinSourceLinks,
    assignedParticipantIds,
    qualifyingParticipantIds,
    drawDefinition,
  });

  // the qualifier positions of the round first; qualifiers beyond them take the positions vacated in it
  const positionsParams = { structure: targetStructure, targetRoundNumber, drawDefinition };
  const targetQualifierPositions = positionsForRound({ ...positionsParams, positions: qualifierPositions });
  const surplus = qualifyingParticipantIds.length - targetQualifierPositions.length;
  if (surplus > 0 && assignedParticipantIds.length) {
    const vacated = positionsForRound({ ...positionsParams, positions: unassignedPositions, enteringOnly: true });
    // an unplaced direct entry of the structure is still owed one of them
    const awaited =
      getAvailableQualifyingTargets({ drawDefinition, structureId: targetStructure.structureId }).targets?.find(
        ({ roundNumber }) => roundNumber === targetRoundNumber,
      )?.unplacedDirectEntriesCount ?? 0;
    targetQualifierPositions.push(...vacated.slice(0, Math.min(surplus, Math.max(0, vacated.length - awaited))));
  }

  if (!targetQualifierPositions.length)
    return decorateResult({ result: { error: NO_DRAW_POSITIONS_AVAILABLE_FOR_QUALIFIERS } });

  let qualifierPositionIndexes = generateRange(0, targetQualifierPositions.length);

  if (randomList) {
    qualifierPositionIndexes = mapNumbersToIndexes(qualifierPositionIndexes, randomList);
  }

  if (!qualifyingParticipantIds.length) return decorateResult({ result: { error: MISSING_QUALIFIED_PARTICIPANTS } });

  qualifierPositionIndexes.forEach((positionIndex, index) => {
    const participantToAssign = qualifyingParticipantIds[index];
    const drawPosition = targetQualifierPositions[positionIndex].drawPosition;
    if (participantToAssign) {
      const positionAssignmentResult: ResultType = qualifierDrawPositionAssignment({
        qualifyingParticipantId: participantToAssign,
        structureId: targetStructure.structureId,
        drawPosition,
        tournamentRecord,
        drawDefinition,
      });

      positionAssignmentResult?.success &&
        assignedParticipants.push({ participantId: participantToAssign, drawPosition });
    }
  });

  return decorateResult({
    result: definedAttributes({ ...SUCCESS, assignedParticipants }),
  });
}

/**
 * The positions given (qualifier positions, or vacated ones) that enter the main structure at the target round.
 * Where qualifiers enter at more than one round (a later-round qualifier takes a position a first round BYE
 * advances), a position belongs to the LAST target round whose drawPositions hold it: a qualifier position advances
 * only by a BYE. Where every qualifier enters at one round, all the qualifier positions do, and the vacated positions
 * among that round's drawPositions.
 */
function positionsForRound({
  targetRoundNumber,
  drawDefinition,
  enteringOnly,
  positions,
  structure,
}: {
  positions: { drawPosition: number }[];
  enteringOnly?: boolean; // a vacated position is not marked for qualifiers: only those of the target round count
  drawDefinition: DrawDefinition;
  targetRoundNumber: number;
  structure: Structure;
}) {
  // positions keyed by round number, not a matchUp's sides
  const { roundDrawPositions: positionsByRound } = getQualifiersData({ drawDefinition, structure });
  const targetRounds = Object.keys(positionsByRound ?? {}).map(Number);
  if (targetRounds.length < 2) {
    const ofRound: number[] | undefined = positionsByRound?.[targetRoundNumber];
    return positions.filter(({ drawPosition }) => !enteringOnly || !ofRound || ofRound.includes(drawPosition));
  }

  const entryRound = (drawPosition: number) =>
    Math.max(...targetRounds.filter((roundNumber) => positionsByRound[roundNumber].includes(drawPosition)));
  return positions.filter(({ drawPosition }) => entryRound(drawPosition) === targetRoundNumber);
}

function collectEliminationQualifiers({
  eliminationSourceLinks,
  requireCompletedStructures,
  assignedParticipantIds,
  qualifyingParticipantIds,
  drawDefinition,
}: {
  eliminationSourceLinks: DrawLink[];
  requireCompletedStructures?: boolean;
  assignedParticipantIds: (string | undefined)[];
  qualifyingParticipantIds: string[];
  drawDefinition: DrawDefinition;
}) {
  for (const sourceLink of eliminationSourceLinks) {
    const structure = drawDefinition.structures?.find(
      (structure) => structure.structureId === sourceLink.source.structureId,
    );
    if (structure?.stage !== QUALIFYING) continue;

    const structureCompleted = isCompletedStructure({ structureId: sourceLink.source.structureId, drawDefinition });
    if (requireCompletedStructures && !structureCompleted) continue;

    // a structure that does not state its qualifying round qualifies the winners of the round its link names
    const qualifyingRoundNumber = structure.qualifyingRoundNumber ?? sourceLink.source.roundNumber;
    const { matchUps } = getAllStructureMatchUps({
      matchUpFilters: {
        ...(qualifyingRoundNumber && { roundNumbers: [qualifyingRoundNumber] }),
        // not hasWinningSide: a BYE in the qualifying round has no winningSide and still sends its participant on
        isCollectionMatchUp: false,
      },
      afterRecoveryTimes: false,
      inContext: true,
      structure,
    });

    for (const matchUp of matchUps) {
      const relevantSide =
        matchUp.matchUpStatus === BYE ? matchUp.sides?.find(({ participantId }) => participantId) : undefined;
      const winningSide = matchUp.sides?.find((side) => side?.sideNumber === matchUp.winningSide);

      if (winningSide || relevantSide) {
        const { participantId } = winningSide ?? relevantSide ?? {};
        // once each: a participant who won several matchUps of the source is one qualifier, not several
        if (
          participantId &&
          !assignedParticipantIds.includes(participantId) &&
          !qualifyingParticipantIds.includes(participantId)
        ) {
          qualifyingParticipantIds.push(participantId);
        }
      }
    }
  }
}

function collectRoundRobinQualifiers({
  roundRobinSourceLinks,
  assignedParticipantIds,
  qualifyingParticipantIds,
  drawDefinition,
}: {
  roundRobinSourceLinks: (DrawLink & { source: { finishingPositions?: number[] } })[];
  assignedParticipantIds: (string | undefined)[];
  qualifyingParticipantIds: (string | undefined)[];
  drawDefinition: DrawDefinition;
}) {
  for (const sourceLink of roundRobinSourceLinks) {
    const structure = drawDefinition?.structures?.find(
      (structure) => structure.structureId === sourceLink.source.structureId,
    );
    if (structure?.stage !== QUALIFYING) continue;

    const structureCompleted = isCompletedStructure({
      structureId: sourceLink.source.structureId,
      drawDefinition,
    });
    if (!structureCompleted) continue;

    // the link names the group finishing positions that qualify (`[1]`: every group's winner; `[1, 2]`: the top two),
    // whether it is labelled POSITION or WINNER; a link naming none qualifies the winners
    const finishingPositions: number[] = sourceLink.source.finishingPositions?.length
      ? sourceLink.source.finishingPositions
      : [1];
    const { positionAssignments } = getPositionAssignments({ structure });
    const relevantParticipantIds =
      positionAssignments
        ?.map((assignment) => {
          const participantId = assignment.participantId;
          const results = firstClassOrExtension({ element: assignment, attribute: 'tally', name: TALLY });
          return results ? { participantId, groupOrder: results?.groupOrder } : {};
        })
        .filter(
          ({ groupOrder, participantId }) =>
            !!participantId &&
            finishingPositions.includes(groupOrder) &&
            !assignedParticipantIds.includes(participantId) &&
            !qualifyingParticipantIds.includes(participantId),
        )
        .map(({ participantId }) => participantId) ?? [];

    if (relevantParticipantIds) qualifyingParticipantIds.push(...relevantParticipantIds);
  }
}

import { getSourceStructureIdsAndRelevantLinks } from '@Query/structure/getSourceStructureIdsAndRelevantLinks';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { isCompletedStructure } from '@Query/drawDefinition/structureActions';
import { definedAttributes } from '@Tools/definedAttributes';

// constants and types
import { QUALIFYING_PARTICIPANT, QUALIFYING_PARTICIPANT_METHOD } from '@Constants/positionActionConstants';
import type { DrawDefinition, DrawLink, PositionAssignment, Structure } from '@Types/tournamentTypes';
import { POSITION, QUALIFYING, WINNER } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_POSITION_ACTIONS } from '@Constants/policyConstants';
import type { PolicyDefinitions } from '@Types/factoryTypes';
import { BYE } from '@Constants/matchUpStatusConstants';
import { TALLY } from '@Constants/extensionConstants';
import { HydratedParticipant } from '@Types/hydrated';
import { PositionAction } from './actionPolicyUtils';

export function getValidQualifiersAction({
  drawPositionInitialRounds,
  tournamentParticipants,
  positionAssignments,
  returnParticipants,
  appliedPolicies,
  drawDefinition,
  drawPosition,
  structureId,
  drawId,
}: {
  drawPositionInitialRounds: Record<number, number>;
  tournamentParticipants: HydratedParticipant[];
  positionAssignments: PositionAssignment[];
  returnParticipants?: boolean;
  appliedPolicies?: PolicyDefinitions;
  drawDefinition: DrawDefinition;
  drawPosition: number;
  structureId: string;
  drawId: string;
}) {
  const qualifyingParticipants: HydratedParticipant[] = [];
  const qualifyingParticipantIds: string[] = [];
  const validAssignmentActions: PositionAction[] = [];
  const sourceStructureIds: string[] = [];

  const assignedParticipantIds = new Set(
    positionAssignments.map((assignment) => assignment.participantId).filter(Boolean),
  );

  const policy = appliedPolicies?.[POLICY_TYPE_POSITION_ACTIONS];

  const targetRoundNumber = !policy?.disableRoundRestrictions && drawPositionInitialRounds[drawPosition];

  const requireCompletedStructures = policy?.requireCompletedStructures;

  const { sourceStructureIds: eliminationSourceStructureIds, relevantLinks: eliminationSourceLinks } =
    getSourceStructureIdsAndRelevantLinks({
      targetRoundNumber,
      linkType: WINNER,
      drawDefinition,
      structureId,
    }) ?? {};
  if (eliminationSourceStructureIds?.length) sourceStructureIds.push(...eliminationSourceStructureIds);

  const { sourceStructureIds: roundRobinSourceStructureIds, relevantLinks: roundRobinSourceLinks } =
    getSourceStructureIdsAndRelevantLinks({
      targetRoundNumber,
      linkType: POSITION,
      drawDefinition,
      structureId,
    }) ?? {};
  if (roundRobinSourceStructureIds?.length) sourceStructureIds.push(...roundRobinSourceStructureIds);

  collectEliminationQualifiers({
    requireCompletedStructures,
    tournamentParticipants,
    assignedParticipantIds,
    eliminationSourceLinks,
    qualifyingParticipantIds,
    qualifyingParticipants,
    returnParticipants,
    drawDefinition,
  });

  collectRoundRobinQualifiers({
    requireCompletedStructures,
    tournamentParticipants,
    assignedParticipantIds,
    qualifyingParticipantIds,
    qualifyingParticipants,
    roundRobinSourceLinks,
    returnParticipants,
    drawDefinition,
  });

  if (qualifyingParticipantIds.length) {
    validAssignmentActions.push(
      definedAttributes({
        qualifyingParticipants: returnParticipants ? qualifyingParticipants : undefined,
        method: QUALIFYING_PARTICIPANT_METHOD,
        type: QUALIFYING_PARTICIPANT,
        qualifyingParticipantIds,
        payload: {
          qualifyingParticipantId: undefined,
          drawPosition,
          structureId,
          drawId,
        },
      }),
    );
  }

  return { validAssignmentActions, sourceStructureIds };
}

function collectEliminationQualifiers({
  requireCompletedStructures,
  tournamentParticipants,
  assignedParticipantIds,
  eliminationSourceLinks,
  qualifyingParticipantIds,
  qualifyingParticipants,
  returnParticipants,
  drawDefinition,
}: {
  assignedParticipantIds: ReadonlySet<string | undefined>;
  tournamentParticipants: HydratedParticipant[];
  qualifyingParticipants: HydratedParticipant[];
  requireCompletedStructures?: boolean;
  qualifyingParticipantIds: string[];
  eliminationSourceLinks: DrawLink[];
  drawDefinition: DrawDefinition;
  returnParticipants?: boolean;
}) {
  for (const sourceLink of eliminationSourceLinks) {
    const structure = drawDefinition.structures?.find(
      (structure: Structure) => structure.structureId === sourceLink.source.structureId,
    );
    if (structure?.stage !== QUALIFYING) continue;

    const structureCompleted = isCompletedStructure({
      structureId: sourceLink.source.structureId,
      drawDefinition,
    });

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
      tournamentParticipants,
      inContext: true,
      structure,
    });

    for (const matchUp of matchUps) {
      const winningSide = matchUp.sides?.find((side) => side?.sideNumber === matchUp.winningSide);
      const relevantSide =
        matchUp.matchUpStatus === BYE ? matchUp.sides?.find(({ participantId }) => participantId) : undefined;

      if (winningSide || relevantSide) {
        const { participantId, participant } = winningSide ?? relevantSide ?? {};
        // once each: a participant who won several matchUps of the source is one qualifier, not several
        if (
          participantId &&
          !assignedParticipantIds.has(participantId) &&
          !qualifyingParticipantIds.includes(participantId)
        ) {
          if (participant && returnParticipants) qualifyingParticipants.push(participant);
          qualifyingParticipantIds.push(participantId);
        }
      }
    }
  }
}

function collectRoundRobinQualifiers({
  requireCompletedStructures,
  tournamentParticipants,
  assignedParticipantIds,
  qualifyingParticipantIds,
  qualifyingParticipants,
  roundRobinSourceLinks,
  returnParticipants,
  drawDefinition,
}: {
  tournamentParticipants: HydratedParticipant[];
  qualifyingParticipants: HydratedParticipant[];
  assignedParticipantIds: ReadonlySet<string | undefined>;
  requireCompletedStructures?: boolean;
  returnParticipants?: boolean;
  drawDefinition: DrawDefinition;
  qualifyingParticipantIds: (string | undefined)[];
  roundRobinSourceLinks: (DrawLink & { source: { finishingPositions?: number[] } })[];
}) {
  for (const sourceLink of roundRobinSourceLinks) {
    const structure = drawDefinition.structures?.find(
      (structure) => structure.structureId === sourceLink.source.structureId,
    );
    if (structure?.stage !== QUALIFYING) continue;

    const structureCompleted = isCompletedStructure({
      structureId: sourceLink.source.structureId,
      drawDefinition,
    });

    if (requireCompletedStructures && !structureCompleted) continue;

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
          const results = firstClassOrExtension({
            element: assignment,
            attribute: 'tally',
            name: TALLY,
          });

          return results ? { participantId, groupOrder: results?.groupOrder } : {};
        })
        .filter(
          ({ groupOrder, participantId }) =>
            participantId &&
            finishingPositions.includes(groupOrder) &&
            !assignedParticipantIds.has(participantId) &&
            !qualifyingParticipantIds.includes(participantId),
        )
        .map(({ participantId }) => participantId) ?? [];

    if (relevantParticipantIds) qualifyingParticipantIds.push(...relevantParticipantIds);

    if (returnParticipants) {
      const relevantParticipantIdSet = new Set(relevantParticipantIds);
      const relevantParticipants = tournamentParticipants.filter(({ participantId }) =>
        relevantParticipantIdSet.has(participantId),
      );
      qualifyingParticipants.push(...relevantParticipants);
    }
  }
}

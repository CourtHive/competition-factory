import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { getQualifiersCount } from '@Query/drawDefinition/getQualifiersCount';
import { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { generateRange, randomPop } from '@Tools/arrays';
import { findStructure } from '@Acquire/findStructure';
import { ensureInt } from '@Tools/ensureInt';

import type { DrawDefinition, Structure } from '@Types/tournamentTypes';

// constants
import {
  INVALID_STAGE,
  NO_DRAW_POSITIONS_AVAILABLE_FOR_QUALIFIERS,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import { CONSOLATION } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';

type QualifierPositionArgs = {
  qualifiersCount?: number;
  random?: () => number;
} & (
  | { drawDefinition: DrawDefinition; structure: Structure; structureId?: string }
  | { drawDefinition: DrawDefinition; structure?: undefined; structureId: string }
  | { drawDefinition: Partial<DrawDefinition>; structure: { stage: typeof CONSOLATION } }
);

export function positionQualifiers<T extends QualifierPositionArgs>(params: T) {
  const { random } = params;
  const stack = 'positionQualifiers';
  const structure = params.structure ?? findStructure(params as Parameters<typeof findStructure>[0]).structure;
  if (!structure) return decorateResult({ result: { error: STRUCTURE_NOT_FOUND }, stack });
  const qualifierDrawPositions: number[] = [];

  if (structure.stage === CONSOLATION) {
    return decorateResult({ result: { error: INVALID_STAGE }, stack });
  }

  const { unplacedRoundQualifierCounts, positionAssignments, roundDrawPositions } = getQualifiersData(params);

  // later rounds first: a later-round qualifier needs a position a BYE has advanced, which a
  // first round qualifier could otherwise take
  const roundNumbers = Object.keys(unplacedRoundQualifierCounts).sort((a, b) => Number(b) - Number(a));
  for (const roundNumber of roundNumbers) {
    const unfilledDrawPositions = positionAssignments
      ?.filter((assignment) => {
        return (
          roundDrawPositions[roundNumber].includes(assignment.drawPosition) &&
          !assignment.participantId &&
          !assignment.qualifier &&
          !assignment.bye
        );
      })
      .map((assignment) => assignment.drawPosition);

    if (unplacedRoundQualifierCounts[roundNumber] > (unfilledDrawPositions?.length ?? 0))
      return decorateResult({
        result: { error: NO_DRAW_POSITIONS_AVAILABLE_FOR_QUALIFIERS },
        context: { unfilledDrawPositions },
        stack,
      });

    generateRange(0, unplacedRoundQualifierCounts[roundNumber]).forEach(() => {
      const drawPosition = randomPop(unfilledDrawPositions, random)!;
      qualifierDrawPositions.push(drawPosition);
      positionAssignments?.forEach((assignment) => {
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
    });
  }

  return { ...SUCCESS, qualifierDrawPositions };
}

export function getQualifiersData({
  drawDefinition,
  structure,
  structureId,
  qualifiersCount: overrideQualifiersCount,
}: any) {
  if (!structure) ({ structure } = findStructure({ drawDefinition, structureId }));
  if (!structureId) ({ structureId } = structure);

  const { positionAssignments } = structureAssignedDrawPositions({ structure });

  const { stage, stageSequence } = structure;

  const { qualifiersCount: derivedQualifiersCount, roundQualifiersCounts: derivedRoundCounts } = getQualifiersCount({
    drawDefinition,
    stageSequence,
    structureId,
    stage,
  });
  const qualifiersCount = derivedQualifiersCount || overrideQualifiersCount || 0;
  // When qualifier count comes from override (no links yet), assign all to round 1
  // eslint-disable-next-line no-nested-ternary
  const roundQualifiersCounts: Record<string, number> | undefined = Object.keys(derivedRoundCounts ?? {}).length
    ? derivedRoundCounts
    : qualifiersCount
      ? { 1: qualifiersCount }
      : {};

  // now figure out which drawPositions are in which rounds
  const trn = roundQualifiersCounts ? Object.keys(roundQualifiersCounts) : [];
  const targetRoundNumbers = trn.map((n) => ensureInt(n));
  const { matchUps } = getAllStructureMatchUps({ structure });
  const { roundProfile } = getRoundMatchUps({ matchUps });
  const roundDrawPositions = Object.assign(
    {},
    ...targetRoundNumbers
      .filter((roundNumber) => roundProfile?.[roundNumber])
      .map((roundNumber) => ({
        [roundNumber]: roundProfile?.[roundNumber]?.drawPositions?.filter(Boolean) ?? [],
      })),
  );

  const assignedQualifierPositions = positionAssignments
    ?.filter((assignment) => assignment.qualifier)
    .map((assignment) => assignment.drawPosition);

  const unplacedQualifiersCount = (qualifiersCount ?? 0) - (assignedQualifierPositions?.length ?? 0);
  const placedQualifiersCount = assignedQualifierPositions?.length;

  const unplacedRoundQualifierCounts = Object.assign(
    {},
    ...targetRoundNumbers.map((roundNumber) => {
      const assignedQualifierPositions = positionAssignments
        ?.filter(
          (assignment) => assignment.qualifier && roundDrawPositions[roundNumber]?.includes(assignment.drawPosition),
        )
        .map((assignment) => assignment.drawPosition);
      return {
        [roundNumber]: (roundQualifiersCounts?.[roundNumber] ?? 0) - (assignedQualifierPositions?.length ?? 0),
      };
    }),
  );

  return {
    unplacedRoundQualifierCounts,
    unplacedQualifiersCount,
    placedQualifiersCount,
    roundQualifiersCounts,
    positionAssignments,
    roundDrawPositions,
    qualifiersCount,
  };
}

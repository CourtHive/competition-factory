import type { AutomatedPositioningConflicts, PositioningConflict } from '@Mutate/drawDefinitions/automatedPositioning';
import { getSeedsCountAndStageEntries, seeding } from '@Mutate/drawDefinitions/structureSeeding';
import { automatedPositioning } from '@Mutate/drawDefinitions/automatedPositioning';
import { positionPagePlayoff } from '@Mutate/drawDefinitions/positionPagePlayoff';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { getQualifiersCount } from '@Query/drawDefinition/getQualifiersCount';
import { decorateResult } from '@Functions/global/decorateResult';
import { writeAdHocRoster } from '@Mutate/structures/adHocRoster';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';
import { getDrawStructures } from '@Acquire/findStructure';

// constants and types
import type { StructureSeedingArgs } from '@Mutate/drawDefinitions/structureSeeding';
import { MAIN, PAGE_PLAYOFF, QUALIFYING, SWISS } from '@Constants/drawDefinitionConstants';
import { STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { Entry, PositionAssignment } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

type StagePreparationArgs = Omit<StructureSeedingArgs, 'structureId'> &
  Omit<Parameters<typeof automatedPositioning>[0], 'structureId'> & {
    automated?: boolean | { seedsOnly: boolean };
    /** the structure to prepare, when several match the stage, stageSequence and roundTarget */
    targetStructureId?: string;
    preparedStructureIds?: string[];
    qualifyingOnly?: boolean;
    qualifiersCount?: number;
  };

export function prepareStage(params: StagePreparationArgs): ResultType & {
  positionAssignments?: PositionAssignment[];
  positioningReport?: any;
  stageEntries?: Entry[];
  structureId?: string;
  seedsCount?: number;
  conflicts?: AutomatedPositioningConflicts;
  /** `conflicts` as entries naming this structure */
  positioningConflicts?: PositioningConflict[];
} {
  const stack = 'prepareStage';

  const { drawDefinition } = params;
  const { structures } = getDrawStructures({
    stageSequence: params.stageSequence || 1,
    roundTarget: params.roundTarget,
    stage: params.stage,
    drawDefinition,
  });

  const preparedStructureIds: string[] = params.preparedStructureIds ?? [];
  const structure = params.targetStructureId
    ? structures?.find(({ structureId }) => structureId === params.targetStructureId)
    : structures?.find(({ structureId }) => !preparedStructureIds.includes(structureId));
  if (!structure) return decorateResult({ result: { error: STRUCTURE_NOT_FOUND }, stack });
  const structureId = structure?.structureId;

  const { seedsCount, stageEntries, seedLimit } = getSeedsCountAndStageEntries({ ...params, structureId });
  if (params.seededParticipants || params.event || params.seedingScaleName) {
    seeding({ ...params, seedsCount, structure, structureId });
  }

  // a MAIN generated before its entries is a shell: nothing is placed, qualifier seats included, until its
  // positioning is generated: qualifier slots are never reserved in advance; the qualifying placeholders, or the
  // qualifiers themselves, are placed when the draw positioning is generated
  const awaitingEntries = params.stage === MAIN && !stageEntries.length;
  // a bare qualifiersCount, with no qualifying structure or placeholder link to record it, is recorded only by the
  // qualifier seats it places: those are placed, and nothing else
  const { qualifiersCount: linkedQualifiersCount = 0 } = getQualifiersCount({
    stageSequence: structure.stageSequence,
    stage: structure.stage,
    drawDefinition,
    structureId,
  });
  const unrecordedQualifiers = awaitingEntries && (params.qualifiersCount ?? 0) > linkedQualifiersCount;
  const doPositioning =
    params.automated !== false &&
    (!awaitingEntries || unrecordedQualifiers) &&
    !isAdHocType(params.drawType) &&
    !(params.qualifyingOnly && params.stage !== QUALIFYING);
  const multipleStructures = (structures?.length || 0) > 1;
  const placeByes = unrecordedQualifiers ? false : params.placeByes;
  const positioningResult = doPositioning
    ? positioning({ ...params, multipleStructures, placeByes, seedLimit, structureId })
    : {};
  if (positioningResult?.error) return decorateResult({ result: positioningResult, stack });

  // an ad hoc structure is generated with its roster (`writeAdHocRoster`): one entry per entrant, and for SWISS one per
  // seat reserved for a qualifier, `{ qualifier: true }` with no participant until the qualifier is placed
  if (!doPositioning && isAdHocType(params.drawType)) {
    const reserved = (positionAssignmentsOf(structure) ?? []).filter((a) => a.qualifier).length;
    const reserveQualifiers = params.drawType === SWISS ? Math.max(0, (params.qualifiersCount || 0) - reserved) : 0;
    writeAdHocRoster({
      tournamentRecord: params.tournamentRecord,
      event: params.event,
      reserveQualifiers,
      drawDefinition,
      structure,
    });
  }

  const residualConflicts: AutomatedPositioningConflicts = positioningResult?.conflicts ?? {};
  const positioningConflicts: PositioningConflict[] = (['qualifierConflicts', 'unseededConflicts'] as const)
    .filter((conflictType) => (residualConflicts[conflictType] ?? 0) > 0)
    .map((conflictType) => ({
      conflictsCount: residualConflicts[conflictType] as number,
      stageSequence: structure.stageSequence,
      stage: structure.stage,
      conflictType,
      structureId,
    }));

  return {
    ...positioningResult,
    positioningConflicts,
    stageEntries,
    structureId,
    seedsCount,
  };
}

function positioning(
  params: Parameters<typeof automatedPositioning>[0] & Pick<StagePreparationArgs, 'automated'>,
): ResultType & {
  conflicts?: AutomatedPositioningConflicts;
  positionAssignments?: PositionAssignment[];
  positioningReport?: any;
} {
  const seedsOnly = typeof params.automated === 'object' && params.automated.seedsOnly;
  if (params.drawType === PAGE_PLAYOFF) return positionPagePlayoff({ ...params, seedsOnly });
  // if { seedsOnly: true } then only seeds and an Byes releated to seeded positions are placed
  const result = automatedPositioning({ ...params, seedsOnly });
  if (result.error) return result;

  const positionAssignments = result?.positionAssignments;
  const positioningReport = result?.positioningReport;

  return { conflicts: result.conflicts, positionAssignments, positioningReport };
}

import { pendingQualifyingLink } from '@Generators/drawDefinitions/links/generateQualifyingLink';
import { resolveRoundTarget, sortByRoundTarget } from '@Helpers/entries/qualifyingRoundTargets';
import type { PositioningConflict } from '@Mutate/drawDefinitions/automatedPositioning';
import structureTemplate from '@Helpers/drawTopology/templates/structureTemplate';
import { decorateResult } from '@Functions/global/decorateResult';
import { mustBeAnArray } from '@Tools/mustBeAnArray';
import { constantToString } from '@Tools/strings';
import { getQualifyingShares, type QualifyingShare } from './qualifyingShares';
import { prepareStage } from './prepareStage';

// constants and types
import { QualifyingProfile, ResultType } from '@Types/factoryTypes';
import type { Entry } from '@Types/tournamentTypes';
import { MISSING_VALUE } from '@Constants/errorConditionConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';

// only does stage perparation unless no qualifyingProfiles are provided and a qualifyingPlaceholder is necessary
export function qualifyingGeneration(params): ResultType & { qualifyingConflicts?: PositioningConflict[] } {
  const {
    qualifyingPlaceholder,
    existingDrawDefinition,
    positioningReports,
    qualifyingProfiles,
    appliedPolicies,
    qualifyingOnly,
    drawDefinition,
    seedingProfile,
    participants,
    structureId,
    tieFormat,
    entries,
    stack,
  } = params;

  // generate qualifying structures
  const generateQualifyingPlaceholder = qualifyingPlaceholder && !qualifyingProfiles?.length && !existingDrawDefinition;
  // the residual conflicts positioning each qualifying structure counted
  let qualifyingConflicts: PositioningConflict[] = [];

  if (qualifyingProfiles) {
    const profileResult = processQualifyingProfiles({
      qualifyingProfiles,
      positioningReports,
      seedingProfile,
      appliedPolicies,
      drawDefinition,
      qualifyingOnly,
      participants,
      entries,
      params,
      stack,
    });
    if (profileResult.error) return profileResult;
    qualifyingConflicts = profileResult.qualifyingConflicts ?? [];
  } else if (structureId && generateQualifyingPlaceholder) {
    // Check if the placeholder was already created by generateNewDrawDefinition
    // (which creates it early so positioning can account for qualifier positions)
    const existingPlaceholder = drawDefinition.structures?.find(
      (s: any) => s.stage === QUALIFYING && !s.matchUps?.length,
    );
    if (!existingPlaceholder) {
      const qualifyingStructure = structureTemplate({
        structureName: constantToString(QUALIFYING),
        stage: QUALIFYING,
        qualifyingOnly,
        tieFormat,
      });
      const pending = pendingQualifyingLink(qualifyingStructure.structureId, structureId, params.qualifiersCount);
      if (pending.error) return pending;
      drawDefinition.structures ??= [];
      drawDefinition.structures.push(qualifyingStructure);
      drawDefinition.links ??= [];
      drawDefinition.links.push(pending.link);
    }
  }

  // complete qualifying generation
  return { qualifyingConflicts, error: undefined };
}

function processQualifyingProfiles({
  qualifyingProfiles,
  positioningReports,
  seedingProfile,
  appliedPolicies,
  drawDefinition,
  qualifyingOnly,
  participants,
  entries,
  params,
  stack,
}): ResultType & { qualifyingConflicts?: PositioningConflict[] } {
  const sequenceSort = (a, b) => (a.stageSequence ?? 1) - (b.stageSequence ?? 1);

  const qualifyingConflicts: PositioningConflict[] = [];
  const preparedStructureIds: string[] = [];

  // profiles sharing a roundTarget share its qualifying pool: each structure is positioned with its share only
  const sharesResult = getQualifyingShares({
    qualifyingGroupMethod: params.qualifyingGroupMethod,
    tournamentRecord: params.tournamentRecord,
    scaleAttributes: params.scaleAttributes,
    splitMethod: params.splitMethod,
    random: params.random,
    qualifyingProfiles,
    drawDefinition,
    qualifyingOnly,
  });
  if (sharesResult.error) return sharesResult;
  const { shares, profileStructureIds } = sharesResult;

  for (const [profileIndex, roundTargetProfile] of sortByRoundTarget<QualifyingProfile>(qualifyingProfiles).entries()) {
    if (!Array.isArray(roundTargetProfile.structureProfiles))
      return decorateResult({
        info: mustBeAnArray('structureProfiles'),
        result: { error: MISSING_VALUE },
        stack,
      });

    const roundTarget = resolveRoundTarget(roundTargetProfile);
    const sortedStructureProfiles = roundTargetProfile.structureProfiles?.toSorted(sequenceSort) ?? [];

    let sequence = 1;
    for (const structureProfile of sortedStructureProfiles) {
      const targetStructureId = profileStructureIds?.get(profileIndex)?.[sequence - 1];
      const share = targetStructureId ? shares?.get(targetStructureId) : undefined;
      const qualifyingStageResult = prepareQualifyingStage(
        {
          structureProfile,
          preparedStructureIds,
          seedingProfile,
          appliedPolicies,
          drawDefinition,
          qualifyingOnly,
          participants,
          roundTarget,
          sequence,
          entries,
          params,
        },
        { share, targetStructureId },
      );

      if (qualifyingStageResult.error) return qualifyingStageResult;

      if (qualifyingStageResult.structureId) {
        preparedStructureIds.push(qualifyingStageResult.structureId);
      }

      sequence += 1;

      if (qualifyingStageResult.positioningConflicts?.length)
        qualifyingConflicts.push(...qualifyingStageResult.positioningConflicts);

      if (qualifyingStageResult.positioningReport?.length)
        positioningReports.push({
          [QUALIFYING]: qualifyingStageResult.positioningReport,
        });
    }
  }

  return { qualifyingConflicts };
}

function prepareQualifyingStage(
  {
    structureProfile,
    preparedStructureIds,
    seedingProfile,
    appliedPolicies,
    drawDefinition,
    qualifyingOnly,
    participants,
    roundTarget,
    sequence,
    entries,
    params,
  },
  { share, targetStructureId }: { share?: QualifyingShare; targetStructureId?: string },
) {
  const {
    qualifyingRoundNumber,
    qualifyingPositions,
    seededParticipants,
    seedingScaleName,
    seedsCount = 0,
    seedByRanking,
    placeByes,
    drawSize,
  } = structureProfile;

  // a parallel structure sees only its share of the pool while it is positioned (the draw is a draft); OPERATOR
  // positions nobody: the operator places from the pool
  const outsideShare = (entry: Entry) =>
    !(entry.entryStage === QUALIFYING && share?.excludedIds.has(entry.participantId));
  const drawEntries = drawDefinition.entries;
  if (share) drawDefinition.entries = drawEntries?.filter(outsideShare);
  try {
    return prepareStage({
      ...params,
      // params.qualifiersCount counts the MAIN positions this qualifying feeds; a qualifying
      // structure's own qualifiers come only from links into it
      qualifiersCount: undefined,
      seedingProfile: structureProfile.seedingProfile ?? seedingProfile,
      stageSequence: sequence,
      qualifyingRoundNumber,
      preparedStructureIds,
      qualifyingPositions,
      seededParticipants,
      stage: QUALIFYING,
      targetStructureId,
      seedingScaleName,
      appliedPolicies,
      drawDefinition,
      qualifyingOnly,
      seedByRanking,
      participants,
      roundTarget,
      seedsCount,
      placeByes,
      drawSize,
      entries: share ? entries?.filter(outsideShare) : entries,
      ...(share?.operator && { automated: false, seedsCount: 0 }),
    });
  } finally {
    if (share) drawDefinition.entries = drawEntries;
  }
}

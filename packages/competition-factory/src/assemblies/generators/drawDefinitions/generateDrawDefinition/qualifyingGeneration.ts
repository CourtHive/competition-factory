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
import type { StagePositioningReport } from '@Mutate/drawDefinitions/automatedPositioning';
import { GenerateDrawDefinitionArgs, QualifyingProfile, ResultType } from '@Types/factoryTypes';
import type { Entry, TieFormat } from '@Types/tournamentTypes';
import { MISSING_VALUE } from '@Constants/errorConditionConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';

// only does stage perparation unless no qualifyingProfiles are provided and a qualifyingPlaceholder is necessary
type StageArgs = Parameters<typeof prepareStage>[0];

type ResolvedKeys = 'seedingProfile' | 'appliedPolicies' | 'participants' | 'drawDefinition';

/** the draw generation's own arguments, with what generation has resolved since: the draw, its policies, its entries */
type QualifyingGenerationArgs = Omit<GenerateDrawDefinitionArgs, ResolvedKeys | 'qualifyingProfiles'> &
  Pick<StageArgs, ResolvedKeys> & {
    positioningReports?: StagePositioningReport[];
    qualifyingProfiles?: QualifyingProfile[];
    /** the generation's arguments as they were given; unread here */
    params?: GenerateDrawDefinitionArgs;
    existingDrawDefinition?: unknown;
    qualifyingPlaceholder?: boolean;
    qualifiersCount?: number;
    tieFormat?: TieFormat;
    structureId?: string;
    entries?: Entry[];
    stack: string;
  };

export function qualifyingGeneration(
  params: QualifyingGenerationArgs,
): ResultType & { qualifyingConflicts?: PositioningConflict[] } {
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

type ProfilesArgs = Pick<
  QualifyingGenerationArgs,
  | 'positioningReports'
  | 'seedingProfile'
  | 'appliedPolicies'
  | 'drawDefinition'
  | 'qualifyingOnly'
  | 'participants'
  | 'entries'
  | 'stack'
> & { qualifyingProfiles: QualifyingProfile[]; params: QualifyingGenerationArgs };

type StructureProfile = QualifyingProfile['structureProfiles'][number];

type QualifyingStageArgs = Pick<
  ProfilesArgs,
  'seedingProfile' | 'appliedPolicies' | 'drawDefinition' | 'qualifyingOnly' | 'participants' | 'entries'
> & {
  structureProfile: StructureProfile;
  params: QualifyingGenerationArgs;
  preparedStructureIds: string[];
  roundTarget?: number;
  sequence: number;
};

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
}: ProfilesArgs): ResultType & { qualifyingConflicts?: PositioningConflict[] } {
  const sequenceSort = (a: StructureProfile, b: StructureProfile) => (a.stageSequence ?? 1) - (b.stageSequence ?? 1);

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
        positioningReports?.push({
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
  }: QualifyingStageArgs,
  { share, targetStructureId }: { share?: QualifyingShare; targetStructureId?: string },
) {
  // the profile's qualifyingRoundNumber and qualifyingPositions shaped the structure when it was generated: nothing
  // that seeds or positions it reads them
  const { seededParticipants, seedingScaleName, seedsCount = 0, seedByRanking, placeByes, drawSize } = structureProfile;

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
      preparedStructureIds,
      // a structure profile's seeded participants are passed on as they were given
      seededParticipants: seededParticipants as StageArgs['seededParticipants'],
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
      // generation hands on the entries it resolved with the draw, declared optional on its result
      entries: (share ? entries?.filter(outsideShare) : entries) as Entry[],
      ...(share?.operator && { automated: false, seedsCount: 0 }),
    });
  } finally {
    if (share) drawDefinition.entries = drawEntries;
  }
}

import { getParallelOrdinals, resolveRoundTarget, sortByRoundTarget } from '@Helpers/entries/qualifyingRoundTargets';
import { generateQualifyingLink } from '@Generators/drawDefinitions/links/generateQualifyingLink';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import structureTemplate from '@Helpers/drawTopology/templates/structureTemplate';
import { decorateResult } from '@Functions/global/decorateResult';
import { coerceEven, isConvertableInteger } from '@Tools/math';
import { feedInQualifyingMatchUps } from '../feedInQualifying';
import { generateRoundRobin } from './roundRobin/roundRobin';
import { constantToString } from '@Tools/strings';
import { treeMatchUps } from './eliminationTree';

// constants and types
import { FEED_IN, POSITION, QUALIFYING, ROUND_ROBIN, WINNER } from '@Constants/drawDefinitionConstants';
import { MISSING_DRAW_SIZE } from '@Constants/errorConditionConstants';
import type { MockQualifyingProfile, MockStructureProfile } from '@Types/mocksTypes';
import { generateTieMatchUps } from '@Helpers/drawTopology/templates/tieMatchUps';
import { DrawLink, type MatchUp, Structure, TieFormat } from '@Types/tournamentTypes';
import type { EventTypeUnion, LinkTypeUnion } from '@Types/tournamentTypes';
import { PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import { ROUND_TARGET } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';

type GenerateQualifyingStructuresArgs = {
  hasExistingDrawDefinition?: boolean;
  appliedPolicies?: PolicyDefinitions;
  qualifyingProfiles: Partial<MockQualifyingProfile>[];
  qualifyingOnly?: boolean;
  tieFormat?: TieFormat;
  drawType?: string;
  idPrefix?: string;
  isMock?: boolean;
  uuids?: string[];
};

export function generateQualifyingStructures({
  hasExistingDrawDefinition,
  qualifyingProfiles,
  appliedPolicies,
  qualifyingOnly,
  tieFormat,
  idPrefix,
  isMock,
  uuids,
}: GenerateQualifyingStructuresArgs): ResultType & {
  qualifyingDrawPositionsCount?: number;
  structures?: Structure[];
  qualifiersCount?: number;
  qualifyingDetails?: any;
  links?: DrawLink[];
  success?: boolean;
} {
  const stack = 'generateQualifyingSTructures';
  const qualifyingDetails: any[] = [];
  const structures: Structure[] = [];
  const links: DrawLink[] = [];

  // profiles sharing a roundTarget are parallel qualifying structures into that MAIN round, told apart by a letter
  const ordinals = getParallelOrdinals(qualifyingProfiles);
  // keyed by position, not by profile: the same profile object may be given twice
  const sortedOrdinals = sortByRoundTarget(qualifyingProfiles.map((profile, index) => ({ ...profile, index }))).map(
    ({ index }) => ordinals[index],
  );

  const sequenceSort = (a: MockStructureProfile, b: MockStructureProfile) =>
    (a.stageSequence ?? 1) - (b.stageSequence ?? 1);

  let qualifyingDrawPositionsCount = 0,
    totalQualifiersCount = 0,
    finishingPositions;

  for (const [profileIndex, roundTargetProfile] of sortByRoundTarget(qualifyingProfiles).entries()) {
    const structureProfiles = roundTargetProfile.structureProfiles ?? [];
    const roundTarget = resolveRoundTarget(roundTargetProfile);
    const parallelLetter = letterOf(sortedOrdinals[profileIndex]);

    let stageSequence = 1,
      targetRoundQualifiersCount = 0,
      finalQualifyingRoundNumber,
      finalQualifyingStructureId,
      linkType;

    for (const structureProfile of structureProfiles.toSorted(sequenceSort)) {
      const profileResult: any = processStructureProfile({
        structureProfile,
        qualifyingProfiles,
        structureProfiles,
        hasExistingDrawDefinition,
        parallelLetter,
        appliedPolicies,
        qualifyingOnly,
        stageSequence,
        roundTarget,
        tieFormat,
        idPrefix,
        isMock,
        uuids,
        stack,
        finalQualifyingStructureId,
        finalQualifyingRoundNumber,
        qualifyingDrawPositionsCount,
        targetRoundQualifiersCount,
        finishingPositions,
        linkType,
        links,
        structures,
      });

      if (profileResult.error) return profileResult;

      ({
        qualifyingDrawPositionsCount,
        targetRoundQualifiersCount,
        finalQualifyingStructureId,
        finalQualifyingRoundNumber,
        finishingPositions,
        linkType,
        stageSequence,
      } = profileResult);
    }

    totalQualifiersCount += targetRoundQualifiersCount;
    qualifyingDetails.push({
      qualifiersCount: targetRoundQualifiersCount,
      finalQualifyingRoundNumber,
      finalQualifyingStructureId,
      finishingPositions,
      roundTarget,
      linkType,
    });
  }

  return {
    qualifiersCount: totalQualifiersCount,
    qualifyingDrawPositionsCount,
    qualifyingDetails,
    structures,
    ...SUCCESS,
    links,
  };
}

/** what each qualifying profile's final structure feeds into the MAIN structure */
export type QualifyingDetail = {
  finalQualifyingStructureId?: string;
  finalQualifyingRoundNumber?: number;
  finishingPositions?: number[];
  linkType?: LinkTypeUnion;
  qualifiersCount: number;
  roundTarget: number;
};

type ProcessStructureProfileArgs = {
  structureProfile: MockStructureProfile;
  qualifyingProfiles: Partial<MockQualifyingProfile>[];
  structureProfiles: MockStructureProfile[];
  hasExistingDrawDefinition?: boolean;
  appliedPolicies?: PolicyDefinitions;
  parallelLetter: string;
  qualifyingOnly?: boolean;
  stageSequence: number;
  roundTarget: number;
  tieFormat?: TieFormat;
  idPrefix?: string;
  isMock?: boolean;
  uuids?: string[];
  stack: string;
  finalQualifyingStructureId?: string;
  finalQualifyingRoundNumber?: number;
  qualifyingDrawPositionsCount: number;
  targetRoundQualifiersCount: number;
  finishingPositions?: number[];
  linkType?: LinkTypeUnion;
  links: DrawLink[];
  structures: Structure[];
};

function processStructureProfile({
  structureProfile,
  qualifyingProfiles,
  structureProfiles,
  hasExistingDrawDefinition,
  parallelLetter,
  appliedPolicies,
  qualifyingOnly,
  stageSequence,
  roundTarget,
  tieFormat,
  idPrefix,
  isMock,
  uuids,
  stack,
  finalQualifyingStructureId,
  finalQualifyingRoundNumber,
  qualifyingDrawPositionsCount,
  targetRoundQualifiersCount,
  finishingPositions,
  linkType,
  links,
  structures,
}: ProcessStructureProfileArgs) {
  const { qualifyingRoundNumber, structureOptions, matchUpFormat, structureName, structureId, drawType } =
    structureProfile;
  const isFeedIn = drawType === FEED_IN;
  // a FEED_IN qualifying structure takes any size: 13 positions is 8 in round 1 with 4 and 1 fed
  const profileDrawSize = structureProfile.drawSize || structureProfile.participantsCount;
  let drawSize = isFeedIn ? profileDrawSize : coerceEven(profileDrawSize);
  const matchUpType = structureProfile.matchUpType;

  // a FEED_IN derives its qualifiers from qualifyingRoundNumber itself: its rounds do not all halve
  const qualifyingPositions =
    structureProfile.qualifyingPositions ||
    (!isFeedIn && deriveQualifyingPositions({ drawSize: drawSize!, qualifyingRoundNumber })) ||
    undefined;

  if (!isConvertableInteger(drawSize)) {
    return decorateResult({ result: { error: MISSING_DRAW_SIZE }, stack });
  }

  // parallel qualifying structures into one round: Qualifying 1A-1, Qualifying 1B-1
  const roundTargetName = qualifyingProfiles.length > 1 ? `${roundTarget}${parallelLetter}-` : '';
  const stageSequenceName = structureProfiles.length > 1 || roundTargetName ? stageSequence : '';
  const qualifyingStructureName =
    structureName ||
    (roundTargetName || stageSequenceName
      ? `${constantToString(QUALIFYING)} ${roundTargetName}${stageSequenceName}`
      : constantToString(QUALIFYING));

  let roundLimit: number | undefined, structure, matchUps;

  if (drawType === ROUND_ROBIN) {
    const rrResult = generateRoundRobin({
      structureName: structureProfile.structureName || qualifyingStructureName,
      structureId: structureId || uuids?.pop(),
      hasExistingDrawDefinition,
      stage: QUALIFYING,
      structureOptions,
      appliedPolicies,
      qualifyingOnly,
      stageSequence,
      matchUpType: matchUpType as EventTypeUnion | undefined,
      roundTarget,
      tieFormat,
      drawSize: drawSize!,
      idPrefix,
      isMock,
      uuids,
    });
    if (rrResult.error) return decorateResult({ result: rrResult, stack });
    targetRoundQualifiersCount = rrResult.groupCount;
    roundLimit = rrResult.maxRoundNumber;
    structure = rrResult.structures[0];
    finishingPositions = [1];
  } else {
    const generated = (isFeedIn ? feedInQualifyingMatchUps : treeMatchUps)({
      qualifyingRoundNumber,
      qualifyingPositions,
      matchUpType,
      drawSize: drawSize!,
      idPrefix,
      isMock,
      uuids,
    });
    if ('error' in generated && generated.error) return decorateResult({ result: generated, stack });
    ({ drawSize, matchUps, roundLimit } = generated);

    structure = structureTemplate({
      structureName: structureProfile.structureName || qualifyingStructureName,
      structureId: structureId || uuids?.pop(),
      qualifyingRoundNumber: roundLimit,
      hasExistingDrawDefinition,
      stage: QUALIFYING,
      qualifyingOnly,
      matchUpFormat,
      stageSequence,
      matchUpType,
      roundLimit,
      tieFormat,
      matchUps,
    });

    if (roundTarget) {
      setFirstClassOrExtension({
        element: structure,
        attribute: 'roundTarget',
        name: ROUND_TARGET,
        value: roundTarget,
      });
    }

    targetRoundQualifiersCount = matchUps?.filter((m: MatchUp) => m.roundNumber === roundLimit)?.length || 0;
  }

  if (stageSequence > 1) {
    const { link } = generateQualifyingLink({
      sourceStructureId: finalQualifyingStructureId,
      sourceRoundNumber: finalQualifyingRoundNumber,
      targetStructureId: structure.structureId,
      finishingPositions: linkType === POSITION ? [1] : undefined,
      linkType,
    });
    links.push(link);
    qualifyingDrawPositionsCount += (drawSize || 0) - targetRoundQualifiersCount;
  } else {
    qualifyingDrawPositionsCount += drawSize || 0;
  }

  linkType = drawType === ROUND_ROBIN ? POSITION : WINNER;
  finalQualifyingStructureId = structure.structureId;
  finalQualifyingRoundNumber = roundLimit;

  if (tieFormat) {
    matchUps = getAllStructureMatchUps({ structure })?.matchUps ?? [];
    matchUps?.forEach((m: MatchUp) => {
      const { tieMatchUps } = generateTieMatchUps({ tieFormat, matchUp: m, isMock });
      Object.assign(m, { tieMatchUps, matchUpType });
    });
  }

  structures.push(structure);
  stageSequence += 1;

  return {
    qualifyingDrawPositionsCount,
    targetRoundQualifiersCount,
    finalQualifyingStructureId,
    finalQualifyingRoundNumber,
    finishingPositions,
    stageSequence,
    linkType,
  };
}

/** A parallel qualifying structure's letter: 1 is A, 2 is B; none for a structure alone in its round. */
function letterOf(ordinal?: number): string {
  return ordinal ? String.fromCodePoint(64 + ordinal) : '';
}

function deriveQualifyingPositions({
  drawSize,
  qualifyingRoundNumber,
}: {
  drawSize: number;
  qualifyingRoundNumber?: number;
}) {
  let qualifyingPositions = drawSize;
  let divisionsCount = 0;

  while (divisionsCount < (qualifyingRoundNumber ?? 0)) {
    qualifyingPositions = Math.floor(qualifyingPositions / 2);
    divisionsCount += 1;
  }
  return qualifyingPositions;
}

import { buildIndividualIdsMap, getSharedIndividualConflicts } from '@Query/participants/individualParticipantIds';
import { addVoluntaryConsolationStructure } from '@Mutate/drawDefinitions/addVoluntaryConsolationStructure';
import { resolveDrawCompositionOverrides } from '@Query/drawDefinition/getDrawCompositionConstraints';
import { remapDrawDefinitionMatchUpIds } from '@Mutate/drawDefinitions/remapDrawDefinitionMatchUpIds';
import { addPlayoffStructures } from '@Generators/drawDefinitions/structures/addPlayoffStructures';
import { checkDrawCompositionLimits } from '@Query/drawDefinition/checkDrawCompositionLimits';
import type { PositioningConflict, StagePositioningReport } from '@Mutate/drawDefinitions/automatedPositioning';
import { hydrateRoundNames } from '@Mutate/drawDefinitions/hydrateRoundNames';
import { getDrawFormat } from '@Generators/drawDefinitions/getDrawFormat';
import { nonTeamTieFormatRefusal, storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { getParticipants } from '@Query/participants/getParticipants';
import { decorateResult } from '@Functions/global/decorateResult';
import { withDraftWrites } from '@Global/state/withDraftWrites';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';
import { generateOrGetExisting } from './generateOrGetExisting';
import { entriesNotPlacedWarnings } from './entriesNotPlaced';
import { qualifyingGeneration } from './qualifyingGeneration';
import { drawIdPoolsRefusal, withDrawIdPools } from '@Tools/drawIdPools';
import { constantToString } from '@Tools/strings';
import {
  getFilteredEntries,
  validateAndDeriveDrawValues,
} from '@Generators/drawDefinitions/validateAndDeriveDrawValues';

// constants and types
import { GenerateDrawDefinitionArgs, ResultType, WithPlayoffsArgs } from '@Types/factoryTypes';
import { DIRECT_ACCEPTANCE, DIRECT_ENTRY_STATUSES } from '@Constants/entryStatusConstants';
import { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import type { DrawTypeUnion, Participant } from '@Types/tournamentTypes';
import { POLICY_TYPE_ROUND_NAMING } from '@Constants/policyConstants';
import { LOSER, MAIN } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  ErrorType,
  INVALID_STAGE,
  INVALID_VALUES,
  SHARED_INDIVIDUAL_PARTICIPANT,
} from '@Constants/errorConditionConstants';

/**
 * Builds on a draft (the caller attaches the result later), so whatever the mutate helpers it builds with announce
 * is discarded with the draft (`withDraftWrites`): no notice for a draw that is not attached reaches a subscriber,
 * and the loaded record is not stamped as modified.
 */
export function generateDrawDefinition(
  params: GenerateDrawDefinitionArgs,
): ReturnType<typeof generateDrawDefinitionDraft> {
  // a tieFormat, tieFormatName or tieFormatId for a draw that is not TEAM is refused: it neither outranks the
  // matchUpFormat nor is silently dropped
  const eventType = params.event?.eventType;
  const tieFormatRefusal = nonTeamTieFormatRefusal(params, eventType, params.matchUpType ?? eventType);
  if (tieFormatRefusal) return decorateResult({ result: tieFormatRefusal, stack: 'generateDrawDefinition' });

  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal(params);
  if (storedRefusal) return decorateResult({ result: storedRefusal, stack: 'generateDrawDefinition' });
  // structure, matchUp and collection ids come from their own pools; the single `uuids` pool that fed all three is
  // refused. The pools are copies: a structure or matchUp pool too short for the draw refuses once generation ends,
  // before the caller attaches anything
  const poolsRefusal = drawIdPoolsRefusal(params);
  if (poolsRefusal) return decorateResult({ result: poolsRefusal, stack: 'generateDrawDefinition' });

  const resolution = resolveDrawCompositionOverrides(params);
  if (resolution.error) return { error: resolution.error };
  const tieFormatUuids = params.tieFormatUuids?.slice();
  return withDrawIdPools(params, () =>
    withDraftWrites(() =>
      generateDrawDefinitionDraft({ ...params, tieFormatUuids, tournamentRecord: resolution.tournamentRecord }),
    ),
  );
}

function generateDrawDefinitionDraft(params: GenerateDrawDefinitionArgs): ResultType & {
  existingDrawDefinition?: boolean;
  drawDefinition?: DrawDefinition;
  /** the residual conflicts positioning each qualifying structure counted, one entry per structure and kind */
  qualifyingConflicts?: PositioningConflict[];
  positioningReports?: StagePositioningReport[];
  structureId?: string;
  success?: boolean;
  error?: ErrorType;
  /** the residual conflicts positioning the MAIN structure counted, one entry per kind */
  conflicts?: PositioningConflict[];
} {
  const { voluntaryConsolation, withPlayoffs, targetMatchUpIds, tournamentRecord, event } = params;
  const stack = 'generateDrawDefinition';

  // a draw is generated from its MAIN stage: a `stage` other than MAIN reached the structure generators and surfaced as
  // a STRUCTURE_NOT_FOUND nobody could act on (NOC-717). A qualifying-only draw is qualifyingOnly + qualifyingProfiles
  const stage = params.stage;
  if (stage && stage !== MAIN) {
    return decorateResult({
      info: 'generate a qualifying-only draw with qualifyingOnly and qualifyingProfiles',
      result: { error: INVALID_STAGE },
      context: { stage },
      stack,
    });
  }

  // get participants both for entry validation and for automated placement
  // automated placement requires them to be "inContext" for avoidance policies to work
  // without a tournament record there are no participants: the draw is generated from the event's entries alone
  const { participants, participantMap } = tournamentRecord
    ? getParticipants({
        withIndividualParticipants: true,
        convertExtensions: true,
        internalUse: true,
        tournamentRecord,
      })
    : {};

  const eventEntries = getFilteredEntries(event?.entries) ?? [];

  const validDerivedResult = validateAndDeriveDrawValues({
    ...params, // order is important here
    participantMap,
    participants,
    eventEntries,
  });
  if (validDerivedResult.error) return decorateResult({ result: validDerivedResult, stack });
  const { appliedPolicies, policyDefinitions, drawSize, drawType, enforceGender, seedingProfile } = validDerivedResult;

  // In any bracketed draw the entrants form a committed field in which any two of them may be
  // drawn against each other, so two entrants sharing an individual can produce a matchUp where one
  // person is on both sides. Refused here, where the drawType is known. AD_HOC types are exempt:
  // their entries are a roster rather than a field, and pairing them is what generation decides.
  // resolved the same way generateOrGetExisting resolves them, so the guard judges the entries the
  // draw will actually contain rather than every entry on the event, and narrowed to the entries
  // that form the competing field -- an ALTERNATE is a waiting list and conflicts only on promotion
  const drawEntrants = (params.drawEntries ?? eventEntries).filter(({ entryStatus }) =>
    DIRECT_ENTRY_STATUSES.includes(entryStatus ?? DIRECT_ACCEPTANCE),
  );
  const sharedIndividualConflicts = getEntrantSharedIndividualConflicts({
    participantIds: drawEntrants.map(({ participantId }) => participantId),
    participants,
    drawType,
  });
  if (sharedIndividualConflicts.length) {
    return decorateResult({
      result: { error: SHARED_INDIVIDUAL_PARTICIPANT },
      context: { conflictingPairs: sharedIndividualConflicts, drawType },
      stack,
    });
  }

  const eventType = event?.eventType;
  const matchUpType = params.matchUpType ?? eventType;

  const drawFormatResult = getDrawFormat({
    ...params,
    policyDefinitions,
    appliedPolicies,
    enforceGender,
    matchUpType,
    eventType,
  });
  if (drawFormatResult.error) return decorateResult({ result: drawFormatResult, stack });
  const { matchUpFormat, tieFormat } = drawFormatResult;

  const invalidDrawId = params.drawId && typeof params.drawId !== 'string';
  if (invalidDrawId) return decorateResult({ result: { error: INVALID_VALUES }, stack });

  const genResult = generateOrGetExisting({
    ...params, // order is important here
    policyDefinitions,
    tournamentRecord,
    appliedPolicies,
    matchUpFormat,
    seedingProfile,
    participants,
    eventEntries,
    matchUpType,
    tieFormat,
    drawSize,
    drawType,
    event,
  });
  if (genResult.error) return decorateResult({ result: genResult, stack });
  const {
    existingDrawDefinition,
    positioningReports,
    drawDefinition,
    structureId,
    conflicts,
    entries,
    entriesNotPlaced,
  } = genResult;
  if (!drawDefinition) return decorateResult({ result: { error: INVALID_VALUES }, stack });

  // generate qualifying structures
  const qGenResult = qualifyingGeneration({
    ...params,
    existingDrawDefinition,
    positioningReports,
    appliedPolicies,
    drawDefinition,
    seedingProfile,
    participants,
    structureId,
    entries,
    params,
    stack,
  });
  if (qGenResult.error) return qGenResult;
  const { qualifyingConflicts } = qGenResult;

  drawDefinition.drawName = params.drawName ?? (drawType && constantToString(drawType));

  if (drawSize && typeof voluntaryConsolation === 'object' && drawSize >= 4) {
    addVoluntaryConsolationStructure({
      ...voluntaryConsolation,
      drawDefinition,
      matchUpType,
    });
  }

  // Recursive playoff generation:
  // withPlayoffs.roundPlayoffs allows arbitrary nesting of playoff structures.
  // Each level calls addPlayoffStructures on a source structure, then inspects
  // newly created LOSER links to discover target structureIds for the next level.
  // A flat withPlayoffs (no roundPlayoffs) still works as before — single level only.
  if (withPlayoffs && structureId) {
    const playoffResult = applyPlayoffsRecursive({
      withPlayoffs,
      tournamentRecord,
      drawDefinition,
      structureId,
      event,
      idPrefix: params.idPrefix,
      isMock: params.isMock,
    });
    if (playoffResult?.error) return decorateResult({ result: playoffResult, stack });
  }

  if (params.hydrateRoundNames) {
    const roundNamingPolicy = appliedPolicies?.[POLICY_TYPE_ROUND_NAMING];
    if (roundNamingPolicy) hydrateRoundNames({ drawDefinition, appliedPolicies });
  }

  if (targetMatchUpIds?.length) {
    const remapResult = remapDrawDefinitionMatchUpIds({ targetMatchUpIds, drawDefinition });
    if (remapResult.error) return decorateResult({ result: remapResult, stack });
  }

  const limitsResult = checkDrawCompositionLimits({
    tournamentRecord,
    event,
    drawDefinition,
    constraintOverrides: params.constraintOverrides,
  });
  if (limitsResult.error) return limitsResult;

  // the entries generation left out because their stage was full: generation goes on, and says so
  const warnings = entriesNotPlacedWarnings({ entriesNotPlaced, drawDefinition });

  return {
    existingDrawDefinition: !!existingDrawDefinition,
    qualifyingConflicts,
    positioningReports,
    drawDefinition,
    structureId,
    ...SUCCESS,
    conflicts,
    ...(warnings.length ? { warnings } : {}),
  };
}

/**
 * Recursively create playoff structures from a WithPlayoffsArgs tree.
 *
 * At each level:
 * 1. Snapshot existing LOSER links from the source structureId.
 * 2. Call addPlayoffStructures() which mutates drawDefinition.links in place
 *    (via attachPlayoffStructures) to add new structures and LOSER links.
 * 3. Diff links before/after to discover newly created LOSER links and their
 *    target structureIds.
 * 4. For each entry in roundPlayoffs, match the key (a source round number)
 *    to the corresponding new link's target structureId and recurse.
 *
 * This enables COMPASS-like topologies in a single generateDrawDefinition() call:
 *
 *   withPlayoffs: {
 *     roundProfiles: [{ 1: 1 }, { 2: 1 }],         // East → West (R1), North (R2)
 *     roundPlayoffs: {
 *       1: {                                         // West's children:
 *         roundProfiles: [{ 1: 1 }],                 //   West → South (R1)
 *         roundPlayoffs: {
 *           1: { roundProfiles: [{ 1: 1 }] },        //   South → Southeast (R1)
 *         },
 *       },
 *       2: { roundProfiles: [{ 1: 1 }] },            // North → Northwest (R1)
 *     },
 *   }
 */
function applyPlayoffsRecursive({
  withPlayoffs,
  drawDefinition,
  structureId,
  ...rest
}: {
  withPlayoffs: WithPlayoffsArgs;
  drawDefinition: DrawDefinition;
  tournamentRecord?: Tournament;
  structureId: string;
  idPrefix?: string;
  isMock?: boolean;
  event?: Event;
}): ReturnType<typeof addPlayoffStructures> {
  const { roundPlayoffs, ...playoffParams } = withPlayoffs;

  // Track which LOSER links exist BEFORE this call so we can diff after
  const linksBefore = new Set(
    drawDefinition.links
      ?.filter((l) => l.linkType === LOSER && l.source?.structureId === structureId)
      .map((l) => l.source?.roundNumber) ?? [],
  );

  // Add playoff structures for the current level
  const result = addPlayoffStructures({
    ...playoffParams,
    drawDefinition,
    structureId,
    ...rest,
  });
  if (result?.error) return result;

  // Process recursive child playoffs keyed by source round number
  if (roundPlayoffs) {
    // Find newly created LOSER links from this structureId
    const newLinks =
      drawDefinition.links?.filter(
        (l) => l.linkType === LOSER && l.source?.structureId === structureId && !linksBefore.has(l.source?.roundNumber),
      ) ?? [];

    for (const [roundStr, childPlayoffs] of Object.entries(roundPlayoffs)) {
      const roundNumber = Number(roundStr);
      const link = newLinks.find((l) => l.source?.roundNumber === roundNumber);
      if (link) {
        const childResult = applyPlayoffsRecursive({
          withPlayoffs: childPlayoffs,
          structureId: link.target?.structureId,
          drawDefinition,
          ...rest,
        });
        if (childResult?.error) return childResult;
      }
    }
  }

  return result;
}

/**
 * Entrant pairs that share an individual, for draw types whose entrants form a committed field.
 *
 * Returns an empty array for AD_HOC types, where entries are a roster and overlapping PAIRs are the
 * point -- one person may partner several others over an evening. Generation there pairs only legal
 * opponents instead.
 */
function getEntrantSharedIndividualConflicts({
  participantIds,
  participants,
  drawType,
}: {
  participantIds: string[];
  participants?: Participant[];
  drawType?: DrawTypeUnion;
}): string[][] {
  if (isAdHocType(drawType)) return [];
  return getSharedIndividualConflicts({
    individualIdsMap: buildIndividualIdsMap(participants),
    participantIds,
  });
}

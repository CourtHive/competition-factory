import { generateQualifyingStructures } from '@Generators/drawDefinitions/drawTypes/generateQualifyingStructures';
import { generateQualifyingLink } from '@Generators/drawDefinitions/links/generateQualifyingLink';
import { isSanctionLimitedStatus } from '@Query/drawDefinition/checkSanctionedEntryLimits';
import { addDrawEntry } from '@Mutate/drawDefinitions/entryGovernor/addDrawEntries';
import { checkQualifyingEntriesFit } from './checkQualifyingEntriesFit';
import { entryNotPlaced } from './entriesNotPlaced';

// constants and types
import type { DrawDefinition, Entry, Event, Structure, Tournament } from '@Types/tournamentTypes';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { EntryNotPlaced, GenerateDrawDefinitionArgs, ResultType } from '@Types/factoryTypes';
import type { setUpDrawGeneration } from './setUpDrawGeneration';

type ExistingDrawArgs = Pick<
  GenerateDrawDefinitionArgs,
  | 'event'
  | 'tournamentRecord'
  | 'ignoreStageSpace'
  | 'appliedPolicies'
  | 'qualifyingOnly'
  | 'drawEntries'
  | 'tieFormat'
  | 'idPrefix'
  | 'isMock'
  | 'qualifyingProfiles'
  | 'uuids'
> &
  Pick<
    ReturnType<typeof setUpDrawGeneration>,
    'existingQualifyingPlaceholderStructureId' | 'structureId' | 'drawDefinition'
  > & { eventQualifyingEntries?: Entry[] };

export function processExistingDrawDefinition(params: ExistingDrawArgs): ResultType & {
  entriesNotPlaced?: EntryNotPlaced[];
  structureId?: string;
  drawDefinition?: DrawDefinition;
} {
  // The caller selects this path only when setup returned the existing draw.
  const drawDefinition: DrawDefinition = params.drawDefinition!;
  const {
    existingQualifyingPlaceholderStructureId,
    eventQualifyingEntries,
    ignoreStageSpace,
    appliedPolicies,
    qualifyingOnly,
    drawEntries,
    structureId,
    tieFormat,
    idPrefix,
    isMock,
    event,
  } = params;

  const qualifyingProfiles = params.qualifyingProfiles;
  const qualifyingResult = qualifyingProfiles?.length
    ? generateQualifyingStructures({
        hasExistingDrawDefinition: true,
        uuids: params.uuids,
        qualifyingProfiles,
        appliedPolicies,
        qualifyingOnly,
        tieFormat,
        idPrefix,
        isMock,
      })
    : undefined;

  if (qualifyingResult?.error) {
    return qualifyingResult;
  }

  // explicit QUALIFYING drawEntries must fit the qualifying structures: refused before anything is written
  const fitResult = checkQualifyingEntriesFit({
    existingQualifyingPlaceholderStructureId,
    qualifyingStructures: qualifyingResult?.structures,
    ignoreStageSpace,
    stack: 'processExistingDrawDefinition',
    drawDefinition,
    drawEntries,
  });
  if (fitResult.error) return fitResult;

  drawDefinition.structures = drawDefinition.structures?.filter(
    ({ structureId }) => structureId !== existingQualifyingPlaceholderStructureId,
  );
  const surviving = new Set((drawDefinition.structures ?? []).map((s) => s.structureId));
  drawDefinition.links = drawDefinition.links?.filter(
    ({ source }) =>
      source.structureId !== existingQualifyingPlaceholderStructureId && surviving.has(source.structureId),
  );

  const { qualifyingDrawPositionsCount, qualifyingDetails } = qualifyingResult ?? {};

  if (qualifyingDrawPositionsCount) {
    if (qualifyingResult?.structures) {
      drawDefinition.structures?.push(...qualifyingResult.structures);
    }
    if (qualifyingResult?.links) {
      drawDefinition.links?.push(...qualifyingResult.links);
    }
  }

  const mainStructure = drawDefinition.structures?.find(
    ({ stage, stageSequence }) => stage === MAIN && stageSequence === 1,
  );
  // Qualifier counts are derived from structures and links

  // explicit drawEntries have been checked to fit; the event's QUALIFYING entries are taken first N, the rest warned
  const entriesResult = addEntries({
    drawEntries: drawEntries ?? eventQualifyingEntries,
    tournamentRecord: params.tournamentRecord,
    drawDefinition,
    event,
  });
  if (entriesResult.error) return entriesResult;
  const qResult = processQualifyingDetails({ mainStructure, qualifyingDetails, drawDefinition });
  if (qResult.error) return qResult;

  return { drawDefinition, structureId, entriesNotPlaced: entriesResult.entriesNotPlaced };
}

type AddEntriesArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  drawEntries?: Entry[];
  event?: Event;
};

function addEntries({ tournamentRecord, drawDefinition, drawEntries, event }: AddEntriesArgs): ResultType & {
  entriesNotPlaced?: EntryNotPlaced[];
} {
  // QUALIFYING entries left out for want of a place: reported as an ENTRIES_NOT_PLACED warning
  const entriesNotPlaced: EntryNotPlaced[] = [];
  for (const entry of (drawEntries ?? []).filter(({ entryStage }) => entryStage === QUALIFYING)) {
    // tournamentRecord and event resolve the sanctioning constraints addDrawEntry applies
    const entryData = {
      ...entry,
      entryStage: entry.entryStage ?? MAIN,
      tournamentRecord,
      drawDefinition,
      event,
    };
    // other errors are ignored (EXISTING_PARTICIPANT), except for an entry whose status the sanction bounds, which
    // is never dropped: generateOrGetExisting refuses entries over the sanctioned limits before generating, so this
    // is a backstop
    const result = addDrawEntry(entryData);
    if (result.error && isSanctionLimitedStatus({ tournamentRecord, entryStatus: entry.entryStatus, event }))
      return result;

    const notPlaced = entryNotPlaced({ entry: entryData, result });
    if (notPlaced) entriesNotPlaced.push(notPlaced);
  }
  return { error: undefined, entriesNotPlaced };
}

function processQualifyingDetails({
  mainStructure,
  qualifyingDetails,
  drawDefinition,
}: {
  mainStructure?: Structure;
  qualifyingDetails?;
  drawDefinition: DrawDefinition;
}): ResultType {
  for (const qualifyingDetail of qualifyingDetails ?? []) {
    const {
      finalQualifyingRoundNumber: qualifyingRoundNumber,
      finalQualifyingStructureId: qualifyingStructureId,
      roundTarget: targetEntryRound,
      finishingPositions,
      linkType,
    } = qualifyingDetail;

    const link =
      mainStructure &&
      generateQualifyingLink({
        targetStructureId: mainStructure.structureId,
        sourceStructureId: qualifyingStructureId,
        sourceRoundNumber: qualifyingRoundNumber,
        finishingPositions,
        targetEntryRound,
        linkType,
      })?.link;
    // TODO(B10): An empty qualifying group produces a missing-source error outside link, so the draw is returned anyway.
    if (link?.error) return link;

    if (link) {
      drawDefinition.links ??= [];
      drawDefinition.links.push(link);
    }
  }

  return { error: undefined };
}

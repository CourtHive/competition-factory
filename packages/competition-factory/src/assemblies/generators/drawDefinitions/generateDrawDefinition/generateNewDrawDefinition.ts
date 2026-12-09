import { generateDrawTopologyDraft } from '@Generators/drawDefinitions/generateDrawTypeAndModifyDrawDefinition';
import type { AutomatedPositioningConflicts, PositioningConflict } from '@Mutate/drawDefinitions/automatedPositioning';
import { pendingQualifyingLink } from '@Generators/drawDefinitions/links/generateQualifyingLink';
import { isSanctionLimitedStatus } from '@Query/drawDefinition/checkSanctionedEntryLimits';
import type { StagePositioningReport } from '@Mutate/drawDefinitions/automatedPositioning';
import { addDrawEntry } from '@Mutate/drawDefinitions/entryGovernor/addDrawEntries';
import structureTemplate from '@Helpers/drawTopology/templates/structureTemplate';
import { getQualifiersCount } from '@Query/drawDefinition/getQualifiersCount';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { checkQualifyingEntriesFit } from './checkQualifyingEntriesFit';
import type { GenerateOrGetExisting } from './generateOrGetExisting';
import type { setUpDrawGeneration } from './setUpDrawGeneration';
import { getStageEntries } from '@Query/drawDefinition/stageGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';
import { entryNotPlaced } from './entriesNotPlaced';
import { constantToString } from '@Tools/strings';
import { generateAdHoc } from './generateAdHoc';
import { prepareStage } from './prepareStage';
import { ensureInt } from '@Tools/ensureInt';

// constants and types
import { DIRECT_ENTRY_STATUSES, WITHDRAWN } from '@Constants/entryStatusConstants';
import { INSUFFICIENT_DRAW_POSITIONS } from '@Constants/errorConditionConstants';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { EntryNotPlaced, GenerateDrawDefinitionArgs, ResultType } from '@Types/factoryTypes';
import type { DrawDefinition, Entry } from '@Types/tournamentTypes';

type AddEntriesArgs = Pick<
  GenerateDrawDefinitionArgs,
  'ignoreStageSpace' | 'tournamentRecord' | 'drawEntries' | 'drawType' | 'qualifyingOnly' | 'event'
> & { entries: Entry[]; drawDefinition: DrawDefinition; suppressDuplicateEntries?: boolean };

/** generateOrGetExisting's params, with the set-up draw and the entries it resolved */
type GenerateNewDrawDefinitionArgs = GenerateOrGetExisting &
  Omit<ReturnType<typeof setUpDrawGeneration>, 'error' | 'info' | 'success' | 'drawDefinition'> & {
    drawDefinition: DrawDefinition;
    entries: Entry[];
  };

export function generateNewDrawDefinition(params: GenerateNewDrawDefinitionArgs): ResultType & {
  entriesNotPlaced?: EntryNotPlaced[];
  drawDefinition?: DrawDefinition;
  positioningReports?: StagePositioningReport[];
  structureId?: string;
  conflicts?: AutomatedPositioningConflicts;
  positioningConflicts?: PositioningConflict[];
} {
  const drawTypeResult = generateDrawTopologyDraft(params);
  if (drawTypeResult.error) return drawTypeResult;
  // A successful topology build returns its populated draft.
  const drawDefinition = drawTypeResult.drawDefinition!;

  const {
    suppressDuplicateEntries = true,
    tournamentRecord,
    ignoreStageSpace,
    appliedPolicies,
    qualifyingOnly,
    seedingProfile,
    participants,
    drawEntries,
    placeByes,
    drawSize,
    drawType,
    entries,
    event,
  } = params;

  const positioningReports: StagePositioningReport[] = [];
  let conflicts: AutomatedPositioningConflicts | undefined;

  // tournamentRecord and event resolve the sanctioning constraints addDrawEntry applies
  const addResult = addEntries({
    suppressDuplicateEntries,
    tournamentRecord,
    ignoreStageSpace,
    qualifyingOnly,
    drawDefinition,
    drawEntries,
    drawType,
    entries,
    event,
  });
  if (addResult.error) return addResult;
  const { entriesNotPlaced } = addResult;

  // When qualifyingPlaceholder is requested, create the placeholder structure and link
  // BEFORE positioning so that getByesData/getQualifiersCount can account for qualifier positions.
  // Skip when there is already a qualifying structure linked to the main (e.g. qualifying-first
  // flow where the real qualifying structure already exists).
  const { qualifyingPlaceholder, qualifyingProfiles, qualifiersCount } = params;
  const mainStructureId = drawDefinition?.structures?.find(
    (s) => s.stage === MAIN && s.stageSequence === 1,
  )?.structureId;
  const existingQualifyingLink =
    mainStructureId &&
    drawDefinition?.links?.some((l) => l.target?.structureId === mainStructureId && l.source?.structureId);
  if (
    qualifyingPlaceholder &&
    !qualifyingProfiles?.length &&
    qualifiersCount &&
    drawDefinition &&
    mainStructureId &&
    !existingQualifyingLink
  ) {
    const qualifyingStructure = structureTemplate({
      structureName: constantToString(QUALIFYING),
      stage: QUALIFYING,
      qualifyingOnly,
      tieFormat: params.tieFormat,
    });
    const pending = pendingQualifyingLink(qualifyingStructure.structureId, mainStructureId, qualifiersCount);
    if (pending.error) return pending;
    drawDefinition.structures ??= [];
    drawDefinition.structures.push(qualifyingStructure);
    drawDefinition.links ??= [];
    drawDefinition.links.push(pending.link);
  }

  // direct entries and qualifiers must fit the MAIN draw; an overfull draw cannot be positioned
  const fitResult = checkMainFits({ ...params, drawDefinition, mainStructureId });
  if (fitResult.error) return fitResult;

  // temporary until seeding is supported in LUCKY_DRAW
  const seedsCount = isLuckyBasedDraw(drawType) ? 0 : ensureInt(params.seedsCount ?? 0);

  const structureResult = prepareStage({
    ...params,
    qualifyingOnly: !drawSize || qualifyingOnly, // ooo!! If there is no drawSize then MAIN is not being generated
    appliedPolicies,
    drawDefinition,
    seedingProfile,
    participants,
    stage: MAIN,
    seedsCount,
    placeByes,
    drawSize,
    entries,
  });

  if (structureResult.error && !structureResult.conflicts) return structureResult;
  if (structureResult.positioningReport?.length) positioningReports.push({ [MAIN]: structureResult.positioningReport });

  const structureId = structureResult.structureId;
  if (structureResult.conflicts) conflicts = structureResult.conflicts;

  // a pairingProfile supplies its own schedule length, so it does not require an explicit roundsCount
  if (isAdHocType(drawType) && (params.roundsCount || params.pairingProfile)) {
    // propagate: without this every error raised beneath generateAdHoc — notably drawMatic's
    // 'Not enough participants for roundsCount' — is discarded and the caller receives a
    // well-formed drawDefinition containing zero matchUps and no error
    const adHocResult = generateAdHoc({ ...params, drawDefinition, structureId });
    if (adHocResult?.error) return adHocResult;
  }

  const positioningConflicts = structureResult.positioningConflicts;
  return { drawDefinition, positioningReports, conflicts, positioningConflicts, structureId, entriesNotPlaced };
}

function addEntries(params: AddEntriesArgs): ResultType & { entriesNotPlaced?: EntryNotPlaced[] } {
  const { ignoreStageSpace, tournamentRecord, drawDefinition, drawEntries, drawType, qualifyingOnly, entries, event } =
    params;
  // explicit QUALIFYING drawEntries that overfill the qualifying structures generated with the main are refused,
  // never trimmed. They default to ignoring stage space (see isCrossStage below), so unless
  // ignoreStageSpace is explicitly false the draw positions refuse them: INSUFFICIENT_DRAW_POSITIONS. A qualifying-only
  // draw needs no check here: its QUALIFYING drawEntries are not cross-stage, so addDrawEntry refuses them.
  if (drawEntries && !qualifyingOnly && drawDefinition) {
    const fitResult = checkQualifyingEntriesFit({
      ignoreStageSpace: ignoreStageSpace ?? true,
      stack: 'generateNewDrawDefinition',
      drawDefinition,
      drawEntries,
    });
    if (fitResult.error) return fitResult;
  }

  // entries left out for want of a place in their stage: reported as an ENTRIES_NOT_PLACED warning
  const entriesNotPlaced: EntryNotPlaced[] = [];
  // add all entries to the draw
  for (const entry of entries) {
    // safeguard: never add WITHDRAWN entries to draw definition
    if (entry.entryStatus === WITHDRAWN) continue;

    // Cross-stage drawEntries are recorded on the draw with their original
    // entryStage. The factory's positioning step (prepareStage) filters
    // by stage so QUALIFYING entries passed alongside a MAIN flow won't
    // be placed in the main structure — they just travel with the draw
    // so that a later "Generate qualifying" step can use them without
    // requiring a separate addEventEntries round-trip.
    const isCrossStage = !!(
      drawEntries &&
      entry.entryStage &&
      entry.entryStage !== MAIN &&
      !(qualifyingOnly && entry.entryStage === QUALIFYING)
    );

    const entryData = {
      ...entry,
      ignoreStageSpace: ignoreStageSpace ?? (isCrossStage || isAdHocType(drawType)),
      entryStage: entry.entryStage ?? MAIN,
      tournamentRecord,
      drawDefinition,
      event,
      drawType,
    };
    const result = addDrawEntry(entryData);
    // only report errors with drawEntries for the active stage; cross-stage
    // entries failing to attach (e.g. existing-participant on a previously
    // populated draw) shouldn't block the primary generation step.
    if (drawEntries && !isCrossStage && result.error) return result;
    // an entry whose status the sanction bounds is never dropped: generateOrGetExisting refuses entries over the
    // sanctioned limits before generating, so this is a backstop
    if (result.error && isSanctionLimitedStatus({ tournamentRecord, entryStatus: entryData.entryStatus, event }))
      return result;

    const notPlaced = entryNotPlaced({ entry: entryData, result });
    if (notPlaced) entriesNotPlaced.push(notPlaced);
  }

  return { error: undefined, entriesNotPlaced };
}

type CheckMainFitsArgs = {
  drawDefinition?: DrawDefinition;
  mainStructureId?: string;
  qualifyingOnly?: boolean;
  qualifiersCount?: number;
  drawSize?: number;
  drawType?: string;
};

function checkMainFits(params: CheckMainFitsArgs): ResultType {
  const { drawDefinition, mainStructureId, qualifyingOnly, drawSize, drawType, qualifiersCount } = params;
  if (!drawDefinition || !mainStructureId || qualifyingOnly || !drawSize || isAdHocType(drawType)) return {};

  const stageScope = { stage: MAIN, stageSequence: 1, drawDefinition };
  const directEntries = getStageEntries({ ...stageScope, entryStatuses: DIRECT_ENTRY_STATUSES });
  const derivedQualifiersCount = getQualifiersCount({ ...stageScope, structureId: mainStructureId }).qualifiersCount;
  const reservedQualifiersCount = derivedQualifiersCount || qualifiersCount || 0;

  if (directEntries.length + reservedQualifiersCount <= drawSize) return {};
  return decorateResult({
    context: { drawSize, directEntriesCount: directEntries.length, qualifiersCount: reservedQualifiersCount },
    result: { error: INSUFFICIENT_DRAW_POSITIONS },
    stack: 'generateNewDrawDefinition',
  });
}

import { newDrawDefinition } from '@Generators/drawDefinitions/newDrawDefinition';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { checkFormatScopeEquivalence } from './checkFormatScopeEquivalence';
import { policyAttachment } from './drawDefinitionPolicyAttachment';
import { decorateResult } from '@Functions/global/decorateResult';
import { checkTieFormat } from '@Mutate/tieFormat/checkTieFormat';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import type { DrawDefinition, DrawTypeUnion } from '@Types/tournamentTypes';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { GenerateDrawDefinitionArgs, ResultType } from '@Types/factoryTypes';

type DrawSetupArgs = Pick<
  GenerateDrawDefinitionArgs,
  | 'tournamentRecord'
  | 'event'
  | 'drawId'
  | 'drawType'
  | 'matchUpType'
  | 'matchUpFormat'
  | 'tieFormat'
  | 'processCodes'
  | 'policyDefinitions'
  | 'appliedPolicies'
  | 'tieFormatUuids'
> & { stack?: string };

export function setUpDrawGeneration(params: DrawSetupArgs): ResultType & {
  existingQualifyingPlaceholderStructureId?: string | false;
  existingDrawDefinition?: DrawDefinition;
  drawDefinition?: DrawDefinition;
  structureId?: string;
} {
  const { tournamentRecord, policyDefinitions, appliedPolicies, matchUpFormat, matchUpType, drawType, stack, event } =
    params;
  let { tieFormat } = params;

  const storedDrawDefinition = params.drawId
    ? (event?.drawDefinitions?.find((d) => d.drawId === params.drawId) as DrawDefinition)
    : undefined;
  // A generator leaves the record alone: an existing draw (qualifying added to a generated main) is
  // built on a COPY, which the caller commits with addDrawDefinition({ allowReplacement: true }), and
  // that announces it. Building on the stored draw changed the record unannounced, before the commit
  // and whether or not the commit followed.
  const existingDrawDefinition: DrawDefinition | undefined =
    storedDrawDefinition && makeDeepCopy(storedDrawDefinition, false, true);

  // find existing MAIN structureId if existingDrawDefinition
  const structureId = existingDrawDefinition?.structures?.find(
    (structure) => structure.stage === MAIN && structure.stageSequence === 1,
  )?.structureId;

  const existingQualifyingStructures = existingDrawDefinition
    ? existingDrawDefinition.structures?.filter((structure) => structure.stage === QUALIFYING)
    : [];
  // a placeholder has no matchUps; a round robin's matchUps are on its groups
  const existingQualifyingPlaceholderStructureId =
    existingQualifyingStructures?.length === 1 &&
    !getAllStructureMatchUps({ structure: existingQualifyingStructures[0] }).matchUps.length &&
    existingQualifyingStructures[0].structureId;

  // Only overwrite drawType when not just adding qualifying to an existing draw
  if (
    existingDrawDefinition &&
    drawType !== existingDrawDefinition.drawType &&
    !existingQualifyingPlaceholderStructureId
  )
    existingDrawDefinition.drawType = drawType as DrawTypeUnion;

  const drawDefinition: DrawDefinition =
    existingDrawDefinition ??
    newDrawDefinition({
      processCodes: params.processCodes,
      drawId: params.drawId,
      drawType,
    });

  // Normalize the incoming tieFormat ONCE, before anything consumes it: mint any missing collectionIds
  // on a copy, then put that copy back on params so every downstream step — the scope-equivalence
  // attachment here and the tie matchUp generation in generateDrawTypeAndModifyDrawDefinition — works
  // from the SAME identities. Minting independently in each step gave the drawDefinition one set of
  // collectionIds and the generated lines another, so the lines could not be attributed to their
  // collection and a completed dual stalled at IN_PROGRESS.
  if (tieFormat) {
    const collectionIdResult = checkTieFormat({
      tieFormat: makeDeepCopy(tieFormat, false, true),
      uuids: params.tieFormatUuids,
    });
    if (collectionIdResult.error) return decorateResult({ result: collectionIdResult, stack });
    tieFormat = collectionIdResult.tieFormat;
    params.tieFormat = tieFormat;
  }

  const equivalenceResult = checkFormatScopeEquivalence({
    existingQualifyingStructures,
    tournamentRecord,
    drawDefinition,
    matchUpFormat,
    matchUpType,
    tieFormat,
    event,
  });
  if (equivalenceResult.error) return decorateResult({ result: equivalenceResult, stack });

  const attachmentResult = policyAttachment({ appliedPolicies, policyDefinitions, drawDefinition, stack });
  if (attachmentResult.error) return attachmentResult;

  return { drawDefinition, structureId, existingDrawDefinition, existingQualifyingPlaceholderStructureId };
}

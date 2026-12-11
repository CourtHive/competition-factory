import { getAvailableQualifyingTargets } from '@Query/drawDefinition/getAvailableQualifyingTargets';
import { addMatchUpsNotice, modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getLinkQualifiersCount } from '@Query/drawDefinition/getQualifiersCount';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { resequenceStructures } from './structureGovernor/resequenceStructures';
import { decorateResult } from '@Functions/global/decorateResult';
import { writeAdHocRoster } from '@Mutate/structures/adHocRoster';
import { findStructure } from '@Acquire/findStructure';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { DRAW_DEFINITION, OBJECT, OF_TYPE, STRUCTURE, TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import { MISSING_TARGET_LINK, QUALIFYING_CAPACITY_EXCEEDED } from '@Constants/errorConditionConstants';
import { DrawDefinition, DrawLink, Event, Structure, Tournament } from '@Types/tournamentTypes';

// constants
import { ERROR, SUCCESS } from '@Constants/resultConstants';

type AttachQualifyingStructureArgs = {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  structure: Structure;
  link: DrawLink;
  event?: Event;
};

export function attachQualifyingStructure(params: AttachQualifyingStructureArgs) {
  const paramsCheck = checkRequiredParameters(params, [{ [TOURNAMENT_RECORD]: true, [DRAW_DEFINITION]: true }]);
  if (paramsCheck.error) return paramsCheck;
  const { tournamentRecord, drawDefinition, structure, event, link } = params;

  return attachQualifying({
    tournamentId: tournamentRecord.tournamentId,
    eventId: event?.eventId,
    drawDefinition,
    event,
    structure,
    link,
  });
}

type AttachQualifyingArgs = {
  drawDefinition: DrawDefinition;
  tournamentId?: string;
  structure: Structure;
  eventId?: string;
  link: DrawLink;
  event?: Event;
};
export function attachQualifying(params: AttachQualifyingArgs) {
  const paramsCheck = checkRequiredParameters(params, [
    { [DRAW_DEFINITION]: true, [STRUCTURE]: true },
    { link: true, [OF_TYPE]: OBJECT, [ERROR]: MISSING_TARGET_LINK },
  ]);
  if (paramsCheck.error) return paramsCheck;

  const { drawDefinition, tournamentId, eventId, event } = params;
  // the draw stores its own copies of the structure and link: its renaming below, and every later write to the
  // structure (positions, results), would otherwise be made to the caller's objects
  const structure = makeDeepCopy(params.structure, false, true);
  const link = makeDeepCopy(params.link, false, true);

  const targetStructureId = link.target.structureId;
  const result = findStructure({
    drawDefinition,
    structureId: targetStructureId,
  });
  if (result.error)
    return decorateResult({
      stack: 'attachQualifyingStructure',
      context: { targetStructureId },
      result,
    });

  // several qualifying structures may feed one round, sharing its positions: never more qualifiers than it has
  // drawPositions and, once the round is fed and participants are placed, than its open positions (qualifier
  // positions not yet filled, and positions vacated since) not owed to the structures already feeding it
  const targetRoundNumber = link.target.roundNumber ?? 1;
  const targetsResult = getAvailableQualifyingTargets({ drawDefinition, structureId: targetStructureId });
  if (targetsResult.error) return decorateResult({ result: targetsResult, stack: 'attachQualifyingStructure' });
  const target = targetsResult.targets?.find((t) => t.roundNumber === targetRoundNumber);
  const qualifiersCount = getLinkQualifiersCount({ drawDefinition, sourceStructure: structure, link });
  if (!target || qualifiersCount > target.availableQualifiersCount) {
    return decorateResult({
      info: target?.availableQualifiersCount === 0 ? 'the round has no open position left to feed' : undefined,
      result: { error: QUALIFYING_CAPACITY_EXCEEDED },
      context: {
        availableQualifiersCount: target?.availableQualifiersCount ?? 0,
        qualifierPositionsCount: target?.qualifierPositionsCount,
        structuralCapacity: target?.structuralCapacity ?? 0,
        promisedQualifiers: target?.promisedQualifiers,
        roundNumber: targetRoundNumber,
        targetStructureId,
        qualifiersCount,
      },
      stack: 'attachQualifyingStructure',
    });
  }

  // parallel qualifying structures share a pool and are told apart by name
  const names = new Set((drawDefinition.structures ?? []).map(({ structureName }) => structureName));
  if (structure.structureName && names.has(structure.structureName)) {
    const base = structure.structureName.replace(/-$/, '').trim();
    let ordinal = 2;
    while (names.has(`${base} ${String.fromCodePoint(64 + ordinal)}`)) ordinal += 1;
    structure.structureName = `${base} ${String.fromCodePoint(64 + ordinal)}`;
  }

  drawDefinition.structures ??= [];
  drawDefinition.links ??= [];
  drawDefinition.structures.push(structure);
  drawDefinition.links.push(link);

  resequenceStructures({ drawDefinition, tournamentId, event, structureId: structure.structureId });

  // an ad hoc qualifying structure lists the qualifying stage's entrants (`writeAdHocRoster`)
  writeAdHocRoster({ drawDefinition, structure });

  // Draw size is now derived from the attached structure itself

  const matchUps = getAllStructureMatchUps({ structure })?.matchUps ?? [];

  addMatchUpsNotice({
    drawDefinition,
    tournamentId,
    matchUps,
    eventId,
  });
  modifyDrawNotice({ drawDefinition, structureIds: [structure.structureId] });

  return { ...SUCCESS };
}

import { copyTieFormat } from '@Query/hierarchical/tieFormats/copyTieFormat';
import { getTieFormat } from '@Query/hierarchical/tieFormats/getTieFormat';
import { nonTeamTieFormatTargetRefusal } from '@Validators/nonTeamTieFormat';
import { withEventChangeNotice } from '@Mutate/events/eventChangeNotice';
import { decorateResult } from '@Functions/global/decorateResult';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { collectionGroupUpdate } from './collectionGroupUpdate';
import { isObject } from '@Tools/objects';

// constants
import { INVALID_TIE_FORMAT, INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';
import type { CollectionGroup, DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';

// A tieFormat written to the event, or to event.tieFormats (where a draw's, structure's or matchUp's
// shared tieFormat lives), modifies the event: announced with MODIFY_EVENT when it changed.
export function addCollectionGroup(params: Parameters<typeof addGroup>[0]) {
  // a tieFormat edit on an event or draw that is not TEAM is refused, before anything is written
  const targetRefusal = nonTeamTieFormatTargetRefusal(params);
  if (targetRefusal) return { ...targetRefusal, stack: ['addCollectionGroup'] } as ReturnType<typeof addGroup>;
  return withEventChangeNotice(params, () => addGroup(params));
}

type AddCollectionGroupArgs = {
  updateInProgressMatchUps?: boolean;
  tournamentRecord?: Tournament;
  groupDefinition: CollectionGroup;
  drawDefinition?: DrawDefinition;
  collectionIds: string[];
  tieFormatName?: string;
  structureId?: string;
  matchUpId?: string;
  matchUp?: MatchUp;
  eventId?: string;
  event?: Event;
};
function addGroup({
  updateInProgressMatchUps = true,
  tournamentRecord,
  groupDefinition,
  drawDefinition,
  collectionIds,
  tieFormatName,
  structureId,
  matchUpId,
  matchUp,
  eventId,
  event,
}: AddCollectionGroupArgs) {
  const stack = 'addCollectionGroup';
  if (!Array.isArray(collectionIds)) return decorateResult({ result: { error: MISSING_VALUE }, stack });
  if (!isObject(groupDefinition)) return decorateResult({ result: { error: MISSING_VALUE }, stack });
  // a saved tieFormat refuses negative values (validateTieFormat enforceValues); a group's value is held to the same,
  // refused as an invalid tieFormat as a negative collection value is
  const { groupValue } = groupDefinition;
  if (groupValue != null && !(typeof groupValue === 'number' && Number.isFinite(groupValue) && groupValue >= 0))
    return decorateResult({
      info: 'groupValue must be a non-negative number',
      result: { error: INVALID_TIE_FORMAT },
      context: { groupValue },
      stack,
    });

  let result = !matchUp
    ? getTieFormat({
        drawDefinition,
        structureId,
        matchUpId,
        eventId,
        event,
      })
    : undefined;
  if (result?.error) return decorateResult({ result, stack });

  const structure = result?.structure;
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- any falsy matchUp falls back to the one found
  matchUp = matchUp || result?.matchUp;
  const existingTieFormat = result?.tieFormat;
  const originalValueGoal = existingTieFormat?.winCriteria.valueGoal;
  const tieFormat = copyTieFormat(existingTieFormat)!;

  result = validateTieFormat({ tieFormat });
  if (result.error) return decorateResult({ result, stack });

  // if any of the collectionIds are already part of a different collectionGroup, throw an error
  for (const collectionDefinition of tieFormat.collectionDefinitions) {
    const { collectionId, collectionGroupNumber } = collectionDefinition;
    if (collectionGroupNumber && collectionIds.includes(collectionId))
      return decorateResult({
        info: 'collectionIds cannot be part of other collectionGroups',
        result: { error: INVALID_VALUES },
        stack,
      });
    // either matchUpCount * matchUpValue or collectionValue or collectionValueProfiles total
  }

  const maxGroupNumber = (tieFormat.collectionGroups ?? []).reduce(
    (max, group) => (group.groupNumber > max ? group.groupNumber : max),
    0,
  );
  const collectionGroupNumber = maxGroupNumber + 1;

  // add collectionGroupNumber to all targeted collectionDefinitions
  tieFormat.collectionDefinitions = tieFormat.collectionDefinitions.map((collectionDefinition) => {
    if (collectionIds.includes(collectionDefinition.collectionId)) {
      return { ...collectionDefinition, collectionGroupNumber };
    } else {
      return collectionDefinition;
    }
  });

  // the group is stored as a new object carrying its groupNumber; the caller's groupDefinition is not changed
  tieFormat.collectionGroups = [
    ...(tieFormat.collectionGroups ?? []),
    { ...groupDefinition, groupNumber: collectionGroupNumber },
  ];

  return collectionGroupUpdate({
    originalTieFormat: existingTieFormat,
    updateInProgressMatchUps,
    originalValueGoal,
    tournamentRecord,
    drawDefinition,
    tieFormatName,
    structureId,
    structure,
    tieFormat,
    matchUpId,
    matchUp,
    eventId,
    event,
  } as Parameters<typeof collectionGroupUpdate>[0]);
}

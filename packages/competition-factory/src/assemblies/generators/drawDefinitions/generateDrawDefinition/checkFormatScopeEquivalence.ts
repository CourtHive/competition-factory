import { applyMatchUpFormat } from '@Mutate/matchUps/matchUpFormat/applyMatchUpFormat';
import { matchUpFormatRefusal } from '@Validators/isValidMatchUpFormat';
import { checkTieFormat } from '@Mutate/tieFormat/checkTieFormat';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

import type { DrawDefinition, Event, EventTypeUnion, Structure, TieFormat, Tournament } from '@Types/tournamentTypes';

export function checkFormatScopeEquivalence({
  existingQualifyingStructures,
  tournamentRecord,
  drawDefinition,
  matchUpFormat,
  matchUpType,
  tieFormat,
  event,
}: {
  existingQualifyingStructures?: Structure[];
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpFormat?: string;
  matchUpType?: EventTypeUnion;
  tieFormat?: TieFormat;
  event?: Event;
}) {
  // if there is a defined matchUpFormat/tieFormat only attach to drawDefinition...
  // ...when there is not an equivalent definition on the parent event
  if (matchUpFormat || tieFormat) {
    // a passed matchUpFormat is new use even when it equals the event's: the equivalence skip below never
    // reaches applyMatchUpFormat, so without this a refused stored format was accepted by naming it again
    if (matchUpFormat) {
      const refusal = matchUpFormatRefusal({ matchUpFormat });
      if (refusal) return { ...refusal, info: refusal.info ?? 'matchUpFormat or tieFormat error' };
    }

    const equivalentInScope =
      (matchUpFormat && event?.matchUpFormat === matchUpFormat) ||
      (event?.tieFormat && tieFormat && JSON.stringify(event.tieFormat) === JSON.stringify(tieFormat));

    // if an equivalent matchUpFormat or tieFormat is attached to the event
    // there is no need to attach to the drawDefinition
    if (!equivalentInScope) {
      if (tieFormat) {
        // on a COPY: checkTieFormat mints missing collectionIds IN PLACE, and `tieFormat` here is the
        // caller's object — which is a shared object when a published tie format
        // was passed. Stamping ids onto it would give every later record the same collection identities.
        const result = checkTieFormat({ tieFormat: makeDeepCopy(tieFormat, false, true) });
        if (result.error) return result;

        const existingQualifyingTieFormats = existingQualifyingStructures?.every((structure) => structure.tieFormat);
        if (!existingQualifyingStructures?.length || existingQualifyingTieFormats) {
          // if there are no existing qualifying structures or if all existing qualifying structures have a tieFormat
          drawDefinition.tieFormat = result.tieFormat ?? tieFormat;
        }
      } else if (matchUpFormat) {
        const result = applyMatchUpFormat({
          tournamentRecord,
          drawDefinition,
          matchUpFormat,
          event,
        });
        if (result.error) {
          return {
            info: 'matchUpFormat or tieFormat error',
            error: result.error,
          };
        }
      }

      if (matchUpType) drawDefinition.matchUpType = matchUpType;
    }
  }

  attachOwnMatchUpType({ drawDefinition, matchUpType, event });

  return { error: undefined };
}

// a matchUpType other than the event's is the draw's own, whether or not its format is the event's
function attachOwnMatchUpType({
  drawDefinition,
  matchUpType,
  event,
}: {
  drawDefinition: DrawDefinition;
  matchUpType?: EventTypeUnion;
  event?: Event;
}) {
  if (matchUpType && matchUpType !== event?.eventType) drawDefinition.matchUpType = matchUpType;
}

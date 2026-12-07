import { getObjectTieFormat } from '@Query/hierarchical/tieFormats/getObjectTieFormat';
import tieFormatDefaults from '@Helpers/tieFormats/tieFormatDefaults';
import { validateTieFormat } from '@Validators/validateTieFormat';

// constants and types
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { MAIN } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, EventTypeUnion, TieFormat } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';
import type { GenerateDrawDefinitionArgs, ResultType } from '@Types/factoryTypes';

const NOT_HELD = 'tieFormatName names no tieFormat the event holds: pass a tieFormat';

type DrawFormatArgs = Partial<
  Pick<
    GenerateDrawDefinitionArgs,
    | 'event'
    | 'tieFormat'
    | 'tieFormatName'
    | 'matchUpType'
    | 'matchUpFormat'
    | 'appliedPolicies'
    | 'policyDefinitions'
    | 'hydrateCollections'
    | 'enforceGender'
    | 'isMock'
  >
> & { existingDrawDefinition?: DrawDefinition; eventType?: EventTypeUnion; tieFormatId?: string };

export function getDrawFormat(params: DrawFormatArgs): ResultType & { tieFormat?: TieFormat; matchUpFormat?: string } {
  const {
    existingDrawDefinition,
    hydrateCollections,
    policyDefinitions,
    appliedPolicies,
    enforceGender,
    tieFormatName,
    tieFormatId,
    matchUpType,
    eventType,
    isMock,
    event,
  } = params;
  // drawDefinition cannot have both tieFormat and matchUpFormat
  let { tieFormat, matchUpFormat } = params;

  const teamDraw = matchUpType === TEAM && eventType === TEAM;
  // outside a team draw a draw is scored by one matchUpFormat: a tieFormat beside it is a conflict, not a choice
  if (!teamDraw && tieFormat && matchUpFormat)
    return { error: INVALID_VALUES, info: 'a draw that is not TEAM takes a matchUpFormat or a tieFormat, not both' };

  if (teamDraw) {
    // if there is an existingDrawDefinition which has a tieFormat on MAIN structure
    // use this tieFormat ONLY when no tieFormat is specified in params
    const existingMainTieFormat = existingDrawDefinition?.structures?.find(({ stage }) => stage === MAIN)?.tieFormat;

    // look up tieFormatId in event.tieFormats[] if provided
    const referencedTieFormat = tieFormatId && event?.tieFormats?.find((tf) => tf.tieFormatId === tieFormatId);

    // resolve event tieFormat (handles both inline and tieFormatId reference)
    const eventTieFormat = getObjectTieFormat(event);

    // a tieFormatName selects, by its label, one of the tieFormats the event holds: event.tieFormats[], then event.tieFormat
    const eventNamedTieFormat =
      tieFormatName &&
      // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a missing named format falls through to the inline event format
      (event?.tieFormats?.find((tf) => tf.tieFormatName === tieFormatName) ||
        (eventTieFormat?.tieFormatName === tieFormatName && eventTieFormat));

    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty referenced format ID falls through to the other format sources
    tieFormat = tieFormat || referencedTieFormat || existingMainTieFormat || eventNamedTieFormat;

    // The core holds no named formats, so a name the event does not carry selects nothing. It is refused, not
    // replaced by the default: a draw in a format nobody asked for is worse than no draw.
    if (!tieFormat && tieFormatName) return { context: { tieFormatName }, error: INVALID_VALUES, info: NOT_HELD };

    // if no tieFormat is found on event then will use default
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a failed name match can be false and must fall back to the event default
    tieFormat ||= eventTieFormat || tieFormatDefaults({ event, isMock, hydrateCollections });

    matchUpFormat = undefined;
  } else if (!matchUpFormat) {
    tieFormat = undefined;
    // an event's own matchUpFormat is inherited; otherwise the scoring policy's default (the policy passed with the
    // call, else the one attached to the event, else the tournament's), and only then the built-in standard
    if (!event?.matchUpFormat) {
      const scoringPolicy = policyDefinitions?.[POLICY_TYPE_SCORING] ?? appliedPolicies?.[POLICY_TYPE_SCORING];
      matchUpFormat = scoringPolicy?.defaultMatchUpFormat ?? FORMAT_STANDARD;
    }
  }

  if (tieFormat) {
    // `checkCollectionIds: false` because this resolves WHICH tieFormat to use and runs before
    // `generateDrawTypeAndModifyDrawDefinition` mints ids onto it. The shape is validated here; the
    // id check belongs after the mint, where it now runs. The same reasoning gates `checkTieFormat`.
    const result = validateTieFormat({
      checkCollectionIds: false,
      enforceValues: true,
      gender: event?.gender,
      enforceGender,
      tieFormat,
    });
    if (result.error) return result;
  }

  return { tieFormat, matchUpFormat };
}

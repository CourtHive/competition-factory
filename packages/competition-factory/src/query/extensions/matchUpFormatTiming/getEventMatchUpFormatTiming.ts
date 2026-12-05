import { getMatchUpFormatTiming, type matchUpFormatTimes } from './getMatchUpFormatTiming';
import { isWellFormedMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import { timingCategoryType } from '@Query/event/timingCategoryType';
import { timingCategoryName } from '@Query/event/timingCategoryName';
import { findExtension } from '@Helpers/extensions/findExtension';
import { definedAttributes } from '@Tools/definedAttributes';
import { findPolicy } from '@Acquire/findPolicy';
import { unique } from '@Tools/arrays';

// constants, fixtures and types
import { POLICY_TYPE_SCHEDULING, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import POLICY_SCHEDULING_DEFAULT from '@Fixtures/policies/POLICY_SCHEDULING_DEFAULT';
import { ErrorType, MISSING_EVENT } from '@Constants/errorConditionConstants';
import { SCHEDULE_TIMING } from '@Constants/extensionConstants';
import { Event, Tournament, TournamentScheduleTiming } from '@Types/tournamentTypes';

/** a matchUpFormat's timing for an event: the format, its policy description and its resolved minutes */
export type EventMatchUpFormatTiming = ReturnType<typeof matchUpFormatTimes> & {
  matchUpFormat: string;
  description?: string;
};

type GetEventMatchUpFormatTimingArgs = {
  tournamentRecord: Tournament;
  matchUpFormats?: string[];
  categoryType?: string;
  event: Event;
};

export function getEventMatchUpFormatTiming({
  tournamentRecord,
  matchUpFormats, // optional - can be retrieved from policy
  // optional - falls back to the event's own category when not passed. The
  // previous comment here claimed categoryType "is not part of event
  // attributes", which is false (`Category.categoryType`) and is the likely
  // origin of the clobber this pairs with.
  categoryType,
  event,
}: GetEventMatchUpFormatTimingArgs): {
  eventMatchUpFormatTiming?: EventMatchUpFormatTiming[];
  error?: ErrorType;
  info?: string;
} {
  if (!event) return { error: MISSING_EVENT };

  let matchUpFormatDefinitions: { matchUpFormat: string; description?: string }[];
  let info;

  if (matchUpFormats?.length) {
    const uniqueMatchUpFormats: any[] = [];
    matchUpFormatDefinitions = matchUpFormats
      .map((definition) => {
        const definitionObject = typeof definition === 'string' ? { matchUpFormat: definition } : definition;
        if (uniqueMatchUpFormats.includes(definitionObject?.matchUpFormat)) return undefined;
        if (!isWellFormedMatchUpFormat({ matchUpFormat: definitionObject?.matchUpFormat })) return undefined;
        uniqueMatchUpFormats.push(definitionObject.matchUpFormat);
        return definitionObject;
      })
      .filter(Boolean) as { matchUpFormat: string }[];
  } else {
    const { policy } = findPolicy({
      policyType: POLICY_TYPE_SCORING,
      tournamentRecord,
      event,
    });
    if (policy?.matchUpFormats) {
      matchUpFormatDefinitions = policy?.matchUpFormats;
    } else {
      const { extension } = findExtension<TournamentScheduleTiming>({
        name: SCHEDULE_TIMING,
        element: event,
      });
      let matchUpAverageTimes, matchUpRecoveryTimes;
      if (extension?.value) {
        ({ matchUpAverageTimes, matchUpRecoveryTimes } = extension.value);
      } else {
        ({ matchUpAverageTimes, matchUpRecoveryTimes } = POLICY_SCHEDULING_DEFAULT[POLICY_TYPE_SCHEDULING]);
      }
      matchUpFormatDefinitions = unique(
        [
          ...(matchUpAverageTimes ?? []).map((at) => at.matchUpFormatCodes),
          ...(matchUpRecoveryTimes ?? []).map((at) => at.matchUpFormatCodes),
        ].flat(),
      ).map((matchUpFormat) => ({ matchUpFormat }));
      info = 'default scheduling policy in use';
    }
  }
  const { eventType, eventId, category } = event;
  const categoryName = timingCategoryName(event);
  const resolvedCategoryType = categoryType ?? timingCategoryType(category);

  if (!eventId) return { error: MISSING_EVENT };

  const eventMatchUpFormatTiming = matchUpFormatDefinitions.map(({ matchUpFormat, description }) => {
    const timing = getMatchUpFormatTiming({
      tournamentRecord,
      matchUpFormat,
      categoryName,
      categoryType: resolvedCategoryType,
      eventType,
      event,
    });
    return {
      matchUpFormat,
      description,
      ...timing,
    };
  });

  return definedAttributes({ eventMatchUpFormatTiming, info });
}

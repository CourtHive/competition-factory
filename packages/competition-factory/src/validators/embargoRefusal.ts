import { isValidEmbargoDate } from '@Tools/dateTime';

// constants
import { INVALID_EMBARGO, type ErrorType } from '@Constants/errorConditionConstants';

export type EmbargoRefusal = { error: ErrorType; context: { embargo: unknown } };

/**
 * The one embargo rule every publish method applies: an embargo, when given, is an ISO 8601 datetime with a timezone
 * indicator (`Z` or `±HH:MM`). Absent (`undefined` or `null`) means no embargo. Anything else — an empty string
 * included — is refused rather than ignored, because ignoring an embargo publishes IMMEDIATELY what the caller asked
 * to withhold, and releasing early is the one mistake an embargo cannot take back.
 */
export function embargoRefusal(embargo: unknown): EmbargoRefusal | undefined {
  if (embargo === undefined || embargo === null || isValidEmbargoDate(embargo)) return undefined;
  return { error: INVALID_EMBARGO, context: { embargo } };
}

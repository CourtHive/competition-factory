import { canonicalRequest, ClockRequest } from './canonicalRequest';
import { timeStringMinutes } from '@Tools/dateTime';
import { UUID } from '@Tools/UUID';

// constants and types
import { ErrorType, INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { DO_NOT_SCHEDULE } from '@Constants/requestConstants';

type CheckedRequests = { requests?: ClockRequest[]; error?: ErrorType; info?: string };

/**
 * The new requests for one person in canonical form, or the refusal of all of them. Requests without a requestType
 * are not stored. A request whose date or times are not a date or times (scheduling-pipeline.md § 9.9) is refused; so
 * is an unavailable period without its date, start or end, or ending before it starts, and any new request without
 * the person it is for.
 */
export function checkNewPersonRequests({
  personId,
  requests,
}: {
  personId?: unknown;
  requests: ClockRequest[];
}): CheckedRequests {
  const checked: ClockRequest[] = [];
  for (const candidate of requests.filter(({ requestType }: ClockRequest) => requestType)) {
    const { request, valid } = canonicalRequest(candidate);
    if (!valid || !request) return { error: INVALID_VALUES, info: 'invalid date or time' };
    if (request.requestType === DO_NOT_SCHEDULE) {
      const { date, startTime, endTime, requestType } = request;
      if (!date || !startTime || !endTime)
        return { error: INVALID_VALUES, info: 'date, startTime and endTime required' };
      if (timeStringMinutes(endTime) < timeStringMinutes(startTime))
        return { error: INVALID_VALUES, info: 'endTime is before startTime' };
      checked.push({ date, startTime, endTime, requestType });
    } else {
      checked.push(request);
    }
  }
  if (checked.length && (typeof personId !== 'string' || !personId))
    return { error: MISSING_VALUE, info: 'personId is required' };
  return { requests: checked };
}

// requests are checked before any is stored: one refused request refuses the whole call with { valid: false }; the
// reason is checkNewPersonRequests' to give
type MergePersonRequestsArgs = {
  /** the stored requests by personId: merged into in place */
  personRequests?: { [personId: string]: ClockRequest[] };
  personId?: string;
  requests: ClockRequest[];
};

export function mergePersonRequests({ personRequests, personId, requests }: MergePersonRequestsArgs) {
  const { requests: filteredRequests } = checkNewPersonRequests({ personId, requests });
  if (!filteredRequests) return { mergeCount: 0, valid: false };
  if (!filteredRequests.length) return { mergeCount: 0, valid: true };
  // unreachable: checkNewPersonRequests refuses new requests without their person, and the callers read a request map
  if (!personId || !personRequests) return { mergeCount: 0, valid: false };

  if (!personRequests[personId]) personRequests[personId] = [];

  // Do not add any request that is missing requestType. Each request gets its own id: modifying or removing a request
  // selects it by id, and a time code (the millisecond) gave every request added in one call the same one
  for (const request of filteredRequests) {
    request.requestId = UUID();
    personRequests[personId].push(request);
  }

  return { mergeCount: filteredRequests.length, valid: true };
}

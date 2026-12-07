import { INVALID_VALUES } from '@Constants/errorConditionConstants';

import type { ErrorType } from '@Constants/errorConditionConstants';

const LIST_FILTERS = [
  'matchUpStatuses',
  'excludeMatchUpStatuses',
  'matchUpFormats',
  'roundPositions',
  'collectionIds',
  'roundNumbers',
  'matchUpIds',
  'roundNames',
  'stageSequences',
  'scheduledDates',
  'participantIds',
  'stages',
  'tournamentIds',
  'matchUpTypes',
  'structureIds',
  'courtIds',
  'eventIds',
  'venueIds',
  'drawIds',
];
const NUMERIC_LIST_FILTERS = new Set(['roundPositions', 'roundNumbers', 'stageSequences']);
const BOOLEAN_FILTERS = [
  'isCollectionMatchUp',
  'hasWinningSide',
  'isMatchUpTie',
  'processContext',
  'readyToScore',
  'filterMatchUpTypes',
  'filterMatchUpIds',
];
const STRING_FILTERS = ['matchUpFormat', 'scheduledDate'];

const isNumeric = (value: unknown) =>
  (typeof value === 'number' && Number.isFinite(value)) ||
  (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)));

/**
 * The refusal for matchUp filters a filter cannot apply: filterMatchUps returns a bare list, so a filter value it
 * cannot read would otherwise match nothing, silently. An absent filter (undefined or null) is no filter.
 */
export function matchUpFiltersRefusal(
  filters: unknown,
  name = 'matchUpFilters',
): { error: ErrorType; info: string } | undefined {
  if (filters == null) return undefined;
  const refuse = (info: string) => ({ error: INVALID_VALUES, info: `${name}: ${info}` });
  if (typeof filters !== 'object' || Array.isArray(filters)) return refuse('not an object');
  const values = filters as Record<string, unknown>;
  for (const key of LIST_FILTERS) {
    const value = values[key];
    if (value == null) continue;
    if (!Array.isArray(value)) return refuse(`${key} is not a list`);
    if (NUMERIC_LIST_FILTERS.has(key) && !value.every(isNumeric)) return refuse(`${key} holds a non-numeric value`);
  }
  for (const key of BOOLEAN_FILTERS) {
    if (values[key] != null && typeof values[key] !== 'boolean') return refuse(`${key} is not a boolean`);
  }
  for (const key of STRING_FILTERS) {
    if (values[key] != null && typeof values[key] !== 'string') return refuse(`${key} is not a string`);
  }
  if (values.hasParticipantsCount != null && !isNumeric(values.hasParticipantsCount))
    return refuse('hasParticipantsCount is not a number');
  return undefined;
}

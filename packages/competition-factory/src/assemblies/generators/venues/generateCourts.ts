import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { generateDateRange, isTimeString, isValidDateString } from '@Tools/dateTime';
import { definedAttributes } from '@Tools/definedAttributes';
import { generateRange } from '@Tools/arrays';
import { isString } from '@Tools/objects';
import { isNumeric } from '@Tools/math';
import { UUID } from '@Tools/UUID';

// constants and types
import { MISSING_VALUE } from '@Constants/errorConditionConstants';
import { Court, Tournament } from '@Types/tournamentTypes';
import { VALIDATE } from '@Constants/attributeConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

type GenerateCourtsArgs = {
  tournamentRecord?: Tournament;
  courtNames?: string[];
  namePrefix?: string;
  startTime?: string;
  endTime?: string;
  idPrefix?: string;
  uuids?: string[];
  dates?: string[];
  count: number;
};

type GenerateCourtsResult = {
  courts?: Court[];
};

export function generateCourts(params: GenerateCourtsArgs): ResultType & GenerateCourtsResult {
  if (!params) return { error: MISSING_VALUE };

  const paramCheck = checkRequiredParameters(params, [
    { dates: false, [VALIDATE]: (value: unknown) => Array.isArray(value) && value.every(isValidDateString) },
    { uuids: false, [VALIDATE]: (value: unknown) => Array.isArray(value) && value.every(isString) },
    { startTime: false, endTime: false, [VALIDATE]: isTimeString },
    { idPrefix: false, namePrefix: false, [VALIDATE]: isString },
    { count: true, [VALIDATE]: isNumeric },
  ]);
  if (paramCheck.error) return paramCheck;

  const { startDate, endDate } = params.tournamentRecord ?? {};
  const dates = params.dates ?? (startDate && endDate ? generateDateRange(startDate, endDate) : []);

  // names and IDs are positional: the caller's first belongs to the first court; the caller's arrays are only read
  const courts: Court[] = generateRange(1, params.count + 1).map((courtNumber) =>
    definedAttributes({
      // an empty idPrefix is no prefix: it would give every court the same empty ID
      courtId: params.uuids?.[courtNumber - 1] ?? (params.idPrefix ? `${params.idPrefix}-${courtNumber}` : UUID()),
      courtName: params.courtNames?.[courtNumber - 1] ?? (params.namePrefix && `${params.namePrefix} ${courtNumber}`),
      dateAvailability: dates.map((date) => ({
        startTime: params.startTime ?? '08:00',
        endTime: params.endTime ?? '20:00',
        date,
      })),
    }),
  );

  return { ...SUCCESS, courts };
}

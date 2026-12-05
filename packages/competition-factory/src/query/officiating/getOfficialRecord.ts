// Constants
import { MISSING_OFFICIAL_RECORD } from '@Constants/officiatingConstants';
import type { ErrorType } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { OfficialRecord } from '@Types/officiatingTypes';

type GetOfficialRecordArgs = {
  officialRecord: OfficialRecord;
};

export function queryOfficialRecord({ officialRecord }: GetOfficialRecordArgs): {
  error?: ErrorType;
  success?: boolean;
  officialRecord?: OfficialRecord;
} {
  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };

  return { ...SUCCESS, officialRecord };
}

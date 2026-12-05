import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { OfficialRecord } from '@Types/officiatingTypes';
import type { Extension } from '@Types/tournamentTypes';

type CreateOfficialRecordArgs = {
  officialRecordId?: string;
  personId: string;
  organisationId?: string;
  extensions?: Extension[];
};

export function createOfficialRecord({
  officialRecordId,
  personId,
  organisationId,
  extensions,
}: CreateOfficialRecordArgs): {
  error?: ErrorType;
  context?: { message: string };
  officialRecord?: OfficialRecord;
  success?: boolean;
} {
  if (!personId) return { error: INVALID_VALUES, context: { message: 'Missing personId' } };

  const now = nowIso();

  const officialRecord: OfficialRecord = {
    officialRecordId: officialRecordId || UUID(),
    personId,
    organisationId,
    certifications: [],
    evaluations: [],
    assignments: [],
    suspensions: [],
    certificationRequirements: [],
    evaluationPolicies: [],
    createdAt: now,
    updatedAt: now,
    extensions: extensions ?? [],
  };

  return { ...SUCCESS, officialRecord };
}

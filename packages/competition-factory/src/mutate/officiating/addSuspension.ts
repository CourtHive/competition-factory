import type { ErrorType } from '@Constants/errorConditionConstants';
import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants
import { MISSING_OFFICIAL_RECORD } from '@Constants/officiatingConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { OfficialRecord, OfficialSuspension } from '@Types/officiatingTypes';
import type { Extension } from '@Types/tournamentTypes';

type AddSuspensionArgs = {
  officialRecord: OfficialRecord;
  suspensionId?: string;
  organisationId?: string;
  suspensionType?: string;
  suspensionNotes?: string;
  suspendedFrom?: string;
  suspendedUntil?: string;
  extensions?: Extension[];
};

export function addSuspension({
  officialRecord,
  suspensionId,
  organisationId,
  suspensionType,
  suspensionNotes,
  suspendedFrom,
  suspendedUntil,
  extensions,
}: AddSuspensionArgs): {
  error?: ErrorType;
  suspension?: OfficialSuspension;
  suspensionId?: string;
  success?: boolean;
} {
  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };

  const suspension: OfficialSuspension = {
    suspensionId: suspensionId || UUID(),
    personId: officialRecord.personId,
    organisationId,
    suspensionType,
    suspensionNotes,
    suspendedFrom,
    suspendedUntil,
    extensions: extensions ?? [],
  };

  officialRecord.suspensions.push(suspension);
  officialRecord.updatedAt = nowIso();

  return { ...SUCCESS, suspension, suspensionId: suspension.suspensionId };
}

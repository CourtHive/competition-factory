import { transitionRecordStatus } from '@Functions/declaration/transitionRecordStatus';
import type { ErrorType } from '@Constants/errorConditionConstants';

// constants and types
import type { OfficialRecord, CertificationStatus, OfficialCertification } from '@Types/officiatingTypes';
import {
  MISSING_OFFICIAL_RECORD,
  CERTIFICATION_NOT_FOUND,
  INVALID_OFFICIATING_STATUS_TRANSITION,
  VALID_CERTIFICATION_TRANSITIONS,
} from '@Constants/officiatingConstants';

type TransitionCertificationStatusArgs = {
  officialRecord: OfficialRecord;
  certificationId: string;
  toStatus: CertificationStatus;
  transitionedBy?: string;
  reason?: string;
};

export function transitionCertificationStatus({
  officialRecord,
  certificationId,
  toStatus,
  transitionedBy,
  reason,
}: TransitionCertificationStatusArgs): { error?: ErrorType; certification?: OfficialCertification; success?: boolean } {
  return transitionRecordStatus({
    record: officialRecord,
    collectionKey: 'certifications',
    idKey: 'certificationId',
    entityId: certificationId,
    toStatus,
    transitionedBy,
    reason,
    machineDef: VALID_CERTIFICATION_TRANSITIONS,
    resultKey: 'certification',
    errors: {
      missingRecord: MISSING_OFFICIAL_RECORD,
      notFound: CERTIFICATION_NOT_FOUND,
      invalidTransition: INVALID_OFFICIATING_STATUS_TRANSITION,
    },
  });
}

import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants
import { MISSING_OFFICIAL_RECORD, CERT_ACTIVE } from '@Constants/officiatingConstants';
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { OfficialRecord, OfficialCertification } from '@Types/officiatingTypes';
import type { DocumentReference } from '@Types/sanctioningTypes';
import type { Extension } from '@Types/tournamentTypes';

type AddCertificationArgs = {
  officialRecord: OfficialRecord;
  certificationId?: string;
  personId?: string;
  organisationId: string;
  certificationFamily: string;
  certificationLevel?: string;
  status?: string;
  validFrom?: string;
  validUntil?: string;
  documentReferences?: DocumentReference[];
  notes?: string;
  extensions?: Extension[];
};

export function addCertification({
  officialRecord,
  certificationId,
  organisationId,
  certificationFamily,
  certificationLevel,
  status,
  validFrom,
  validUntil,
  documentReferences,
  notes,
  extensions,
}: AddCertificationArgs): {
  error?: ErrorType;
  context?: { message: string };
  certification?: OfficialCertification;
  certificationId?: string;
  success?: boolean;
} {
  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };
  if (!organisationId) return { error: INVALID_VALUES, context: { message: 'Missing organisationId' } };
  if (!certificationFamily) return { error: INVALID_VALUES, context: { message: 'Missing certificationFamily' } };

  const now = nowIso();

  const certification: OfficialCertification = {
    certificationId: certificationId || UUID(),
    personId: officialRecord.personId,
    organisationId,
    certificationFamily,
    certificationLevel,
    status: (status as any) ?? CERT_ACTIVE,
    validFrom,
    validUntil,
    documentReferences: documentReferences ?? [],
    notes,
    statusHistory: [
      {
        fromStatus: (status as any) ?? CERT_ACTIVE,
        toStatus: (status as any) ?? CERT_ACTIVE,
        transitionedAt: now,
        reason: 'Certification created',
      },
    ],
    extensions: extensions ?? [],
  };

  officialRecord.certifications.push(certification);
  officialRecord.updatedAt = now;

  return { ...SUCCESS, certification, certificationId: certification.certificationId };
}

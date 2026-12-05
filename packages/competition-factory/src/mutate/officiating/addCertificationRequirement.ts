import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import { MISSING_OFFICIAL_RECORD } from '@Constants/officiatingConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { OfficialRecord, CertificationRequirement, RequirementItem } from '@Types/officiatingTypes';
import type { Extension } from '@Types/tournamentTypes';

type AddCertificationRequirementArgs = {
  officialRecord: OfficialRecord;
  requirementId?: string;
  certificationFamily: string;
  certificationLevel: string;
  organisationId: string;
  description?: string;
  requirements: RequirementItem[];
  prerequisiteLevels?: string[];
  minimumAssignments?: number;
  minimumEvaluationScore?: number;
  validityPeriodMonths?: number;
  extensions?: Extension[];
};

export function addCertificationRequirement({
  officialRecord,
  requirementId,
  certificationFamily,
  certificationLevel,
  organisationId,
  description,
  requirements,
  prerequisiteLevels,
  minimumAssignments,
  minimumEvaluationScore,
  validityPeriodMonths,
  extensions,
}: AddCertificationRequirementArgs): {
  error?: ErrorType;
  context?: { message: string };
  certificationRequirement?: CertificationRequirement;
  requirementId?: string;
  success?: boolean;
} {
  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };
  if (!certificationFamily) return { error: INVALID_VALUES, context: { message: 'Missing certificationFamily' } };
  if (!certificationLevel) return { error: INVALID_VALUES, context: { message: 'Missing certificationLevel' } };
  if (!organisationId) return { error: INVALID_VALUES, context: { message: 'Missing organisationId' } };
  if (!Array.isArray(requirements) || requirements.length === 0)
    return { error: INVALID_VALUES, context: { message: 'Requirements must be a non-empty array' } };

  const certificationRequirement: CertificationRequirement = {
    requirementId: requirementId || UUID(),
    certificationFamily,
    certificationLevel,
    organisationId,
    description,
    requirements: requirements.map((r) => ({
      ...r,
      itemId: r.itemId || UUID(),
    })),
    prerequisiteLevels,
    minimumAssignments,
    minimumEvaluationScore,
    validityPeriodMonths,
    extensions: extensions ?? [],
  };

  officialRecord.certificationRequirements.push(certificationRequirement);
  officialRecord.updatedAt = nowIso();

  return { ...SUCCESS, certificationRequirement, requirementId: certificationRequirement.requirementId };
}

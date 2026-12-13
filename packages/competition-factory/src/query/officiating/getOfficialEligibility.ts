import type { ErrorType } from '@Constants/errorConditionConstants';
import { competitionUtcDate } from '@Tools/clock';

// Constants
import { MISSING_OFFICIAL_RECORD } from '@Constants/officiatingConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { OfficialRecord, CertificationRequirement, OfficiatingStatusTransition } from '@Types/officiatingTypes';

type EvaluationCheck = {
  officialRecord: OfficialRecord;
  requirement: CertificationRequirement & { minimumEvaluationScore: number };
  checkDate: string;
  reasons: string[];
};

type GetOfficialEligibilityArgs = {
  officialRecord: OfficialRecord;
  certificationFamily: string;
  certificationLevel?: string;
  organisationId?: string;
  asOfDate?: string;
};

export function getOfficialEligibility({
  officialRecord,
  certificationFamily,
  certificationLevel,
  organisationId,
  asOfDate,
}: GetOfficialEligibilityArgs): {
  error?: ErrorType;
  success?: boolean;
  eligible?: boolean;
  reasons?: string[];
} {
  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };

  const reasons: string[] = [];
  // no tournament in scope (officiating runs in its own engine), so the competition's UTC date
  const checkDate = asOfDate ?? competitionUtcDate();

  // Check for active suspensions
  const activeSuspensions = officialRecord.suspensions.filter((s) => {
    const from = s.suspendedFrom ?? '0000-00-00';
    const until = s.suspendedUntil ?? '9999-12-31';
    return from <= checkDate && until >= checkDate;
  });

  if (activeSuspensions.length > 0) {
    reasons.push('Official has active suspension(s)');
  }

  // Check for matching active certification
  let matchingCerts = officialRecord.certifications.filter(
    (c) => c.certificationFamily === certificationFamily && c.status === 'ACTIVE',
  );

  if (organisationId) {
    matchingCerts = matchingCerts.filter((c) => c.organisationId === organisationId);
  }

  if (certificationLevel) {
    matchingCerts = matchingCerts.filter((c) => c.certificationLevel === certificationLevel);
  }

  if (matchingCerts.length === 0) {
    const levelSuffix = certificationLevel ? ` ${certificationLevel}` : '';
    reasons.push(`No active ${certificationFamily}${levelSuffix} certification`);
  }

  // Check expiry on matching certs
  const validCerts = matchingCerts.filter((c) => {
    if (c.validUntil && c.validUntil < checkDate) return false;
    if (c.validFrom && c.validFrom > checkDate) return false;
    return true;
  });

  if (matchingCerts.length > 0 && validCerts.length === 0) {
    reasons.push('Matching certification(s) are expired or not yet valid');
  }

  // Check certification requirements if defined
  if (certificationLevel) {
    const requirement = officialRecord.certificationRequirements.find(
      (r) =>
        r.certificationFamily === certificationFamily &&
        r.certificationLevel === certificationLevel &&
        (!organisationId || r.organisationId === organisationId),
    );

    if (requirement) {
      checkRequirementConstraints({
        certificationFamily,
        officialRecord,
        requirement,
        checkDate,
        reasons,
      });
    }
  }

  const eligible = reasons.length === 0;

  return { ...SUCCESS, eligible, reasons };
}

/**
 * A record's status as of a date: the status its last transition on or before that date left it in, or none if it
 * had no transition by then (it did not exist yet). Requirement evidence is read this way, so work completed or
 * approved after the date cannot qualify an official as of it. A record without a history (written before histories
 * were kept) is read at its current status, which is all it can say.
 */
function statusAsOf(
  record: { status: string; statusHistory?: OfficiatingStatusTransition[] },
  checkDate: string,
): string | undefined {
  if (!record.statusHistory?.length) return record.status;
  let status: string | undefined;
  let latest = '';
  for (const transition of record.statusHistory) {
    const at = transition.transitionedAt ?? '';
    if (at.slice(0, 10) > checkDate || at < latest) continue;
    latest = at;
    status = transition.toStatus;
  }
  return status;
}

function checkRequirementConstraints({
  certificationFamily,
  officialRecord,
  requirement,
  checkDate,
  reasons,
}: {
  certificationFamily: string;
  officialRecord: OfficialRecord;
  requirement: CertificationRequirement;
  checkDate: string;
  reasons: string[];
}) {
  if (requirement.minimumAssignments !== undefined) {
    const completedAssignments = officialRecord.assignments.filter((a) => statusAsOf(a, checkDate) === 'COMPLETED');
    if (completedAssignments.length < requirement.minimumAssignments) {
      reasons.push(
        `Insufficient completed assignments: ${completedAssignments.length}/${requirement.minimumAssignments}`,
      );
    }
  }

  if (requirement.minimumEvaluationScore !== undefined) {
    checkMinimumEvaluationScore({ officialRecord, requirement, checkDate, reasons } as EvaluationCheck);
  }

  if (requirement.prerequisiteLevels?.length) {
    const hasPrerequisite = requirement.prerequisiteLevels.some((prereqLevel) =>
      officialRecord.certifications.some(
        (c) =>
          c.certificationFamily === certificationFamily &&
          c.certificationLevel === prereqLevel &&
          (c.status === 'ACTIVE' || c.status === 'EXPIRED'),
      ),
    );
    if (!hasPrerequisite) {
      reasons.push(`Missing prerequisite certification level: ${requirement.prerequisiteLevels.join(' or ')}`);
    }
  }
}

function checkMinimumEvaluationScore({ officialRecord, requirement, checkDate, reasons }: EvaluationCheck) {
  const approvedEvals = officialRecord.evaluations.filter((e) => statusAsOf(e, checkDate) === 'APPROVED');
  if (approvedEvals.length === 0) {
    reasons.push('No approved evaluations');
    return;
  }
  const avgRating = approvedEvals.reduce((sum, e) => sum + e.overallRating, 0) / approvedEvals.length;
  if (avgRating < requirement.minimumEvaluationScore) {
    reasons.push(
      `Average evaluation score ${avgRating.toFixed(2)} below minimum ${requirement.minimumEvaluationScore}`,
    );
  }
}

// Constants
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import { MISSING_OFFICIAL_RECORD } from '@Constants/officiatingConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { nowIso } from '@Tools/clock';

// types
import type { OfficialRecord, EvaluationPolicy } from '@Types/officiatingTypes';

type AddEvaluationPolicyArgs = {
  officialRecord: OfficialRecord;
  evaluationPolicy: EvaluationPolicy;
};

export function addEvaluationPolicy({ officialRecord, evaluationPolicy }: AddEvaluationPolicyArgs): {
  error?: ErrorType;
  context?: { message: string };
  evaluationPolicy?: EvaluationPolicy;
  success?: boolean;
} {
  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };
  if (!evaluationPolicy) return { error: INVALID_VALUES, context: { message: 'Missing evaluationPolicy' } };
  if (!evaluationPolicy.policyName) return { error: INVALID_VALUES, context: { message: 'Missing policyName' } };
  if (!Array.isArray(evaluationPolicy.sections) || evaluationPolicy.sections.length === 0)
    return { error: INVALID_VALUES, context: { message: 'Policy must include at least one section' } };

  officialRecord.evaluationPolicies.push(evaluationPolicy);
  officialRecord.updatedAt = nowIso();

  return { ...SUCCESS, evaluationPolicy };
}

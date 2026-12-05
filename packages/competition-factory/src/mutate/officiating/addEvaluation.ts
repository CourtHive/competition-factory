import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants
import { MISSING_OFFICIAL_RECORD, EVAL_DRAFT } from '@Constants/officiatingConstants';
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { OfficialRecord, OfficialEvaluation, EvaluationScore } from '@Types/officiatingTypes';
import type { DocumentReference } from '@Types/sanctioningTypes';
import type { Extension } from '@Types/tournamentTypes';

type AddEvaluationArgs = {
  officialRecord: OfficialRecord;
  evaluationId?: string;
  evaluatorPersonId: string;
  subjectPersonId?: string;
  tournamentId?: string;
  tournamentName?: string;
  matchUpId?: string;
  evaluationDate?: string;
  overallRating: number;
  policyName?: string;
  scores?: EvaluationScore[];
  comments?: string;
  documentReference?: DocumentReference;
  extensions?: Extension[];
};

export function addEvaluation({
  officialRecord,
  evaluationId,
  evaluatorPersonId,
  subjectPersonId,
  tournamentId,
  tournamentName,
  matchUpId,
  evaluationDate,
  overallRating,
  policyName,
  scores,
  comments,
  documentReference,
  extensions,
}: AddEvaluationArgs): {
  error?: ErrorType;
  context?: { message: string };
  evaluation?: OfficialEvaluation;
  evaluationId?: string;
  success?: boolean;
} {
  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };
  if (!evaluatorPersonId) return { error: INVALID_VALUES, context: { message: 'Missing evaluatorPersonId' } };
  if (overallRating === undefined || overallRating === null)
    return { error: INVALID_VALUES, context: { message: 'Missing overallRating' } };
  if (typeof overallRating !== 'number' || overallRating < 0)
    return { error: INVALID_VALUES, context: { message: 'overallRating must be a non-negative number' } };

  const now = nowIso();

  const evaluation: OfficialEvaluation = {
    evaluationId: evaluationId || UUID(),
    evaluatorPersonId,
    subjectPersonId: subjectPersonId ?? officialRecord.personId,
    tournamentId,
    tournamentName,
    matchUpId,
    evaluationDate: evaluationDate ?? now.split('T')[0],
    overallRating,
    status: EVAL_DRAFT,
    policyName,
    scores: scores ?? [],
    comments,
    documentReference,
    statusHistory: [
      {
        fromStatus: EVAL_DRAFT,
        toStatus: EVAL_DRAFT,
        transitionedAt: now,
        reason: 'Evaluation created',
      },
    ],
    extensions: extensions ?? [],
  };

  officialRecord.evaluations.push(evaluation);
  officialRecord.updatedAt = now;

  return { ...SUCCESS, evaluation, evaluationId: evaluation.evaluationId };
}

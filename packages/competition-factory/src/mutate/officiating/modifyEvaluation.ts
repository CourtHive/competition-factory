import { overallRatingError } from './overallRatingError';

// Constants
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { nowIso } from '@Tools/clock';
import {
  MISSING_OFFICIAL_RECORD,
  EVALUATION_NOT_FOUND,
  EVALUATION_NOT_EDITABLE,
  EVALUATION_EDITABLE,
} from '@Constants/officiatingConstants';

// types
import type { OfficialRecord, OfficialEvaluation, EvaluationScore, EvaluationStatus } from '@Types/officiatingTypes';

type ModifyEvaluationArgs = {
  officialRecord: OfficialRecord;
  evaluationId: string;
  updates: Partial<
    Pick<
      OfficialEvaluation,
      | 'overallRating'
      | 'comments'
      | 'documentReference'
      | 'tournamentId'
      | 'tournamentName'
      | 'matchUpId'
      | 'policyName'
      | 'extensions'
    > & { scores?: EvaluationScore[] }
  >;
};

export function modifyEvaluation({ officialRecord, evaluationId, updates }: ModifyEvaluationArgs): {
  error?: ErrorType;
  context?: { message?: string; evaluationId?: string; status?: EvaluationStatus };
  evaluation?: OfficialEvaluation;
  success?: boolean;
} {
  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };
  if (!evaluationId) return { error: INVALID_VALUES, context: { message: 'Missing evaluationId' } };

  const evaluation = officialRecord.evaluations.find((e) => e.evaluationId === evaluationId);
  if (!evaluation) return { error: EVALUATION_NOT_FOUND, context: { evaluationId } };

  if (!EVALUATION_EDITABLE.includes(evaluation.status)) {
    return { error: EVALUATION_NOT_EDITABLE, context: { status: evaluation.status } };
  }

  // checked before anything is written: an edit may not store a rating creation would refuse
  if (updates.overallRating !== undefined) {
    const ratingError = overallRatingError(updates.overallRating);
    if (ratingError) return ratingError;
  }

  if (updates.overallRating !== undefined) evaluation.overallRating = updates.overallRating;
  if (updates.scores !== undefined) evaluation.scores = updates.scores;
  if (updates.comments !== undefined) evaluation.comments = updates.comments;
  if (updates.documentReference !== undefined) evaluation.documentReference = updates.documentReference;
  if (updates.tournamentId !== undefined) evaluation.tournamentId = updates.tournamentId;
  if (updates.tournamentName !== undefined) evaluation.tournamentName = updates.tournamentName;
  if (updates.matchUpId !== undefined) evaluation.matchUpId = updates.matchUpId;
  if (updates.policyName !== undefined) evaluation.policyName = updates.policyName;
  if (updates.extensions !== undefined) evaluation.extensions = updates.extensions;

  officialRecord.updatedAt = nowIso();

  return { ...SUCCESS, evaluation };
}

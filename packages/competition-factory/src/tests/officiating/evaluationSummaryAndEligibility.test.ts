import { EVAL_APPROVED, EVAL_REVIEWED, EVAL_SUBMITTED } from '@Constants/officiatingConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { officiatingEngine } from '@Assemblies/engines/officiating';
import { setClock } from '@Tools/clock';
import { expect, it } from 'vitest';

/**
 *  - An edit may not store an overall rating that creation refuses.
 *  - A summary for a named policy is about that policy's evaluations only: count, average, latest and threshold.
 *  - Eligibility as of a date counts the assignments completed and evaluations approved by that date, read from each
 *    record's status history, so later work cannot qualify an official retroactively.
 */
const MONDAY = '2026-06-15';
const TUESDAY = '2026-06-16';

function loadOfficial() {
  officiatingEngine.reset();
  officiatingEngine.createOfficialRecord({ personId: 'official', organisationId: 'org' });
}

function approve(evaluationId: string) {
  for (const toStatus of [EVAL_SUBMITTED, EVAL_REVIEWED, EVAL_APPROVED]) {
    expect(officiatingEngine.transitionEvaluationStatus({ evaluationId, toStatus }).success).toBe(true);
  }
}

it('an edit cannot store a rating that creation refuses', () => {
  loadOfficial();
  const evaluatorPersonId = 'evaluator';
  expect(officiatingEngine.addEvaluation({ evaluatorPersonId, overallRating: -1 }).error).toEqual(INVALID_VALUES);
  const { evaluationId } = officiatingEngine.addEvaluation({ evaluatorPersonId, overallRating: 4 });

  for (const overallRating of [-1, Number.NaN, null]) {
    const result: any = officiatingEngine.modifyEvaluation({ evaluationId, updates: { overallRating } as any });
    expect(result.error).toEqual(INVALID_VALUES);
  }
  // nothing was written, and a valid edit still is
  expect(officiatingEngine.getEvaluations({}).evaluations?.[0]?.overallRating).toEqual(4);
  expect(officiatingEngine.modifyEvaluation({ evaluationId, updates: { overallRating: 3 } }).success).toBe(true);
  approve(evaluationId!);
  expect(officiatingEngine.getEvaluationSummary({}).summary).toMatchObject({ evaluationCount: 1, averageRating: 3 });
});

it('a named policy summary counts only that policy, so an unrelated evaluation cannot pass it', () => {
  loadOfficial();
  const policyName = 'Chair';
  officiatingEngine.addEvaluationPolicy({
    evaluationPolicy: {
      policyName,
      policyVersion: '1',
      organisationId: 'org',
      officialRoleSubtype: 'CHAIR_UMPIRE',
      sections: [{ sectionId: 'main', sectionName: 'Overall', criteria: [] }],
      scoringMethod: 'SIMPLE_AVERAGE',
      passingThreshold: 3,
    },
  });
  const evaluatorPersonId = 'evaluator';
  const chair = officiatingEngine.addEvaluation({
    evaluatorPersonId,
    policyName,
    overallRating: 2,
    evaluationDate: MONDAY,
  });
  approve(chair.evaluationId!);
  const unrelated = officiatingEngine.addEvaluation({ evaluatorPersonId, overallRating: 4, evaluationDate: TUESDAY });
  approve(unrelated.evaluationId!);

  expect(officiatingEngine.getEvaluationSummary({ policyName }).summary).toMatchObject({
    evaluationCount: 1,
    averageRating: 2,
    latestRating: 2,
    latestDate: MONDAY,
    meetsThreshold: false,
  });
  // with no policy named, the summary covers every approved evaluation
  expect(officiatingEngine.getEvaluationSummary({}).summary).toMatchObject({ evaluationCount: 2, averageRating: 3 });
  // and a policy with no evaluations of its own summarises nothing
  expect(officiatingEngine.getEvaluationSummary({ policyName: 'Line' }).summary).toEqual({
    evaluationCount: 0,
    averageRating: 0,
  });
});

it('eligibility as of a date counts only the evidence that existed on that date', () => {
  try {
    setClock(`${MONDAY}T08:00:00Z`);
    loadOfficial();
    const credential = { certificationFamily: 'UMPIRE', certificationLevel: 'BRONZE_BADGE', organisationId: 'org' };
    officiatingEngine.addCertification({ ...credential, validFrom: MONDAY });
    officiatingEngine.addCertificationRequirement({
      ...credential,
      requirements: [{ itemId: 'work', description: 'Court experience', required: false }],
      minimumAssignments: 1,
      minimumEvaluationScore: 3,
    });
    const eligibilityOn = (asOfDate: string) => officiatingEngine.getOfficialEligibility({ ...credential, asOfDate });
    const mondayAnswer = {
      eligible: false,
      reasons: ['Insufficient completed assignments: 0/1', 'No approved evaluations'],
    };
    expect(eligibilityOn(MONDAY)).toMatchObject(mondayAnswer);

    setClock(`${TUESDAY}T16:00:00Z`);
    const { assignmentId } = officiatingEngine.assignOfficial({
      tournamentId: 'tuesday-event',
      roleSubtype: 'CHAIR_UMPIRE',
      startDate: TUESDAY,
      endDate: TUESDAY,
    });
    for (const toStatus of ['CONFIRMED', 'COMPLETED'] as const) {
      expect(officiatingEngine.transitionAssignmentStatus({ assignmentId, toStatus }).success).toBe(true);
    }
    const evaluation = officiatingEngine.addEvaluation({
      evaluationDate: TUESDAY,
      evaluatorPersonId: 'evaluator',
      overallRating: 4,
    });
    approve(evaluation.evaluationId!);

    // Tuesday's work qualifies the official as of Tuesday, and not as of Monday
    expect(eligibilityOn(TUESDAY)).toMatchObject({ eligible: true, reasons: [] });
    expect(eligibilityOn(MONDAY)).toMatchObject(mondayAnswer);
  } finally {
    setClock();
  }
});

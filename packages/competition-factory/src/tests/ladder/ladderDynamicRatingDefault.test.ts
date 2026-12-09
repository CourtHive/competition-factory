import { defined } from '@Tests/helpers/defined';
import { expect, test, describe } from 'vitest';

import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { RATING as RATING_ORDER, RESULT } from '@Constants/ladderConstants';
import { POLICY_TYPE_LADDER } from '@Constants/policyConstants';
import { LADDER } from '@Constants/drawDefinitionConstants';
import { DYNAMIC, RATING } from '@Constants/scaleConstants';
import { SINGLES } from '@Constants/eventConstants';
import { ELO } from '@Constants/ratingConstants';

/**
 * Dynamic is the default rating mode for a rating ladder (ladder.md, "Ratings on a rating-ordered
 * ladder"): a validated result updates `<ratingType>.DYNAMIC` unless the policy opts out with
 * `dynamicRating: false`, which is the External mode — results never touch ratings.
 */
const ISO = (day: number) => `2026-03-${String(day).padStart(2, '0')}T10:00:00.000Z`;

function ratingLadder(policy: Record<string, unknown>) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: LADDER, drawSize: 4 }],
    setState: true,
  });
  const { drawId } = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0];
  const participantIds = defined(tournamentRecord.participants, 'participants')
    .slice(0, 4)
    .map((p: any) => p.participantId);

  const attached = tournamentEngine.attachPolicies({ drawId, policyDefinitions: { [POLICY_TYPE_LADDER]: policy } });
  expect(attached.success).toEqual(true);

  participantIds.forEach((participantId: string, index: number) => {
    const scaleItem = { scaleType: RATING, eventType: SINGLES, scaleName: ELO, scaleValue: 1800 - index * 10 };
    expect(tournamentEngine.setParticipantScaleItem({ participantId, scaleItem }).success).toEqual(true);
    expect(tournamentEngine.addLadderParticipant({ participantId, addedAt: ISO(1), drawId }).success).toEqual(true);
  });

  return { drawId };
}

function playAndConfirm(drawId: string) {
  const standing: any = tournamentEngine.getLadderStanding({ drawId });
  const defenderParticipantId = standing[0].participantId;
  const challengerParticipantId = standing[1].participantId;

  const issued: any = tournamentEngine.issueChallenge({
    challengerParticipantId,
    defenderParticipantId,
    issuedAt: ISO(1),
    drawId,
  });
  expect(issued.success).toEqual(true);
  const { matchUpId } = issued;
  expect(tournamentEngine.acceptChallenge({ matchUpId, respondedAt: ISO(2), drawId }).success).toEqual(true);
  const submitted = tournamentEngine.submitResult({
    participantId: challengerParticipantId,
    outcome: { winningSide: 1, score: { scoreStringSide1: '6-1 6-1' } },
    submittedAt: ISO(3),
    matchUpId,
    drawId,
  });
  expect(submitted.success).toEqual(true);
  const confirmed = tournamentEngine.confirmResult({
    participantId: defenderParticipantId,
    confirmedAt: ISO(4),
    matchUpId,
    drawId,
  });
  expect(confirmed.success).toEqual(true);

  const moved: any = tournamentEngine.applyLadderMovement({ trigger: RESULT, appliedAt: ISO(4), matchUpId, drawId });
  expect(moved.success).toEqual(true);
  expect(moved.moved).toEqual(false);
  return { moved, challengerParticipantId, defenderParticipantId };
}

function dynamicValueOf(participantId: string) {
  const { participant } = tournamentEngine.findParticipant({ participantId });
  return participant?.timeItems?.find((item: any) => item.itemType === `SCALE.${RATING}.${SINGLES}.${ELO}.${DYNAMIC}`);
}

describe('a rating ladder defaults to Dynamic ratings', () => {
  test('with no dynamicRating set, a validated result updates the DYNAMIC scale', () => {
    const { drawId } = ratingLadder({ ordering: RATING_ORDER, ratingType: ELO });
    expect(tournamentEngine.getLadderPolicy({ drawId }).dynamicRating).toEqual(true);

    const { moved, challengerParticipantId, defenderParticipantId } = playAndConfirm(drawId);
    expect(moved.ratingsUpdated).toEqual(true);
    expect(dynamicValueOf(challengerParticipantId)).toBeDefined();
    expect(dynamicValueOf(defenderParticipantId)).toBeDefined();

    // ratings 10 apart: the upset moves enough to reorder the derived standing
    const after: any = tournamentEngine.getLadderStanding({ drawId });
    expect(after[0].participantId).toEqual(challengerParticipantId);
    expect(after[1].participantId).toEqual(defenderParticipantId);
  });

  test('dynamicRating: false opts out — External mode, results never touch ratings', () => {
    const { drawId } = ratingLadder({ ordering: RATING_ORDER, ratingType: ELO, dynamicRating: false });
    expect(tournamentEngine.getLadderPolicy({ drawId }).dynamicRating).toEqual(false);

    const { moved, challengerParticipantId, defenderParticipantId } = playAndConfirm(drawId);
    expect(moved.ratingsUpdated).toBeUndefined();
    expect(dynamicValueOf(challengerParticipantId)).toBeUndefined();
    expect(dynamicValueOf(defenderParticipantId)).toBeUndefined();

    // the standing holds on the published ratings until an operator refreshes them
    const after: any = tournamentEngine.getLadderStanding({ drawId });
    expect(after[0].participantId).toEqual(defenderParticipantId);
    expect(after[1].participantId).toEqual(challengerParticipantId);
  });
});

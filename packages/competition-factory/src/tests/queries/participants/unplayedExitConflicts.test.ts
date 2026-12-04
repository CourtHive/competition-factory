import POLICY_SCHEDULING_DEFAULT from '@Fixtures/policies/POLICY_SCHEDULING_DEFAULT';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * `getParticipants` with `scheduleAnalysis` passes over a walkover or a default with no score, which was not played,
 * whether it is scheduled before or after the matchUp it would conflict with. A default with a score was played.
 */

const day = '2026-09-12';

/** the same two players meet in two SINGLES draws of two: draw `a` at 10:00, draw `b` at 10:30 */
function setup() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawId: 'a', drawSize: 2 },
      { drawId: 'b', drawSize: 2 },
    ],
    participantsProfile: { participantsCount: 2 },
    policyDefinitions: POLICY_SCHEDULING_DEFAULT,
    startDate: day,
    endDate: day,
    setState: true,
    nonRandom: 1,
  });
  const matchUps = tournamentEngine.allTournamentMatchUps().matchUps as any[];
  const [first, later] = ['a', 'b'].map((drawId) => matchUps.find((m) => m.drawId === drawId));
  for (const [matchUp, scheduledTime] of [
    [first, '10:00'],
    [later, '10:30'],
  ]) {
    const schedule = { scheduledDate: day, scheduledTime };
    const result = tournamentEngine.addMatchUpScheduleItems({
      drawId: matchUp.drawId,
      matchUpId: matchUp.matchUpId,
      schedule,
    });
    expect(result.success).toBe(true);
  }
  const player = first.sides[0].participantId;
  expect(later.sides.map((side) => side.participantId)).toContain(player);
  return { first, later, player };
}

function conflictsFor(participantId: string) {
  const { participants } = tournamentEngine.getParticipants({ scheduleAnalysis: true, withMatchUps: true });
  return participants.find((p) => p.participantId === participantId).scheduleConflicts;
}

function setOutcome(matchUp: any, outcome: any) {
  const result = tournamentEngine.setMatchUpStatus({ drawId: matchUp.drawId, matchUpId: matchUp.matchUpId, outcome });
  expect(result.success).toBe(true);
}

const conflict = (prior: any, later: any) => ({
  priorScheduledMatchUpId: prior.matchUpId,
  matchUpIdWithConflict: later.matchUpId,
});

it('two matchUps too close together conflict', () => {
  const { first, later, player } = setup();
  expect(conflictsFor(player)).toEqual([conflict(first, later)]);
});

it.each([WALKOVER, DEFAULTED])('an unplayed %s scheduled first is passed over', (matchUpStatus) => {
  const { first, player } = setup();
  setOutcome(first, { matchUpStatus, winningSide: 1 });
  expect(conflictsFor(player)).toEqual([]);
});

it.each([WALKOVER, DEFAULTED])('an unplayed %s scheduled later is passed over', (matchUpStatus) => {
  const { later, player } = setup();
  setOutcome(later, { matchUpStatus, winningSide: 1 });
  expect(conflictsFor(player)).toEqual([]);
});

it('a default with a score was played, and still conflicts', () => {
  const { first, later, player } = setup();
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({
    matchUpStatus: DEFAULTED,
    scoreString: '6-1 2-1',
    winningSide: 1,
  });
  setOutcome(first, outcome);
  expect(conflictsFor(player)).toEqual([conflict(first, later)]);
});

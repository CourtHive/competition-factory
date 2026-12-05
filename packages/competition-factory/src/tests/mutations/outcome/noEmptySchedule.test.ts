import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { BYE, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { MatchUp } from '@Types/tournamentTypes';

/**
 * A matchUp whose time is withdrawn keeps no empty `schedule`. A double exit beside a BYE produces a result on a
 * consolation matchUp that held no schedule; the result is stamped, then withdrawn when the matchUp becomes a BYE
 * (`doubleExitPropagateBye: false`), and the schedule object the stamp created goes with it.
 */

const drawId = 'd';

const storedMatchUps = (): MatchUp[] =>
  tournamentEngine.getEvent({ drawId }).drawDefinition.structures.flatMap((structure) => structure.matchUps ?? []);

it('leaves no empty schedule on a consolation matchUp a double exit turns into a BYE', () => {
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { progression: { doubleExitPropagateBye: false } },
    drawProfiles: [{ drawId, drawSize: 16, drawType: FIRST_MATCH_LOSER_CONSOLATION, participantsCount: 12 }],
    setState: true,
    nonRandom: 1,
  });
  const inContext = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const main1 = inContext.filter((m) => m.structureName === 'Main' && m.roundNumber === 1);
  const target = main1.find((m) => m.roundPosition === 2)!;
  expect(target.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(main1.find((m) => m.roundPosition === 1)?.matchUpStatus).toBe(BYE);
  const unscheduled = new Set(
    storedMatchUps()
      .filter((m) => !('schedule' in m))
      .map((m) => m.matchUpId),
  );

  const outcome = { matchUpStatus: DOUBLE_WALKOVER };
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: target.matchUpId, outcome }).success).toBe(true);

  const consolation = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((m) => m.structureName === 'Consolation' && m.roundNumber === 2 && m.roundPosition === 1)!;
  expect(consolation.matchUpStatus).toBe(BYE);
  const emptied = storedMatchUps().filter(
    (m) => unscheduled.has(m.matchUpId) && m.schedule && !Object.keys(m.schedule).length,
  );
  expect(emptied.map((m) => m.matchUpId)).toEqual([]);
  expect(storedMatchUps().find((m) => m.matchUpId === consolation.matchUpId)).not.toHaveProperty('schedule');
});

function singleMatchUp() {
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawId, drawSize: 4 }], setState: true, nonRandom: 1 });
  const matchUp = storedMatchUps().find((m) => m.roundNumber === 1 && !m.schedule)!;
  expect(matchUp).toBeDefined();
  return matchUp.matchUpId;
}
const scheduleOf = (matchUpId: string) => storedMatchUps().find((m) => m.matchUpId === matchUpId)!;
// a call time on the tournament's opening day: one before it is refused, and the mock tournament starts today
const openingDayCall = () => `${tournamentEngine.getTournament().tournamentRecord.startDate}T09:00:00.000Z`;

it('leaves no empty schedule when a score is removed', () => {
  const matchUpId = singleMatchUp();
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
  expect(scheduleOf(matchUpId).schedule).toHaveProperty('scoredTime');
  const removal = { drawId, matchUpId, outcome: {}, removeScore: true };
  expect(tournamentEngine.setMatchUpStatus(removal).success).toBe(true);
  expect(scheduleOf(matchUpId)).not.toHaveProperty('schedule');
});

it('leaves no empty schedule when a call time or a schedule lock is withdrawn', () => {
  const matchUpId = singleMatchUp();
  const calledAt = openingDayCall();
  expect(tournamentEngine.setMatchUpCalledAt({ drawId, matchUpId, calledAt }).success).toBe(true);
  expect(scheduleOf(matchUpId).schedule).toEqual({ calledAt });
  expect(tournamentEngine.setMatchUpCalledAt({ drawId, matchUpId, calledAt: null }).success).toBe(true);
  expect(scheduleOf(matchUpId)).not.toHaveProperty('schedule');

  expect(tournamentEngine.setMatchUpScheduleLock({ drawId, matchUpId, lock: {} }).success).toBe(true);
  expect(scheduleOf(matchUpId).schedule).toHaveProperty('lock');
  expect(tournamentEngine.setMatchUpScheduleLock({ drawId, matchUpId, lock: null }).success).toBe(true);
  expect(scheduleOf(matchUpId)).not.toHaveProperty('schedule');
});

it('keeps the attributes a withdrawal leaves', () => {
  const matchUpId = singleMatchUp();
  const calledAt = openingDayCall();
  expect(tournamentEngine.setMatchUpCalledAt({ drawId, matchUpId, calledAt }).success).toBe(true);
  expect(tournamentEngine.setMatchUpScheduleLock({ drawId, matchUpId, lock: {} }).success).toBe(true);
  expect(tournamentEngine.setMatchUpCalledAt({ drawId, matchUpId, calledAt: null }).success).toBe(true);
  expect(scheduleOf(matchUpId).schedule).toEqual({ lock: expect.any(Object) });
});

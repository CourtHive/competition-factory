import { captureNotices } from '../../notifications/noticeConformance/harness';
import {
  DRAW_ID,
  attachLineUps,
  cleared,
  enter,
  expectRefused,
  matchUpAt,
  matchUps,
  newDraw,
  played,
  record,
} from './callExamples';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, describe, expect, it } from 'vitest';

// constants
import { DOUBLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import {
  ABANDONED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import {
  CANNOT_CHANGE_WINNING_SIDE,
  DRAW_POSITION_ASSIGNED,
  INVALID_SCORE,
  INVALID_TIE_FORMAT,
  INVALID_VALUES,
  MATCHUP_NOT_FOUND,
} from '@Constants/errorConditionConstants';

/**
 * How a result call behaves whatever it is asked: a refusal is decided before anything is written, a call for several
 * results treats each result on its own, and the call is told what to act on by id.
 */

afterEach(() => tournamentEngine.reset());

const first = { roundNumber: 1, roundPosition: 1 };
const second = { roundNumber: 1, roundPosition: 2 };
const semifinal = { roundNumber: 2, roundPosition: 1 };

/** an eight draw whose first semifinal has been played, so that the winner of its first matchUp cannot be changed */
function playedSemifinal() {
  newDraw();
  enter(first, played(1));
  enter(second, played(1));
  enter(semifinal, played(1));
  return { drawId: DRAW_ID, matchUpId: matchUpAt(first).matchUpId };
}

describe('a refused call changes nothing', () => {
  it('leaves the record as it was when a result is refused', () => {
    const { drawId, matchUpId } = playedSemifinal();
    expectRefused(
      () => tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: played(2) }),
      CANNOT_CHANGE_WINNING_SIDE,
    );
    expect(matchUpAt(first)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });

  it('leaves the record as it was when the refused result is one step of a queue that does not roll back', () => {
    const { drawId, matchUpId } = playedSemifinal();
    expectRefused(
      () =>
        tournamentEngine.executionQueue(
          [{ method: 'setMatchUpStatus', params: { drawId, matchUpId, outcome: played(2) } }],
          false,
        ),
      CANNOT_CHANGE_WINNING_SIDE,
    );
  });

  it('refuses a BYE placed on an occupied position before anything is written', () => {
    newDraw({ automated: false });
    const { structureId } = matchUpAt(first);
    const [participantId] = record().participants.map((participant: any) => participant.participantId);
    const placed = tournamentEngine.assignDrawPosition({
      drawId: DRAW_ID,
      structureId,
      drawPosition: 1,
      participantId,
    });
    expect(placed.success).toBe(true);
    const refused = expectRefused(
      () => tournamentEngine.assignDrawPositionBye({ drawId: DRAW_ID, structureId, drawPosition: 1 }),
      DRAW_POSITION_ASSIGNED,
    );
    expect(refused.success).toBeUndefined();
  });

  it('writes to no loaded record when a result is refused while two records are loaded', () => {
    const { drawId, matchUpId } = playedSemifinal();
    const mine = record();
    const other = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }] }).tournamentRecord;
    tournamentEngine.setState([mine, other]);
    tournamentEngine.setTournamentId(mine.tournamentId);
    expectRefused(
      () => tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: played(2) }),
      CANNOT_CHANGE_WINNING_SIDE,
      [mine.tournamentId, other.tournamentId],
    );
  });
});

describe('a call for several results treats each result on its own', () => {
  function severalResults(rollbackOnError?: boolean) {
    const { tournamentRecord } = newDraw();
    const { tournamentId } = tournamentRecord;
    const eventId = tournamentRecord.events[0].eventId;
    const ids = { tournamentId, eventId, drawId: DRAW_ID };
    const outcomes = [
      { ...ids, matchUpId: matchUpAt(first).matchUpId, ...played(1) },
      { ...ids, matchUpId: 'no-such-matchUp', ...played(1) },
      { ...ids, matchUpId: matchUpAt(second).matchUpId, ...played(2) },
    ];
    const before = record();
    let result: any;
    const notices = captureNotices(() => {
      result = tournamentEngine.bulkMatchUpStatusUpdate({ outcomes, ...(rollbackOnError && { rollbackOnError }) });
    });
    return { result, notices, outcomes, before };
  }

  it('keeps the results that were accepted and gives every result its own answer', () => {
    const { result, outcomes } = severalResults();
    expect(result.error).toEqual(MATCHUP_NOT_FOUND);
    expect(result.results.map((entry: any) => entry.success ?? entry.error)).toEqual([true, MATCHUP_NOT_FOUND, true]);
    expect(result.results.map((entry: any) => entry.matchUpId)).toEqual(outcomes.map((outcome) => outcome.matchUpId));
    expect(matchUpAt(first)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(matchUpAt(second)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    // both winners have advanced
    expect(matchUpAt(semifinal).drawPositions.filter(Boolean)).toHaveLength(2);
  });

  it('says that work was committed beside its error, and announces the accepted results only', () => {
    const { result, notices, outcomes } = severalResults();
    expect(result.error).toEqual(MATCHUP_NOT_FOUND);
    expect(result.committed).toBe(true);
    const announced = notices
      .filter((notice) => notice.topic === MODIFY_MATCHUP)
      .map((notice) => notice.payload.matchUp.matchUpId);
    expect(announced).toContain(outcomes[0].matchUpId);
    expect(announced).toContain(outcomes[2].matchUpId);
    expect(announced).not.toContain(outcomes[1].matchUpId);
  });

  it('writes nothing for a refused result on a real matchUp, and does not announce it', () => {
    const { tournamentRecord } = newDraw();
    const ids = {
      tournamentId: tournamentRecord.tournamentId,
      eventId: tournamentRecord.events[0].eventId,
      drawId: DRAW_ID,
    };
    const impossible = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 7, winningSide: 2 }] };
    const refusedId = matchUpAt(second).matchUpId;
    const untouched = matchUpAt(second);
    const outcomes = [
      { ...ids, matchUpId: matchUpAt(first).matchUpId, ...played(1) },
      { ...ids, matchUpId: refusedId, matchUpStatus: COMPLETED, winningSide: 2, score: impossible },
    ];
    let result: any;
    const notices = captureNotices(() => {
      result = tournamentEngine.bulkMatchUpStatusUpdate({ outcomes });
    });
    expect(result.error).toEqual(INVALID_SCORE);
    expect(result.results.map((entry: any) => entry.success ?? entry.error)).toEqual([true, INVALID_SCORE]);
    expect(matchUpAt(second)).toStrictEqual(untouched);
    const announced = notices.map((notice) => notice.payload?.matchUp?.matchUpId).filter(Boolean);
    expect(announced).toContain(outcomes[0].matchUpId);
    expect(announced).not.toContain(refusedId);
  });

  it('restores everything, says nothing was committed and announces nothing when asked to roll back', () => {
    const { result, notices, before } = severalResults(true);
    expect(result.error).toEqual(MATCHUP_NOT_FOUND);
    expect(result.committed).toBeUndefined();
    expect(notices).toEqual([]);
    expect(matchUpAt(first).matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(matchUpAt(second).matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(record()).toStrictEqual(before);
  });
});

describe('a call is told what to act on by id', () => {
  it.each(['structure', 'matchUpsMap', 'inContextDrawMatchUps', 'loserMatchUp', 'byeFromPropagation'])(
    'refuses a BYE placement that hands in %s instead of leaving the engine to find it',
    (key) => {
      newDraw({ automated: false });
      const { structureId } = matchUpAt(first);
      const refused = expectRefused(
        () => tournamentEngine.assignDrawPositionBye({ drawId: DRAW_ID, structureId, drawPosition: 1, [key]: {} }),
        INVALID_VALUES,
      );
      expect(JSON.stringify(refused)).toContain(key);
      // the same placement without it is accepted
      const placed = tournamentEngine.assignDrawPositionBye({ drawId: DRAW_ID, structureId, drawPosition: 1 });
      expect(placed.success).toBe(true);
    },
  );

  it('refuses a format for team matchUps given to a draw of an event that is not a team event', () => {
    const { tournamentRecord } = newDraw({ eventType: SINGLES });
    const eventId = tournamentRecord.events[0].eventId;
    const tieFormat = {
      collectionDefinitions: [{ collectionId: 'singles', matchUpType: SINGLES, matchUpCount: 3, matchUpValue: 1 }],
      winCriteria: { valueGoal: 2 },
    };
    for (const scope of [
      { eventId },
      { drawId: DRAW_ID },
      { drawId: DRAW_ID, matchUpId: matchUpAt(first).matchUpId },
    ]) {
      expectRefused(
        () => tournamentEngine.setMatchUpFormat({ ...scope, matchUpFormat: 'SET1-S:6/TB7', tieFormat }),
        INVALID_TIE_FORMAT,
      );
    }
  });

  it('refuses a result for a draw id that two loaded tournaments share, until the tournament is named', () => {
    const { tournamentRecord: one } = newDraw();
    const two = structuredClone(one);
    two.tournamentId = 'the-other-tournament';
    tournamentEngine.setState([one, two]);
    tournamentEngine.setTournamentId(undefined);
    const ids = [one.tournamentId, two.tournamentId];
    const matchUpId = one.events[0].drawDefinitions[0].structures[0].matchUps.find(
      (matchUp: any) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1,
    ).matchUpId;
    expectRefused(
      () => tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome: played(1) }),
      INVALID_VALUES,
      ids,
    );
    const named = tournamentEngine.setMatchUpStatus({
      tournamentId: two.tournamentId,
      outcome: played(1),
      drawId: DRAW_ID,
      matchUpId,
    });
    expect(named.success).toBe(true);
    const stored = (tournamentId: string) =>
      record(tournamentId).events[0].drawDefinitions[0].structures[0].matchUps.find(
        (matchUp: any) => matchUp.matchUpId === matchUpId,
      );
    expect(stored(two.tournamentId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(stored(one.tournamentId).winningSide).toBeUndefined();
    expect(stored(one.tournamentId).matchUpStatus).not.toEqual(COMPLETED);
  });
});

describe('every refusal met on a walk through a draw changes nothing', () => {
  const partial = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
  const outcomes: Record<string, unknown>[] = [
    played(1),
    played(2),
    cleared,
    { winningSide: 1 },
    { matchUpStatus: WALKOVER, winningSide: 2 },
    { matchUpStatus: DEFAULTED, winningSide: 1, score: partial },
    { matchUpStatus: RETIRED, winningSide: 2, score: partial },
    { matchUpStatus: DOUBLE_WALKOVER },
    { matchUpStatus: DOUBLE_DEFAULT },
    { matchUpStatus: IN_PROGRESS, score: partial },
    { matchUpStatus: ABANDONED },
    // never acceptable: a set that cannot end 3-7, a negative score, a winner that is no side
    { matchUpStatus: COMPLETED, winningSide: 1, score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 7 }] } },
    { matchUpStatus: IN_PROGRESS, score: { sets: [{ setNumber: 1, side1Score: -1, side2Score: 1 }] } },
    { winningSide: 3 },
  ];
  const options: Record<string, unknown>[] = [
    {},
    {},
    { propagateExitStatus: true },
    { propagateExitStatus: false },
    { allowChangePropagation: true },
    { schedule: { startTime: '10:00', endTime: '09:00' } },
  ];
  const tieFormat = {
    collectionDefinitions: [
      {
        collectionId: 'singles',
        matchUpType: SINGLES,
        matchUpCount: 3,
        matchUpValue: 1,
        matchUpFormat: 'SET3-S:6/TB7',
      },
    ],
    winCriteria: { valueGoal: 2 },
  };

  /** the same choices every run: a small generator of numbers below one, started from a seed */
  function chooser(seed: number) {
    let state = seed;
    return <T>(list: T[]): T => {
      state = (state * 1664525 + 1013904223) % 4294967296;
      return list[Math.floor((state / 4294967296) * list.length)];
    };
  }

  it.each([
    ['a draw with a consolation', { drawType: FIRST_MATCH_LOSER_CONSOLATION }, 11],
    ['a draw played twice through', { drawType: DOUBLE_ELIMINATION }, 12],
    ['a draw in groups', { drawType: ROUND_ROBIN }, 13],
    ['a team draw with a consolation', { drawType: FIRST_MATCH_LOSER_CONSOLATION, eventType: TEAM, tieFormat }, 14],
  ])('in %s', (_, drawProfile, seed) => {
    newDraw(drawProfile);
    if ('eventType' in drawProfile) attachLineUps();
    const choose = chooser(seed);
    let refusals = 0;
    let accepted = 0;
    for (let step = 0; step < 60; step++) {
      const targets = matchUps().flatMap((matchUp) => [matchUp, ...(matchUp.tieMatchUps ?? [])]);
      const { matchUpId } = choose(targets);
      const call = { drawId: DRAW_ID, matchUpId, outcome: choose(outcomes), ...choose(options) };
      const before = record();
      let result: any;
      const notices = captureNotices(() => {
        result = tournamentEngine.setMatchUpStatus(call);
      });
      if (result.success) {
        accepted += 1;
        continue;
      }
      refusals += 1;
      expect(result.error, JSON.stringify(call)).toBeDefined();
      expect(notices, JSON.stringify(call)).toEqual([]);
      expect(record(), JSON.stringify(call)).toStrictEqual(before);
    }
    expect(refusals).toBeGreaterThan(10);
    expect(accepted).toBeGreaterThan(10);
  });
});

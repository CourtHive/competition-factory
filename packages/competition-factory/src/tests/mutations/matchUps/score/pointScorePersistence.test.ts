import { validateScore } from '@Scoring/analysis/validateScore';
import { reverseScore } from '@Scoring/views/reverseScore';
import { mocksEngine } from '@Assemblies/engines/mock';
import { tournamentEngine } from '@Engines/syncEngine';
import { defined } from '@Tests/helpers/defined';
import { expect, describe, test } from 'vitest';

// constants and types
import { COMPLETED, RETIRED, IN_PROGRESS, SUSPENDED } from '@Constants/matchUpStatusConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { MatchUpOutcome, ResultType } from '@Types/factoryTypes';
import type { Score } from '@Types/tournamentTypes';

// ──────────────────────────────────────────────────────────────────────────────
// reverseScore — point score preservation
// ──────────────────────────────────────────────────────────────────────────────

describe('reverseScore preserves point scores', () => {
  test('swaps numeric side1PointScore and side2PointScore', () => {
    const score = {
      sets: [
        {
          side1Score: 6,
          side2Score: 4,
          winningSide: 1,
          setNumber: 1,
        },
        {
          side1Score: 3,
          side2Score: 2,
          side1PointScore: 30,
          side2PointScore: 15,
          setNumber: 2,
        },
      ],
    };

    const reversedScore = defined(reverseScore({ score }).reversedScore);

    // First set: no point scores, just game scores swapped
    expect(reversedScore.sets[0].side1Score).toBe(4);
    expect(reversedScore.sets[0].side2Score).toBe(6);
    expect(reversedScore.sets[0].winningSide).toBe(2);

    // Second set: point scores should be swapped (like tiebreak scores)
    expect(reversedScore.sets[1].side1Score).toBe(2);
    expect(reversedScore.sets[1].side2Score).toBe(3);
    expect(reversedScore.sets[1].side1PointScore).toBe(15);
    expect(reversedScore.sets[1].side2PointScore).toBe(30);
  });

  test('swaps string point scores (tennis game scores: "AD", "40", etc.)', () => {
    const score = {
      sets: [
        {
          side1Score: 5,
          side2Score: 5,
          side1PointScore: 'AD',
          side2PointScore: '40',
          setNumber: 1,
        },
      ],
    };

    const reversedScore = defined(reverseScore({ score }).reversedScore);

    expect(reversedScore.sets[0].side1Score).toBe(5);
    expect(reversedScore.sets[0].side2Score).toBe(5);
    expect(reversedScore.sets[0].side1PointScore).toBe('40');
    expect(reversedScore.sets[0].side2PointScore).toBe('AD');
  });

  test('swaps point scores alongside tiebreak scores', () => {
    const score = {
      sets: [
        {
          side1Score: 6,
          side2Score: 6,
          side1TiebreakScore: 5,
          side2TiebreakScore: 3,
          side1PointScore: '15',
          side2PointScore: '30',
          setNumber: 1,
        },
      ],
    };

    const reversedScore = defined(reverseScore({ score }).reversedScore);

    expect(reversedScore.sets[0].side1TiebreakScore).toBe(3);
    expect(reversedScore.sets[0].side2TiebreakScore).toBe(5);
    expect(reversedScore.sets[0].side1PointScore).toBe('30');
    expect(reversedScore.sets[0].side2PointScore).toBe('15');
  });

  test('does not add point score keys when not present on original set', () => {
    const score = {
      sets: [
        {
          side1Score: 6,
          side2Score: 4,
          winningSide: 1,
          setNumber: 1,
        },
      ],
    };

    const reversedScore = defined(reverseScore({ score }).reversedScore);

    // definedAttributes strips undefined values, so keys should not exist
    expect(reversedScore.sets[0]).not.toHaveProperty('side1PointScore');
    expect(reversedScore.sets[0]).not.toHaveProperty('side2PointScore');
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// setMatchUpStatus — point score preservation through scoring pipeline
// ──────────────────────────────────────────────────────────────────────────────

describe('setMatchUpStatus preserves point scores', () => {
  test('retains point scores on sets after setMatchUpStatus', () => {
    const drawId = 'drawId';
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, idPrefix: 'm' }],
    });

    tournamentEngine.setState(tournamentRecord);

    const outcome: MatchUpOutcome = {
      winningSide: 1,
      score: {
        sets: [
          {
            side1Score: 6,
            side2Score: 4,
            side1PointScore: 30,
            side2PointScore: 15,
            winningSide: 1,
            setNumber: 1,
          },
          {
            side1Score: 6,
            side2Score: 3,
            winningSide: 1,
            setNumber: 2,
          },
        ],
      },
      matchUpStatus: COMPLETED,
    };

    const result: ResultType = tournamentEngine.setMatchUpStatus({
      matchUpId: 'm-1-1',
      drawId,
      outcome,
      disableScoreValidation: true,
    });
    expect(result.success).toBe(true);

    const matchUps = defined(tournamentEngine.allTournamentMatchUps().matchUps, 'matchUps');
    const matchUp = defined(
      matchUps.find((m) => m.matchUpId === 'm-1-1'),
      'matchUp',
    );
    expect(matchUp).toBeDefined();

    const set1 = defined(matchUp.score?.sets, 'sets').find((s) => s.setNumber === 1);
    expect(set1?.side1PointScore).toBe(30);
    expect(set1?.side2PointScore).toBe(15);
  });

  test('does not filter out sets with only point scores (no game/tiebreak scores)', () => {
    const drawId = 'drawId';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, idPrefix: 'm' }],
      setState: true,
    });

    const outcome: MatchUpOutcome = {
      winningSide: 1,
      score: {
        sets: [
          {
            side1Score: 6,
            side2Score: 4,
            winningSide: 1,
            setNumber: 1,
          },
          {
            // Set with only point scores — should not be filtered out
            side1PointScore: 40,
            side2PointScore: 30,
            setNumber: 2,
          },
        ],
      },
      matchUpStatus: RETIRED,
    };

    const result: ResultType = tournamentEngine.setMatchUpStatus({
      matchUpId: 'm-1-1',
      drawId,
      outcome,
      disableScoreValidation: true,
    });
    expect(result.success).toBe(true);

    const matchUps = defined(tournamentEngine.allTournamentMatchUps().matchUps, 'matchUps');
    const matchUp = defined(
      matchUps.find((m) => m.matchUpId === 'm-1-1'),
      'matchUp',
    );

    // Both sets should be preserved — the second set has point scores only
    expect(matchUp?.score?.sets?.length).toBe(2);

    const set2 = defined(matchUp.score?.sets, 'sets').find((s) => s.setNumber === 2);
    expect(set2).toBeDefined();
    expect(set2?.side1PointScore).toBe(40);
    expect(set2?.side2PointScore).toBe(30);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// setMatchUpStatus — IN_PROGRESS partial score persistence
// ──────────────────────────────────────────────────────────────────────────────

describe('setMatchUpStatus persists IN_PROGRESS partial scores', () => {
  test('partial score with point scores persists through setMatchUpStatus', () => {
    const drawId = 'drawId';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, idPrefix: 'm' }],
      setState: true,
    });

    // Partial score: 2-1 with point scores 15-30, match still in progress
    const outcome: MatchUpOutcome = {
      score: {
        sets: [
          {
            setNumber: 1,
            side1Score: 2,
            side2Score: 1,
            side1PointScore: '15',
            side2PointScore: '30',
          },
        ],
      },
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpStatus: IN_PROGRESS,
    };

    const result: ResultType = tournamentEngine.setMatchUpStatus({
      matchUpId: 'm-1-1',
      drawId,
      outcome,
    });
    expect(result.success).toBe(true);

    const matchUps = defined(tournamentEngine.allTournamentMatchUps().matchUps, 'matchUps');
    const matchUp = defined(
      matchUps.find((m: any) => m.matchUpId === 'm-1-1'),
      'matchUp',
    );
    expect(matchUp).toBeDefined();
    expect(matchUp?.matchUpStatus).toBe(IN_PROGRESS);

    // Score strings must be generated from sets
    expect(matchUp?.score?.scoreStringSide1).toBe('2-1');
    expect(matchUp?.score?.scoreStringSide2).toBe('1-2');

    // Score must persist — not empty
    expect(matchUp?.score?.sets).toBeDefined();
    expect(matchUp?.score?.sets?.length).toBe(1);

    const set1 = defined(matchUp.score?.sets, 'sets')[0];
    expect(set1.side1Score).toBe(2);
    expect(set1.side2Score).toBe(1);
    expect(set1.side1PointScore).toBe('15');
    expect(set1.side2PointScore).toBe('30');
  });

  test('point scores survive through getEventData round trip', () => {
    const drawId = 'drawId';
    const eventId = 'eventId';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, idPrefix: 'm', eventId }],
      setState: true,
    });

    const outcome: MatchUpOutcome = {
      score: {
        sets: [
          {
            setNumber: 1,
            side1Score: 2,
            side2Score: 1,
            side1PointScore: '15',
            side2PointScore: '30',
          },
        ],
      },
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpStatus: IN_PROGRESS,
    };

    const result: ResultType = tournamentEngine.setMatchUpStatus({
      matchUpId: 'm-1-1',
      drawId,
      outcome,
    });
    expect(result.success).toBe(true);

    // Verify point scores survive through getEventData (the TMX render path)
    const { eventData } = tournamentEngine.getEventData({ eventId });
    const structures = eventData?.drawsData?.[0]?.structures ?? [];
    const allMatchUps = structures.flatMap((s: any) => Object.values(s.roundMatchUps || {}).flat());
    const matchUp: any = allMatchUps.find((m: any) => m.matchUpId === 'm-1-1');

    expect(matchUp).toBeDefined();
    expect(matchUp.score.sets.length).toBe(1);
    expect(defined(matchUp.score?.sets, 'sets')[0].side1PointScore).toBe('15');
    expect(defined(matchUp.score?.sets, 'sets')[0].side2PointScore).toBe('30');
  });

  test('SUSPENDED status with score persists through setMatchUpStatus', () => {
    const drawId = 'drawId';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, idPrefix: 'm' }],
      setState: true,
    });

    const outcome: MatchUpOutcome = {
      score: {
        sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }],
      },
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpStatus: SUSPENDED,
    };

    const result: ResultType = tournamentEngine.setMatchUpStatus({
      matchUpId: 'm-1-1',
      drawId,
      outcome,
    });
    expect(result.success).toBe(true);

    const matchUps = defined(tournamentEngine.allTournamentMatchUps().matchUps, 'matchUps');
    const matchUp = defined(
      matchUps.find((m: any) => m.matchUpId === 'm-1-1'),
      'matchUp',
    );
    expect(matchUp?.matchUpStatus).toBe(SUSPENDED);
    expect(matchUp?.score?.sets?.length).toBe(1);
    expect(matchUp?.score?.sets?.[0].side1Score).toBe(3);
    expect(matchUp?.score?.sets?.[0].side2Score).toBe(2);
  });

  test('SUSPENDED status without score persists through setMatchUpStatus', () => {
    const drawId = 'drawId';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, idPrefix: 'm' }],
      setState: true,
    });

    const result: ResultType = tournamentEngine.setMatchUpStatus({
      matchUpId: 'm-1-1',
      drawId,
      outcome: { matchUpStatus: SUSPENDED },
    });
    expect(result.success).toBe(true);

    const matchUps = defined(tournamentEngine.allTournamentMatchUps().matchUps, 'matchUps');
    const matchUp = defined(
      matchUps.find((m: any) => m.matchUpId === 'm-1-1'),
      'matchUp',
    );
    expect(matchUp?.matchUpStatus).toBe(SUSPENDED);
  });

  test('partial score without point scores persists through setMatchUpStatus', () => {
    const drawId = 'drawId';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, idPrefix: 'm' }],
      setState: true,
    });

    const outcome: MatchUpOutcome = {
      score: {
        sets: [
          {
            setNumber: 1,
            side1Score: 4,
            side2Score: 3,
          },
        ],
      },
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpStatus: IN_PROGRESS,
    };

    const result: ResultType = tournamentEngine.setMatchUpStatus({
      matchUpId: 'm-1-1',
      drawId,
      outcome,
    });
    expect(result.success).toBe(true);

    const matchUps = defined(tournamentEngine.allTournamentMatchUps().matchUps, 'matchUps');
    const matchUp = defined(
      matchUps.find((m: any) => m.matchUpId === 'm-1-1'),
      'matchUp',
    );
    expect(matchUp?.score?.sets?.length).toBe(1);
    expect(matchUp?.score?.sets?.[0].side1Score).toBe(4);
    expect(matchUp?.score?.sets?.[0].side2Score).toBe(3);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// validateScore — string point score handling
// ──────────────────────────────────────────────────────────────────────────────

// ruling X1 (2026-10-02): no matchUpFormat, no score — each case below gives the format it is scored under
describe('validateScore with point scores', () => {
  test('accepts string point scores without rejecting as non-numeric', () => {
    const score: Score = {
      scoreStringSide1: '5-4',
      scoreStringSide2: '4-5',
      sets: [
        {
          side1Score: 5,
          side2Score: 4,
          side1PointScore: 'AD',
          side2PointScore: '40',
          setNumber: 1,
        },
      ],
    };

    const result = validateScore({ score, matchUpFormat: 'SET3-S:6/TB7' });
    expect(result.valid).toBe(true);
    expect(result.error).toBeUndefined();
  });

  test('accepts numeric point scores', () => {
    const score: Score = {
      scoreStringSide1: '3-2',
      scoreStringSide2: '2-3',
      sets: [
        {
          side1Score: 3,
          side2Score: 2,
          side1PointScore: 30,
          side2PointScore: 15,
          setNumber: 1,
        },
      ],
    };

    const result = validateScore({ score, matchUpFormat: 'SET3-S:6/TB7' });
    expect(result.valid).toBe(true);
  });

  test('rejects when only one side has a point score', () => {
    const score: Score = {
      scoreStringSide1: '5-4',
      scoreStringSide2: '4-5',
      sets: [
        {
          side1Score: 5,
          side2Score: 4,
          side1PointScore: '30',
          setNumber: 1,
        },
      ],
    };

    const result = validateScore({ score });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  test('rejects when side2 has point score but side1 does not', () => {
    const score: Score = {
      scoreStringSide1: '5-4',
      scoreStringSide2: '4-5',
      sets: [
        {
          side1Score: 5,
          side2Score: 4,
          side2PointScore: 'AD',
          setNumber: 1,
        },
      ],
    };

    const result = validateScore({ score });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  test('allows sets with no point scores at all (no validation error)', () => {
    const score: Score = {
      scoreStringSide1: '6-4',
      scoreStringSide2: '4-6',
      sets: [
        {
          side1Score: 6,
          side2Score: 4,
          winningSide: 1,
          setNumber: 1,
        },
      ],
    };

    const result = validateScore({ score, winningSide: 1, matchUpFormat: 'SET1-S:6/TB7' });
    expect(result.valid).toBe(true);
  });
});

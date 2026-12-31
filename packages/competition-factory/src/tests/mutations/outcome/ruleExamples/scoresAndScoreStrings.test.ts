import {
  DRAW_ID,
  enter,
  expectRefused,
  matchUpAt,
  newDraw,
  played,
  record,
  standing,
  standingOfNewDraw,
  storedAt,
} from './callExamples';
import { afterEach, describe, expect, it } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { tools } from '../../../../index';

// constants
import { INVALID_SCORE, MISSING_MATCHUP_FORMAT } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  IN_PROGRESS,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * What a result stores as its score: nothing where no point was played, the points that were played where a match
 * ended early, and only scores that the format of the matchUp can produce.
 */

afterEach(() => tournamentEngine.reset());

const FORMAT = 'SET3-S:6/TB7-F:TB10';
const first = { roundNumber: 1, roundPosition: 1 };
const semifinal = { roundNumber: 2, roundPosition: 1 };
const empty = { scoreStringSide1: '', scoreStringSide2: '' };

const set = (setNumber: number, side1Score: number, side2Score: number, winningSide?: number) => ({
  ...(winningSide && { winningSide }),
  side1Score,
  side2Score,
  setNumber,
});
const threeOne = { sets: [set(1, 3, 1)] };

describe('an exit without points stores no score', () => {
  it.each([
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
    ['a default sent without a score', { matchUpStatus: DEFAULTED, winningSide: 1 }],
    ['a default sent with an empty score', { matchUpStatus: DEFAULTED, winningSide: 1, score: empty }],
    ['a walkover sent with an empty score', { matchUpStatus: WALKOVER, winningSide: 1, score: empty }],
  ])('%s entered on an unplayed matchUp has no score key', (_, outcome) => {
    newDraw();
    enter(first, outcome);
    const kept = storedAt(first);
    expect(kept).toMatchObject({ matchUpStatus: outcome.matchUpStatus, winningSide: 1 });
    expect(kept).not.toHaveProperty('score');
  });

  it.each([
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
    ['a default sent with an empty score', { matchUpStatus: DEFAULTED, winningSide: 1, score: empty }],
  ])('a played result changed to %s loses its score and reads as the exit entered directly', (_, outcome) => {
    newDraw();
    enter(first, played(1));
    expect(storedAt(first).score.sets).toHaveLength(2);
    enter(first, outcome);
    expect(storedAt(first)).not.toHaveProperty('score');
    const changed = standing();
    expect(changed).toStrictEqual(standingOfNewDraw({}, [[first, outcome]]));
  });
});

describe('players who are defaulted keep the points they played', () => {
  it('keeps 3-1 when both players are defaulted during play', () => {
    newDraw();
    enter(first, { matchUpStatus: IN_PROGRESS, score: threeOne });
    enter(first, { matchUpStatus: DOUBLE_DEFAULT, score: threeOne });
    const kept = storedAt(first);
    expect(kept.matchUpStatus).toEqual(DOUBLE_DEFAULT);
    expect(kept.winningSide).toBeUndefined();
    expect(kept.score.sets).toMatchObject([{ side1Score: 3, side2Score: 1 }]);
    const afterPlay = standing();
    expect(afterPlay).toStrictEqual(
      standingOfNewDraw({}, [[first, { matchUpStatus: DOUBLE_DEFAULT, score: threeOne }]]),
    );
  });

  it('keeps the 3-1 already entered when the double default is sent without a score', () => {
    newDraw();
    enter(first, { matchUpStatus: IN_PROGRESS, score: threeOne });
    enter(first, { matchUpStatus: DOUBLE_DEFAULT });
    const kept = storedAt(first);
    expect(kept.matchUpStatus).toEqual(DOUBLE_DEFAULT);
    expect(kept.score.sets).toMatchObject([{ side1Score: 3, side2Score: 1 }]);
  });

  it.each([
    [DEFAULTED, { matchUpStatus: DEFAULTED, winningSide: 2, score: threeOne }],
    [RETIRED, { matchUpStatus: RETIRED, winningSide: 2, score: threeOne }],
  ])('keeps 3-1 as a single %s does', (_, outcome) => {
    newDraw();
    enter(first, outcome);
    expect(storedAt(first).score.sets).toMatchObject([{ side1Score: 3, side2Score: 1 }]);
    expect(storedAt(first).winningSide).toEqual(2);
  });
});

describe('a default with a score, entered before the opponent has arrived, keeps the score', () => {
  it.each([
    ['carrying the exit on', { propagateExitStatus: true }],
    ['not carrying the exit on', { propagateExitStatus: false }],
    ['saying nothing about carrying the exit on', {}],
  ])('%s', (_, flags) => {
    newDraw();
    enter(first, played(1));
    const waiting = matchUpAt(semifinal);
    const present = waiting.sides.find((side: any) => side.participantId).sideNumber;
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({
      winningSide: 3 - present,
      matchUpStatus: DEFAULTED,
      scoreString: '6-1 2-0',
    });
    const sent = structuredClone(outcome.score);
    enter(semifinal, outcome, flags);
    const kept = storedAt(semifinal);
    expect(kept.matchUpStatus).toEqual(DEFAULTED);
    expect(kept.score).toStrictEqual(sent);
  });
});

describe('a score is checked against the values the competition allows', () => {
  const inProgress = (side1Score: number, side2Score: number) => ({
    score: { sets: [{ setNumber: 1, side1Score, side2Score }] },
    matchUpStatus: IN_PROGRESS,
  });
  const send = (outcome: object) =>
    tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId: matchUpAt(first).matchUpId, outcome });

  it('refuses a negative and a fractional score unless told otherwise, and accepts a zero', () => {
    newDraw();
    expectRefused(() => send(inProgress(-1, 2)), INVALID_SCORE);
    expectRefused(() => send(inProgress(2.5, 1)), INVALID_SCORE);
    expect(send(inProgress(0, 2)).success).toBe(true);
    expect(storedAt(first).score.sets).toMatchObject([{ side1Score: 0, side2Score: 2 }]);
  });

  it('accepts what the scoring policy of the tournament allows', () => {
    newDraw({}, { policyDefinitions: { [POLICY_TYPE_SCORING]: { scoreDomain: { min: -5, integer: false } } } });
    expect(send(inProgress(-1, 2.5)).success).toBe(true);
    expect(storedAt(first).score.sets).toMatchObject([{ side1Score: -1, side2Score: 2.5 }]);
    expectRefused(() => send(inProgress(-6, 2)), INVALID_SCORE);
  });

  it('follows the values a draw states for itself before the scoring policy', () => {
    newDraw({}, { policyDefinitions: { [POLICY_TYPE_SCORING]: { scoreDomain: { min: -5 } } } });
    const loaded = record();
    loaded.events[0].drawDefinitions[0].competitionProfile = {
      scoreDomain: { min: 0, integer: true },
      format: 'LADDER',
      version: 1,
    };
    tournamentEngine.setState(loaded);
    expectRefused(() => send(inProgress(-1, 2)), INVALID_SCORE);
  });
});

describe('a strict reading of a score string exists beside the lenient one', () => {
  const lenient = (score: string) => tools.scoring.parseScoreString(score, { matchUpFormat: FORMAT });
  const strict = (score: string) => tools.scoring.parseScoreString(score, { matchUpFormat: FORMAT, strict: true });

  it('reads a well formed score the same way in both', () => {
    expect(strict('6-4 7-6(5)')).toEqual(lenient('6-4 7-6(5)'));
    expect(strict('6-4 7-6(5)')).toHaveLength(2);
  });

  it('refuses in strict reading what the lenient reading lets through', () => {
    for (const score of ['6-4x', '6-4 junk', '6-3-1']) {
      expect(Array.isArray(lenient(score))).toBe(true);
      const refused: any = strict(score);
      expect(Array.isArray(refused)).toBe(false);
      expect(refused.error).toBeDefined();
    }
  });
});

describe('a completed result holds a complete score', () => {
  const send = (sets: object[], winningSide: number, more: object = {}) =>
    tournamentEngine.setMatchUpStatus({
      outcome: { score: { sets }, winningSide, matchUpStatus: COMPLETED },
      matchUpId: matchUpAt(first).matchUpId,
      drawId: DRAW_ID,
      ...more,
    });

  it('refuses 3-7 6-4 6-4, where the first set cannot end that way', () => {
    newDraw({ matchUpFormat: FORMAT });
    expectRefused(() => send([set(1, 3, 7, 2), set(2, 6, 4, 1), set(3, 6, 4, 1)], 1), INVALID_SCORE);
  });

  it('refuses 4-2 2-6 2-6, where the first set is not finished', () => {
    newDraw({ matchUpFormat: FORMAT });
    expectRefused(() => send([set(1, 4, 2, 1), set(2, 2, 6, 2), set(3, 2, 6, 2)], 2), INVALID_SCORE);
  });

  it('refuses a last set that is not finished when the matchUp is said to be complete', () => {
    newDraw({ matchUpFormat: FORMAT });
    expectRefused(() => send([set(1, 6, 4, 1), set(2, 5, 3, 1)], 1), INVALID_SCORE);
  });

  it('stores the same score when the caller turns the check off', () => {
    newDraw({ matchUpFormat: FORMAT });
    const result = send([set(1, 3, 7, 2), set(2, 6, 4, 1), set(3, 6, 4, 1)], 1, { disableScoreValidation: true });
    expect(result.success).toBe(true);
    expect(storedAt(first)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(storedAt(first).score.sets).toHaveLength(3);
  });
});

describe('tiebreaks, and a score with no format to judge it by', () => {
  const opening = [set(1, 6, 4, 1), set(2, 4, 6, 2)];
  const send = (sets: object[], winningSide = 1) =>
    tournamentEngine.setMatchUpStatus({
      outcome: { score: { sets }, winningSide, matchUpStatus: COMPLETED },
      matchUpId: matchUpAt(first).matchUpId,
      drawId: DRAW_ID,
    });

  it('takes 1-0 in games as a finished deciding tiebreak', () => {
    newDraw({ matchUpFormat: FORMAT });
    expect(send([...opening, set(3, 1, 0, 1)]).success).toBe(true);
    const kept = storedAt(first);
    expect(kept).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(kept.score.sets[2]).toMatchObject({ side1Score: 1, side2Score: 0, winningSide: 1 });
    expect(kept.score.sets[2].side1TiebreakScore).toBeUndefined();
  });

  it('refuses 1-0 as the points of a deciding tiebreak, which no tiebreak to ten ends on', () => {
    newDraw({ matchUpFormat: FORMAT });
    const points = { setNumber: 3, side1TiebreakScore: 1, side2TiebreakScore: 0, winningSide: 1 };
    expectRefused(() => send([...opening, points]), INVALID_SCORE);
  });

  it('takes 7-6 without tiebreak points as a finished set, and says which set lacks them', () => {
    newDraw({ matchUpFormat: FORMAT });
    const result = send([set(1, 7, 6, 1), set(2, 6, 4, 1)]);
    expect(result.success).toBe(true);
    expect(result.warnings).toHaveLength(1);
    expect(JSON.stringify(result.warnings)).toContain('1');
    expect(storedAt(first)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });

  it('refuses a tiebreak that cannot have been played', () => {
    newDraw({ matchUpFormat: FORMAT });
    const impossible = { ...set(1, 7, 6, 1), side1TiebreakScore: 10, side2TiebreakScore: 7 };
    expectRefused(() => send([impossible, set(2, 6, 4, 1)]), INVALID_SCORE);
  });

  it('refuses a score for a matchUp whose format cannot be found', () => {
    newDraw();
    const loaded = record();
    const strip = (value: any): any => {
      if (Array.isArray(value)) return value.map(strip);
      if (!value || typeof value !== 'object') return value;
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => key !== 'matchUpFormat')
          .map(([key, held]) => [key, strip(held)]),
      );
    };
    tournamentEngine.setState(strip(loaded));
    expectRefused(() => send([set(1, 6, 2, 1), set(2, 6, 2, 1)]), MISSING_MATCHUP_FORMAT);
  });
});

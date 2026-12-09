import { keyValueScore } from '@Scoring/entry/keyValueScore/keyValueScore';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import { enterValues } from './primitives';

// constants
import { COMPLETED, IN_PROGRESS, SUSPENDED } from '@Constants/matchUpStatusConstants';

/**
 * The interrupt key `i` and the suspend key `s` in keyed score entry.
 *
 * Found by a type-annotation pass: `i` produced INTERRUPTED, which is not a matchUp status, so the entered result could
 * not be saved. `i` now produces IN_PROGRESS; `s` produces SUSPENDED.
 */

const matchUpFormat = 'SET3-S:6/TB7';

function keyedScore(statusKey: string, lowSide: number) {
  const values = [
    { lowSide: 2, value: 3 },
    { lowSide, value: statusKey },
  ];
  return enterValues({ values, matchUp: { scoreString: undefined, sets: [], matchUpFormat } }).matchUp;
}

describe('keyed entry status keys', () => {
  it.each([
    [1, 'INT 6-3'],
    [2, '6-3 INT'],
  ])('i produces IN_PROGRESS (lowSide %i)', (lowSide, scoreString) => {
    const matchUp = keyedScore('i', lowSide);
    expect(matchUp.scoreString?.trim()).toEqual(scoreString);
    expect(matchUp.matchUpStatus).toEqual(IN_PROGRESS);
    expect(matchUp.winningSide).toBeUndefined();
  });

  it.each([
    [1, 'SUS 6-3'],
    [2, '6-3 SUS'],
  ])('s produces SUSPENDED (lowSide %i)', (lowSide, scoreString) => {
    const matchUp = keyedScore('s', lowSide);
    expect(matchUp.scoreString?.trim()).toEqual(scoreString);
    expect(matchUp.matchUpStatus).toEqual(SUSPENDED);
    expect(matchUp.winningSide).toBeUndefined();
  });

  it('a backspace removes the interrupt marker and its status', () => {
    let matchUp = keyedScore('i', 2);
    ({ matchUp } = enterValues({ values: [{ value: 'backspace' }], matchUp }));
    expect(matchUp.scoreString?.trim()).toEqual('6-3');
    expect(matchUp.matchUpStatus).toBeUndefined();
  });

  it('an in-progress match is completed by a winning score', () => {
    let matchUp: any = {
      scoreString: '6-3 ',
      sets: keyedScore('i', 2).sets,
      matchUpFormat,
      matchUpStatus: IN_PROGRESS,
    };
    ({ matchUp } = enterValues({ values: [{ lowSide: 2, value: 1 }], matchUp }));
    expect(matchUp.scoreString.trim()).toEqual('6-3 6-1');
    expect(matchUp.winningSide).toEqual(1);
    expect(matchUp.matchUpStatus).toEqual(COMPLETED);
  });

  it('i needs a score, as s does', () => {
    for (const value of ['i', 's']) {
      const result = keyValueScore({ value, sets: [], matchUpFormat });
      expect(result.matchUpStatus).toBeUndefined();
    }
  });

  it.each([
    ['i', IN_PROGRESS],
    ['s', SUSPENDED],
  ])('the status from %s is accepted by setMatchUpStatus', (statusKey, expectedStatus) => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, matchUpFormat }] });
    tournamentEngine.setState(tournamentRecord);
    const { matchUpId } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } }).matchUps[0];

    const keyed = keyedScore(statusKey, 2);
    const result: any = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: keyed.matchUpStatus, score: { sets: keyed.sets } },
      matchUpId,
      drawId,
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);

    const { matchUp } = tournamentEngine.findMatchUp({ drawId, matchUpId });
    expect(matchUp.matchUpStatus).toEqual(expectedStatus);
  });
});

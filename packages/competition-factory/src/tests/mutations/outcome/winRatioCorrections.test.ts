import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants
import { MAIN, ROUND_ROBIN_WITH_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

/**
 * Corrections report which standings fed the playoff before the result changed.
 * In particular, clearing a completed group leaves it incomplete after the call.
 */

afterEach(() => {
  vi.restoreAllMocks();
  tournamentEngine.reset();
});

const CLEARED = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };

function correct(outcomeOf: (winningSide: number) => any) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawType: ROUND_ROBIN_WITH_PLAYOFF, drawSize: 8, structureOptions: { groupSize: 4 }, drawId: 'd' },
    ],
    completeAllMatchUps: true,
    nonRandom: 1,
    setState: true,
  });
  const [matchUp] = tournamentEngine.allTournamentMatchUps({ contextFilters: { stages: [MAIN] } }).matchUps;

  const recorder = vi.spyOn(recording, 'recordWholeCall');
  recorder.mockClear();
  const { stack: _stack, ...result } = tournamentEngine.setMatchUpStatus({
    outcome: outcomeOf(matchUp.winningSide),
    matchUpId: matchUp.matchUpId,
    drawId: 'd',
  });
  expect(recorder).not.toHaveBeenCalled();
  return result;
}

describe('a correction in a completed WIN_RATIO structure returns the playoff structures it reaches', () => {
  it.each([
    ['a cleared result', () => CLEARED],
    [
      'a changed winner',
      (winningSide: number) =>
        mocksEngine.generateOutcomeFromScoreString({ scoreString: '7-5 7-5', winningSide: 3 - winningSide }).outcome,
    ],
  ])('%s', (_label, outcomeOf) => {
    const result = correct(outcomeOf);
    expect(result.success).toEqual(true);
    expect(result.connectedStructures).toEqual(true);
    expect(correct(outcomeOf)).toEqual(result);
  });
});

it('does not report a playoff when the doubles group is still incomplete', () => {
  const drawId = 'linked-doubles';
  expect(
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: ROUND_ROBIN_WITH_PLAYOFF, drawSize: 8, eventType: 'DOUBLES', drawId }],
      nonRandom: 400101,
      setState: true,
    }).success,
  ).toBe(true);
  const [match] = tournamentEngine.allTournamentMatchUps({ contextFilters: { stages: [MAIN] } }).matchUps;
  const play = (winningSide: number) =>
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: match.matchUpId,
      outcome: mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-2 6-2', winningSide }).outcome,
    });
  expect(play(1).success).toBe(true);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const corrected = play(2);
  expect(corrected.success).toBe(true);
  expect(Object.hasOwn(corrected, 'connectedStructures')).toBe(false);
  const cleared = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: match.matchUpId, outcome: CLEARED });
  expect(cleared.success).toBe(true);
  expect(Object.hasOwn(cleared, 'connectedStructures')).toBe(true);
  expect(cleared.connectedStructures).toBeUndefined();
  expect(recorder).not.toHaveBeenCalled();
});

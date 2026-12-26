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

// A team group is read the same way. Clearing the dual names the playoff it affects; clearing one of its lines does not.
it.each<[string, boolean]>([
  ['the dual', true],
  ['a line', false],
])('plans clearing %s in a completed team group that feeds a playoff', (_label, whole) => {
  const drawId = 'linked-duals';
  const tieFormat = {
    winCriteria: { valueGoal: 2 },
    collectionDefinitions: [
      {
        matchUpFormat: 'SET3-S:6/TB7',
        collectionName: 'Singles',
        collectionId: 'singles',
        matchUpType: 'SINGLES' as const,
        matchUpCount: 3,
        matchUpValue: 1,
      },
    ],
  };
  expect(
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          tieFormat,
          drawType: ROUND_ROBIN_WITH_PLAYOFF,
          eventType: 'TEAM',
          drawSize: 4,
          drawId,
        },
      ],
      completeAllMatchUps: true,
      nonRandom: 400102,
      setState: true,
    }).success,
  ).toBe(true);
  const duals = () =>
    tournamentEngine
      .allTournamentMatchUps({ contextFilters: { stages: [MAIN] } })
      .matchUps.filter(({ tieMatchUps }: any) => tieMatchUps);
  const [dual] = duals();
  const line = dual.tieMatchUps.find(({ winningSide }: any) => winningSide === dual.winningSide);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const result = tournamentEngine.setMatchUpStatus({
    matchUpId: whole ? dual.matchUpId : line.matchUpId,
    outcome: CLEARED,
    drawId,
  });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expect(result.connectedStructures).toBe(whole || undefined);

  const after = duals().find(({ matchUpId }: any) => matchUpId === dual.matchUpId).tieMatchUps;
  const cleared = after.filter(
    ({ matchUpId, winningSide }: any) => !winningSide && (whole || matchUpId === line.matchUpId),
  );
  expect(cleared).toHaveLength(whole ? after.length : 1);
  expect(tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies).toEqual([]);
});

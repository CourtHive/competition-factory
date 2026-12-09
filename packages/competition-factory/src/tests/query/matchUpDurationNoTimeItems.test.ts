import { matchUpDuration } from '@Query/matchUp/matchUpDuration';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { MISSING_MATCHUP, NOT_FOUND } from '@Constants/errorConditionConstants';

// a matchUp with nothing recorded yet has no duration: reported as NOT_FOUND, as getTimeItem does, not as an error
it('reports a matchUp with no timeItems as NOT_FOUND, not an error', () => {
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
  const matchUp = tournamentEngine.allTournamentMatchUps().matchUps[0];
  expect(matchUp.timeItems).toBeUndefined();

  const result: any = matchUpDuration({ matchUp });
  expect(result.error).toBeUndefined();
  expect(result.info).toEqual(NOT_FOUND);
  expect(result.relevantTimeItems).toEqual([]);
  expect(result.milliseconds).toBeUndefined();

  // hydration of the unplayed matchUp's schedule is unchanged: no duration fields
  const { schedule } = tournamentEngine.getMatchUpScheduleDetails({ matchUp }) as any;
  expect(schedule.milliseconds).toBeUndefined();
  expect(schedule.time).toBeUndefined();

  // an empty list is read as it was: no time played
  expect(matchUpDuration({ matchUp: { timeItems: [] } }).milliseconds).toEqual(0);
  expect(matchUpDuration({}).error).toEqual(MISSING_MATCHUP);
});

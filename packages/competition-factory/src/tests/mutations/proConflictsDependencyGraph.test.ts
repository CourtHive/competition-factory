import * as leanDependencies from '@Query/matchUps/getLeanMatchUpDependencies';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

import { FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';

/**
 * `proConflicts` returns the dependency graph it judged from and takes one back. The graph is structural, so a caller
 * checking the same draws again (TMX's schedule grid, after every Call to court) may keep it across results and skip
 * rebuilding it; one that does not hold every matchUp checked is rebuilt. Kept or rebuilt, the conflicts are the same.
 */

const date = '2024-01-15';

function scheduledDay() {
  mocksEngine.generateTournamentRecord({
    venueProfiles: [{ courtsCount: 6 }],
    drawProfiles: [{ drawSize: 16 }, { drawSize: 16, drawType: FEED_IN_CHAMPIONSHIP }],
    startDate: date,
    endDate: '2024-01-21',
    setState: true,
  });
  let { matchUps } = tournamentEngine.allCompetitionMatchUps({ nextMatchUps: true, inContext: true });
  const scheduled: any = tournamentEngine.proAutoSchedule({ scheduledDate: date, matchUps });
  expect(scheduled.success).toEqual(true);
  // a later round moved ahead of the matchUps it depends on: conflicts to find
  ({ matchUps } = tournamentEngine.allCompetitionMatchUps({
    matchUpFilters: { scheduledDate: date },
    inContext: true,
  }));
  const roundTwo = matchUps.find((m: any) => m.roundNumber === 2 && m.schedule?.courtOrder);
  const roundOne = matchUps.find(
    (m: any) => m.drawId === roundTwo.drawId && m.roundNumber === 1 && m.schedule?.courtId,
  );
  tournamentEngine.bulkScheduleMatchUps({
    matchUpDetails: [
      { matchUpId: roundTwo.matchUpId, schedule: { courtOrder: 1, courtId: roundOne.schedule.courtId } },
      { matchUpId: roundOne.matchUpId, schedule: { courtOrder: roundTwo.schedule.courtOrder + 1 } },
    ],
  });
}

const onTheDay = (nextMatchUps = false) =>
  tournamentEngine.allCompetitionMatchUps({ matchUpFilters: { scheduledDate: date }, inContext: true, nextMatchUps })
    .matchUps;

/** The issues alone: a run writes its findings onto the matchUps it is given, so each run gets fresh ones. */
const issuesOf = (result: any) => ({ courtIssues: result.courtIssues, rowIssues: result.rowIssues });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('proConflicts: the dependency graph a caller keeps', () => {
  it('a kept graph finds what a fresh one finds, through results across rounds', () => {
    scheduledDay();
    let result: any = tournamentEngine.proConflicts({ matchUps: onTheDay() });
    expect(result.rowIssues.flat().length + Object.values(result.courtIssues).flat().length).toBeGreaterThan(0);
    const { dependencyGraph } = result;
    expect(dependencyGraph).toBeDefined();

    for (let step = 0; step < 6; step += 1) {
      const ready = onTheDay().find(
        (m: any) => m.matchUpStatus === 'TO_BE_PLAYED' && m.sides?.every((side: any) => side.participantId),
      );
      if (!ready) break;
      const { outcome } = mocksEngine.generateOutcomeFromScoreString({
        winningSide: (step % 2) + 1,
        scoreString: '6-2 6-3',
      });
      result = tournamentEngine.setMatchUpStatus({ matchUpId: ready.matchUpId, drawId: ready.drawId, outcome });
      expect(result.success).toEqual(true);

      const kept = tournamentEngine.proConflicts({ matchUps: onTheDay(), dependencyGraph });
      const fresh = tournamentEngine.proConflicts({ matchUps: onTheDay() });
      expect(issuesOf(kept)).toEqual(issuesOf(fresh));
    }
  });

  it('a graph that holds every matchUp is not rebuilt; one that does not is', () => {
    scheduledDay();
    const { dependencyGraph }: any = tournamentEngine.proConflicts({ matchUps: onTheDay() });
    const rebuilds = vi.spyOn(leanDependencies, 'getLeanMatchUpDependencies');

    tournamentEngine.proConflicts({ matchUps: onTheDay(), dependencyGraph });
    expect(rebuilds).not.toHaveBeenCalled();

    // a graph kept from one draw does not hold the other's matchUps
    const drawId = onTheDay()[0].drawId;
    const partial: any = tournamentEngine.proConflicts({
      matchUps: onTheDay().filter((m: any) => m.drawId === drawId),
    });
    rebuilds.mockClear();
    const withPartial = tournamentEngine.proConflicts({
      matchUps: onTheDay(),
      dependencyGraph: partial.dependencyGraph,
    });
    expect(rebuilds).toHaveBeenCalledTimes(1);
    expect(issuesOf(withPartial)).toEqual(issuesOf(tournamentEngine.proConflicts({ matchUps: onTheDay() })));
  });

  it('the matchUps may be read with or without nextMatchUps: the conflicts are the same', () => {
    scheduledDay();
    const without = tournamentEngine.proConflicts({ matchUps: onTheDay(false) });
    const withNext = tournamentEngine.proConflicts({ matchUps: onTheDay(true) });
    expect(issuesOf(without)).toEqual(issuesOf(withNext));
  });
});

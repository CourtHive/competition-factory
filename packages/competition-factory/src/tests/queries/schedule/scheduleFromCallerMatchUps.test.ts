import { groupCallerMatchUps } from '@Query/matchUps/scheduleFromCallerMatchUps';
import { defined } from '@Tests/helpers/defined';
import competitionEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { FEED_IN_CHAMPIONSHIP, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { DOUBLES, TEAM } from '@Constants/eventConstants';

const startDate = '2026-06-01';
const dates = ['2026-06-01', '2026-06-02'];

// draws of every shape the buckets treat apart: BYEs, a round robin's groups, feed-in structures, a team event's
// collection matchUps; some completed, the rest pending or upcoming
function seedScheduledCompetition() {
  mocksEngine.generateTournamentRecord({
    venueProfiles: [{ courtsCount: 6, venueId: 'v1' }],
    drawProfiles: [
      { drawId: 'se', drawSize: 32, participantsCount: 27, completionGoal: 9 },
      { drawId: 'rr', drawSize: 12, drawType: ROUND_ROBIN, completionGoal: 10 },
      { drawId: 'fic', drawSize: 16, participantsCount: 14, drawType: FEED_IN_CHAMPIONSHIP, completionGoal: 6 },
      { drawId: 'dbl', drawSize: 8, eventType: DOUBLES },
      { drawId: 'team', drawSize: 4, eventType: TEAM, completionGoal: 1 },
    ],
    setState: true,
    startDate,
  });

  const { courts } = competitionEngine.getVenuesAndCourts();
  const matchUps = (competitionEngine.allCompetitionMatchUps({ inContext: true }).matchUps ?? [])
    .filter((_, index) => index % 3)
    .sort((a, b) => (a.roundNumber ?? 0) - (b.roundNumber ?? 0));
  // two of every three matchUps get a court: first rounds on the first date, later rounds on the second, in round
  // order so no matchUp is scheduled before one it depends on; the rest stay unscheduled
  matchUps.forEach((matchUp, index) => {
    const court = courts[index % courts.length];
    const result = competitionEngine.addMatchUpScheduleItems({
      tournamentId: matchUp.tournamentId,
      matchUpId: matchUp.matchUpId,
      drawId: matchUp.drawId,
      schedule: {
        scheduledDate: (matchUp.roundNumber ?? 1) > 1 ? dates[1] : dates[0],
        courtOrder: Math.floor(index / courts.length) + 1,
        venueId: court.venueId,
        courtId: court.courtId,
      },
    });
    expect(result.error, JSON.stringify(result.error)).toBeUndefined();
  });
}

const ids = (matchUps?: any[]) => (matchUps ?? []).map((matchUp) => matchUp.matchUpId);
const gridIds = (result: any) => ({
  dateMatchUps: ids(result.dateMatchUps),
  completedMatchUps: ids(result.completedMatchUps),
  courts: (result.courtsData ?? []).map((court: any) => [court.courtId, ids(court.matchUps)]),
  rows: (result.rows ?? []).map((row: any) =>
    Object.keys(row)
      .filter((key) => key.startsWith('C|'))
      .sort()
      .map((key) => row[key]?.matchUpId),
  ),
});

describe('a schedule read from the matchUps its caller holds', () => {
  it('groups them as the hydrating read does, in its order', () => {
    seedScheduledCompetition();
    const held = competitionEngine.allCompetitionMatchUps({ inContext: true }).matchUps ?? [];
    const tournamentRecords = competitionEngine.getState().tournamentRecords;

    for (const matchUpFilters of [undefined, { scheduledDate: dates[0] }, { scheduledDate: dates[1] }]) {
      const read: any = competitionEngine.getCompetitionMatchUps({ matchUpFilters });
      const grouped = defined(groupCallerMatchUps({ tournamentRecords, matchUpFilters, matchUps: held }), 'grouped');
      for (const key of [
        'abandonedMatchUps',
        'completedMatchUps',
        'upcomingMatchUps',
        'pendingMatchUps',
        'byeMatchUps',
      ])
        expect(ids(grouped[key]), `${key} ${JSON.stringify(matchUpFilters)}`).toEqual(ids(read[key]));
    }
  });

  it('gives the grid the hydrating read gives', () => {
    seedScheduledCompetition();
    const held = competitionEngine.allCompetitionMatchUps({ inContext: true }).matchUps ?? [];
    const params = {
      courtCompletedMatchUps: true,
      courtByeMatchUps: true,
      withCourtGridRows: true,
      minCourtGridRows: 3,
    };

    for (const scheduledDate of dates) {
      const hydrated: any = competitionEngine.competitionScheduleMatchUps({
        ...params,
        matchUpFilters: { scheduledDate },
      });
      const fromHeld: any = competitionEngine.competitionScheduleMatchUps({
        ...params,
        matchUpFilters: { scheduledDate },
        matchUps: held,
      });
      expect(hydrated.dateMatchUps.length).toBeGreaterThan(0);
      expect(gridIds(fromHeld)).toEqual(gridIds(hydrated));
      // and the same matchUps, field for field: the held list was hydrated as this read hydrates
      expect(fromHeld.dateMatchUps).toEqual(hydrated.dateMatchUps);
      expect(fromHeld.completedMatchUps).toEqual(hydrated.completedMatchUps);
      // the held matchUps are returned as they are: no second hydration
      const heldById = new Map(held.map((matchUp) => [matchUp.matchUpId, matchUp]));
      for (const matchUp of fromHeld.dateMatchUps) expect(matchUp).toBe(heldById.get(matchUp.matchUpId));
    }
  });

  it('hydrates when the read asks for what only hydration gives', () => {
    seedScheduledCompetition();
    const held = competitionEngine.allCompetitionMatchUps({ inContext: true }).matchUps ?? [];
    const heldIds = new Set(held);
    const matchUpFilters = { scheduledDate: dates[0] };
    for (const option of [{ nextMatchUps: true }, { hydrateParticipants: true }, { contextFilters: {} }]) {
      const result: any = competitionEngine.competitionScheduleMatchUps({ matchUpFilters, matchUps: held, ...option });
      expect(result.dateMatchUps.length, JSON.stringify(option)).toBeGreaterThan(0);
      // hydrated again: none of the returned matchUps is one the caller held
      expect(
        result.dateMatchUps.some((matchUp) => heldIds.has(matchUp)),
        JSON.stringify(option),
      ).toEqual(false);
    }
  });

  it('hydrates when the held matchUps do not cover the records', () => {
    seedScheduledCompetition();
    const held = competitionEngine.allCompetitionMatchUps({ inContext: true }).matchUps ?? [];
    const params = {
      courtCompletedMatchUps: true,
      withCourtGridRows: true,
      matchUpFilters: { scheduledDate: dates[0] },
    };
    const hydrated: any = competitionEngine.competitionScheduleMatchUps(params);

    const aDrawMissing = held.filter((matchUp) => matchUp.drawId !== 'rr');
    const aMatchUpMissing = held.slice(1);
    const aMatchUpTwice = [...held, held[0]];
    const aTeamCollectionMissing = held.filter((matchUp) => matchUp.drawId !== 'team' || !matchUp.collectionId);
    for (const [label, matchUps] of Object.entries({
      aDrawMissing,
      aMatchUpMissing,
      aMatchUpTwice,
      aTeamCollectionMissing,
    })) {
      const result: any = competitionEngine.competitionScheduleMatchUps({ ...params, matchUps });
      expect(gridIds(result), label).toEqual(gridIds(hydrated));
    }
  });
});

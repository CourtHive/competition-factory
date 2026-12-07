import { getScheduledCourtMatchUps, getScheduledVenueMatchUps } from '@Query/venues/getScheduledCourtMatchUps';
import { getUpdatedSchedulingProfile } from '@Query/matchUps/scheduling/getUpdatedSchedulingProfile';
import { scheduledSortedMatchUps } from '@Functions/sorters/scheduledSortedMatchUps';
import { getRounds } from '@Query/matchUps/scheduling/getRounds';
import competitionEngine from '@Engines/syncEngine';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

const DATE = '2026-03-02';
const VENUE = 'venue-1';

/** a draw of 4 (two first-round matchUps, one final) on one venue with two courts, profiled on DATE */
function profiledFixture({ drawSize = 4 } = {}) {
  mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId: VENUE, courtsCount: 2, startTime: '08:00', endTime: '20:00' }],
    drawProfiles: [{ drawSize, drawId: 'd1' }],
    startDate: DATE,
    endDate: DATE,
    setState: true,
  });
  const { rounds } = tournamentEngine.getRounds();
  const result: any = tournamentEngine.setSchedulingProfile({
    schedulingProfile: [{ scheduleDate: DATE, venues: [{ venueId: VENUE, rounds }] }],
  });
  expect(result.success).toEqual(true);
  return { rounds };
}

/** replaces the stored profile on the record, as an imported record would carry it */
function storeProfile(schedulingProfile: any[]) {
  const { tournamentRecord } = tournamentEngine.getTournament();
  if (tournamentRecord.scheduling?.profile) {
    tournamentRecord.scheduling.profile = schedulingProfile;
  } else {
    const extension = tournamentRecord.extensions.find(({ name }) => name === 'schedulingProfile');
    extension.value = schedulingProfile;
  }
  tournamentEngine.setState(tournamentRecord);
}

describe('scheduledSortedMatchUps', () => {
  it('keeps structure S1 round 2 and structure S round 12 apart in the profile order', () => {
    const base = { eventId: 'e', drawId: 'd', schedule: { scheduledDate: DATE, scheduledTime: '10:00' } };
    const schedulingProfile = [
      {
        scheduleDate: DATE,
        venues: [
          {
            venueId: VENUE,
            rounds: [
              { eventId: 'e', drawId: 'd', structureId: 'S', roundNumber: 12 },
              { eventId: 'e', drawId: 'd', structureId: 'S1', roundNumber: 2 },
            ],
          },
        ],
      },
    ];
    const matchUps = [
      { ...base, structureId: 'S1', roundNumber: 2, matchUpId: 's1r2' },
      { ...base, structureId: 'S', roundNumber: 12, matchUpId: 'sr12' },
    ];
    const sorted = scheduledSortedMatchUps({ schedulingProfile, matchUps });
    expect(sorted.map(({ matchUpId }) => matchUpId)).toEqual(['sr12', 's1r2']);
  });

  it('reads a stored profile date without venues as empty in competitionScheduleMatchUps', () => {
    const { rounds } = profiledFixture();
    storeProfile([{ scheduleDate: DATE, venues: [{ venueId: VENUE, rounds }] }, { scheduleDate: '2026-03-03' }]);
    let result: any = competitionEngine.competitionScheduleMatchUps({});
    expect(result.error).toBeUndefined();
    result = tournamentEngine.getProfileRounds({});
    expect(result.error).toBeUndefined();
    expect(result.profileRounds.length).toEqual(rounds.length);
  });

  it('reads a stored profile venue without rounds as empty in getProfileRounds', () => {
    const { rounds } = profiledFixture();
    storeProfile([{ scheduleDate: DATE, venues: [{ venueId: VENUE, rounds }, { venueId: VENUE }] }]);
    const result: any = tournamentEngine.getProfileRounds({});
    expect(result.error).toBeUndefined();
    expect(result.profileRounds.length).toEqual(rounds.length);
  });
});

describe('getSchedulingProfile', () => {
  it('reads an imported profile venue without rounds as empty', () => {
    const { rounds } = profiledFixture();
    storeProfile([
      { scheduleDate: DATE, venues: [{ venueId: VENUE, rounds }] },
      { scheduleDate: '2026-03-03', venues: [{ venueId: VENUE }] },
    ]);
    const result: any = tournamentEngine.getSchedulingProfile({});
    expect(result.error).toBeUndefined();
    expect(result.schedulingProfile[0].venues[0].rounds.length).toEqual(rounds.length);
  });

  it('names the invalid scheduleDate in its issue', () => {
    const { rounds } = profiledFixture();
    storeProfile([
      { scheduleDate: DATE, venues: [{ venueId: VENUE, rounds }] },
      { scheduleDate: 'not-a-date', venues: [{ venueId: VENUE, rounds }] },
    ]);
    const result: any = tournamentEngine.getSchedulingProfile({});
    expect(result.modifications).toBeGreaterThan(0);
    expect(result.issues).toContain('Invalid date: not-a-date');
  });

  it('getUpdatedSchedulingProfile leaves the caller profile as given', () => {
    const schedulingProfile: any[] = [{ scheduleDate: DATE, venues: [{ venueId: VENUE }] }];
    const snapshot = JSON.stringify(schedulingProfile);
    const result = getUpdatedSchedulingProfile({ schedulingProfile, venueIds: [VENUE], eventIds: [], drawIds: [] });
    expect(result.updatedSchedulingProfile).toEqual([]);
    expect(JSON.stringify(schedulingProfile)).toEqual(snapshot);
  });
});

describe('getRounds', () => {
  it('counts two scheduled, unplayed matchUps as still incomplete', () => {
    profiledFixture();
    const matchUps = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } }).matchUps;
    expect(matchUps.length).toEqual(2);
    let result: any = tournamentEngine.scheduleMatchUps({
      matchUpIds: matchUps.map(({ matchUpId }) => matchUpId),
      scheduleDate: DATE,
    });
    expect(result.success).toEqual(true);

    result = tournamentEngine.getRounds();
    const firstRound = result.rounds.find(({ roundNumber }) => roundNumber === 1);
    expect(firstRound.isScheduled).toEqual(true);
    expect(firstRound.unscheduledCount).toEqual(0);
    expect(firstRound.isComplete).toEqual(false);
    expect(firstRound.incompleteCount).toEqual(2);
  });

  it('times each split segment by its own matchUps', () => {
    profiledFixture({ drawSize: 8 });
    const { rounds } = tournamentEngine.getRounds();
    const firstRound = rounds.find(({ roundNumber }) => roundNumber === 1);
    const whole = firstRound.roundTiming.roundMinutes;
    expect(whole).toBeGreaterThan(0);

    const segment = (segmentNumber: number) => ({ ...firstRound, roundSegment: { segmentNumber, segmentsCount: 2 } });
    const result: any = tournamentEngine.getRounds({
      schedulingProfile: [{ scheduleDate: DATE, venues: [{ venueId: VENUE, rounds: [segment(1), segment(2)] }] }],
    });
    expect(result.error).toBeUndefined();
    const segments = result.rounds.filter(({ roundNumber }) => roundNumber === 1);
    expect(segments.length).toEqual(2);
    expect(segments.map(({ roundTiming }) => roundTiming.roundMinutes)).toEqual([whole / 2, whole / 2]);
  });

  it('lists rounds from in-context matchUps alone, without timing', () => {
    profiledFixture();
    const inContextMatchUps = tournamentEngine.allTournamentMatchUps().matchUps;
    const result: any = getRounds({ inContextMatchUps });
    expect(result.success).toEqual(true);
    expect(result.rounds.length).toEqual(2);
    expect(result.rounds.every(({ roundTiming }) => roundTiming === undefined)).toEqual(true);
  });
});

describe('court and venue schedules', () => {
  /** two single-matchUp draws, the second profiled first, both at the same time on court 1 */
  function reversedProfileFixture() {
    mocksEngine.generateTournamentRecord({
      venueProfiles: [{ venueId: VENUE, courtsCount: 2, startTime: '08:00', endTime: '20:00' }],
      drawProfiles: [
        { drawSize: 2, drawId: 'dA' },
        { drawSize: 2, drawId: 'dB' },
      ],
      startDate: DATE,
      endDate: DATE,
      setState: true,
    });
    const { rounds } = tournamentEngine.getRounds();
    const reversed = rounds.toSorted((a, b) => (a.drawId === 'dB' ? -1 : 0) - (b.drawId === 'dB' ? -1 : 0));
    let result: any = tournamentEngine.setSchedulingProfile({
      schedulingProfile: [{ scheduleDate: DATE, venues: [{ venueId: VENUE, rounds: reversed }] }],
    });
    expect(result.success).toEqual(true);

    const { courts } = tournamentEngine.getVenuesAndCourts();
    const courtId = courts[0].courtId;
    const matchUps = tournamentEngine.allTournamentMatchUps().matchUps;
    const drawA = matchUps.find(({ drawId }) => drawId === 'dA');
    const drawB = matchUps.find(({ drawId }) => drawId === 'dB');
    for (const { matchUpId, drawId } of [drawA, drawB]) {
      result = tournamentEngine.addMatchUpScheduleItems({
        schedule: { venueId: VENUE, courtId, scheduledDate: DATE, scheduledTime: '10:00' },
        disableNotice: true,
        matchUpId,
        drawId,
      });
      expect(result.success).toEqual(true);
    }
    // unprofiled, the court lists them in draw order
    expect(scheduledSortedMatchUps({ matchUps: [drawA, drawB] })).toEqual([drawA, drawB]);
    result = tournamentEngine.getTournament();
    return { tournamentRecord: result.tournamentRecord, courtId, drawA, drawB };
  }

  it('orders a court schedule by the stored profile', () => {
    const { tournamentRecord, courtId, drawA, drawB } = reversedProfileFixture();
    const result: any = getScheduledCourtMatchUps({ tournamentRecord, courtId });
    expect(result.matchUps.map(({ matchUpId }) => matchUpId)).toEqual([drawB.matchUpId, drawA.matchUpId]);
  });

  it('orders a venue schedule by the stored profile', () => {
    const { tournamentRecord, drawA, drawB } = reversedProfileFixture();
    const result: any = getScheduledVenueMatchUps({ tournamentRecord, venueId: VENUE });
    expect(result.matchUps.map(({ matchUpId }) => matchUpId)).toEqual([drawB.matchUpId, drawA.matchUpId]);
  });

  it('lists conflicting matchUps for court availability in the schedule order', () => {
    const { courtId, drawA, drawB } = reversedProfileFixture();
    const result: any = tournamentEngine.modifyCourtAvailability({
      dateAvailability: [{ date: DATE, startTime: '12:00', endTime: '20:00' }],
      courtId,
    });
    expect(result.matchUpIds).toEqual([drawB.matchUpId, drawA.matchUpId]);
  });
});

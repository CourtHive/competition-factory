import { getGlobalLog, purgeGlobalLog } from '@Functions/global/globalLog';
import competitionEngine from '@Engines/syncEngine';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, describe, expect, it } from 'vitest';
import * as tools from '@Assemblies/tools';

const DATE = '2026-03-02';
const VENUE = 'venue-1';

/** a draw of 4 (two first-round matchUps, one final) on one venue with two courts */
function fixture() {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId: VENUE, courtsCount: 2, startTime: '08:00', endTime: '20:00' }],
    drawProfiles: [{ drawSize: 4, drawId: 'd1' }],
    startDate: DATE,
    endDate: DATE,
    setState: true,
  });
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
  const firstRound = matchUps.filter(({ roundNumber }) => roundNumber === 1);
  return { tournamentRecord, drawId, matchUps, firstRound, tournamentId: tournamentRecord.tournamentId };
}

/** replaces the stored profile on the record, as an imported record would carry it */
function storeProfile(schedulingProfile: any[]) {
  const { tournamentRecord } = tournamentEngine.getTournament();
  if (tournamentRecord.scheduling?.profile) {
    tournamentRecord.scheduling.profile = schedulingProfile;
  } else {
    const extension = tournamentRecord.extensions?.find(({ name }) => name === 'schedulingProfile');
    if (extension) {
      extension.value = schedulingProfile;
    } else {
      tournamentRecord.extensions = [
        ...(tournamentRecord.extensions ?? []),
        { name: 'schedulingProfile', value: schedulingProfile },
      ];
    }
  }
  tournamentEngine.setState(tournamentRecord);
}

describe('participantScheduledMatchUps', () => {
  it('returns a date-only matchUp selected by scheduledDate under its date', () => {
    const matchUps: any[] = [
      { matchUpId: 'timed', schedule: { scheduledDate: DATE, scheduledTime: '10:00' } },
      { matchUpId: 'dateOnly', schedule: { scheduledDate: DATE } },
    ];
    const result: any = tools.matchUps.participantScheduledMatchUps({ matchUps });
    expect(result.success).toEqual(true);
    expect(result.scheduledMatchUps[DATE].map(({ matchUpId }) => matchUpId)).toEqual(['timed', 'dateOnly']);
  });

  it('returns a time-only matchUp whose scheduledTime carries its date under that date', () => {
    const matchUps: any[] = [{ matchUpId: 'timeOnly', schedule: { scheduledTime: `${DATE}T09:00` } }];
    const result: any = tools.matchUps.participantScheduledMatchUps({ matchUps });
    expect(result.scheduledMatchUps[DATE]?.map(({ matchUpId }) => matchUpId)).toEqual(['timeOnly']);
  });
});

describe('bulkScheduleMatchUps', () => {
  it('reports a matchUp named in an unknown tournament as not found', () => {
    const { firstRound, tournamentId } = fixture();
    const [known, unknown] = firstRound;
    const result: any = competitionEngine.bulkScheduleMatchUps({
      matchUpContextIds: [
        { tournamentId, drawId: known.drawId, matchUpId: known.matchUpId },
        { tournamentId: 'no-such-tournament', drawId: unknown.drawId, matchUpId: unknown.matchUpId },
      ],
      schedule: { scheduledDate: DATE },
    });
    expect(result.success).toEqual(true);
    expect(result.scheduled).toEqual(1);
    expect(result.notFoundMatchUpIds).toEqual([unknown.matchUpId]);
  });
});

describe('clearScheduledMatchUps', () => {
  it('leaves the caller scheduleAttributes unchanged when filtering by venue', () => {
    const { firstRound, tournamentId } = fixture();
    let result: any = competitionEngine.bulkScheduleMatchUps({
      matchUpContextIds: firstRound.map(({ drawId, matchUpId }) => ({ tournamentId, drawId, matchUpId })),
      schedule: { scheduledDate: DATE, venueId: VENUE },
    });
    expect(result.scheduled).toEqual(2);
    const scheduleAttributes = ['scheduledDate'];
    result = competitionEngine.clearScheduledMatchUps({ scheduleAttributes, venueIds: [VENUE] });
    expect(result.success).toEqual(true);
    expect(result.clearedScheduleCount).toEqual(2);
    expect(scheduleAttributes).toEqual(['scheduledDate']);
  });
});

describe('clearScheduledMatchUps with a courtOrder of 0', () => {
  it('clears a matchUp whose only placement is courtOrder 0', () => {
    const { firstRound, drawId } = fixture();
    const [matchUp] = firstRound;
    let result: any = tournamentEngine.addMatchUpScheduleItems({
      matchUpId: matchUp.matchUpId,
      schedule: { courtOrder: 0 },
      drawId,
    });
    expect(result.success).toEqual(true);
    let { matchUp: hydrated } = tournamentEngine.findMatchUp({ matchUpId: matchUp.matchUpId, inContext: true });
    expect(hydrated.schedule.courtOrder).toEqual(0);

    result = competitionEngine.clearScheduledMatchUps({ scheduleAttributes: ['courtOrder'] });
    expect(result.success).toEqual(true);
    expect(result.clearedScheduleCount).toEqual(1);
    ({ matchUp: hydrated } = tournamentEngine.findMatchUp({ matchUpId: matchUp.matchUpId, inContext: true }));
    expect(hydrated.schedule?.courtOrder).toBeUndefined();
  });
});

describe('visualizeScheduledMatchUps', () => {
  afterEach(() => purgeGlobalLog());

  it('logs each structure under its name', () => {
    const { matchUps } = fixture();
    const scheduledMatchUps = matchUps.map((matchUp) => ({
      ...matchUp,
      schedule: { scheduledDate: DATE, scheduledTime: `${DATE}T10:00`, venueId: VENUE },
    }));
    tools.visualizeScheduledMatchUps({ scheduledMatchUps });
    const structureEntry = getGlobalLog().find((entry) => entry.method === 'draw');
    expect(structureEntry.structure).toEqual(`${matchUps[0].structureName} ${matchUps[0].matchUpType}`);
  });

  it('logs an unscheduled matchUp without a time instead of throwing', () => {
    const { matchUps } = fixture();
    const [first] = matchUps;
    const scheduledMatchUps = matchUps.map((matchUp) =>
      matchUp.matchUpId === first.matchUpId
        ? { ...matchUp, schedule: { scheduledDate: DATE, scheduledTime: `${DATE}T10:00`, venueId: VENUE } }
        : { ...matchUp, schedule: undefined },
    );
    expect(() => tools.visualizeScheduledMatchUps({ scheduledMatchUps })).not.toThrow();
    const log = getGlobalLog();
    expect(log.find((entry) => entry.matchUpId === first.matchUpId).time).toEqual('10:00');
    const unscheduled = log.find((entry) => entry.matchUpId && entry.matchUpId !== first.matchUpId);
    expect(unscheduled.time).toBeUndefined();
  });
});

describe('addSchedulingProfileRound', () => {
  it('adds a round to a stored date that omits venues', () => {
    fixture();
    const { rounds } = tournamentEngine.getRounds();
    storeProfile([{ scheduleDate: DATE }]);
    const result: any = tournamentEngine.addSchedulingProfileRound({
      round: rounds[0],
      scheduleDate: DATE,
      venueId: VENUE,
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
    const { schedulingProfile } = tournamentEngine.getSchedulingProfile();
    expect(schedulingProfile[0].venues[0].rounds.length).toEqual(1);
  });

  it('adds a round to a stored venue that omits rounds', () => {
    fixture();
    const { rounds } = tournamentEngine.getRounds();
    storeProfile([{ scheduleDate: DATE, venues: [{ venueId: VENUE }] }]);
    const result: any = tournamentEngine.addSchedulingProfileRound({
      round: rounds[0],
      scheduleDate: DATE,
      venueId: VENUE,
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
    const { schedulingProfile } = tournamentEngine.getSchedulingProfile();
    expect(schedulingProfile[0].venues[0].rounds.length).toEqual(1);
  });
});

describe('modifyCourtAvailability', () => {
  it('checks a matchUp whose stored scheduledTime is a full ISO date-time', () => {
    const { firstRound, drawId } = fixture();
    const [matchUp] = firstRound;
    const { courts } = tournamentEngine.getVenuesAndCourts();
    const courtId = courts[0].courtId;
    let result: any = tournamentEngine.addMatchUpScheduleItems({
      matchUpId: matchUp.matchUpId,
      drawId,
      schedule: { scheduledDate: DATE, scheduledTime: `${DATE}T10:00`, venueId: VENUE, courtId },
    });
    expect(result.success).toEqual(true);

    // an imported record may carry the scheduled time as a full ISO date-time
    const { tournamentRecord } = tournamentEngine.getTournament();
    const stored = tournamentRecord.events[0].drawDefinitions[0].structures[0].matchUps.find(
      ({ matchUpId }) => matchUpId === matchUp.matchUpId,
    );
    if (stored.schedule?.scheduledTime) stored.schedule.scheduledTime = `${DATE}T10:00`;
    stored.timeItems?.forEach((timeItem) => {
      if (timeItem.itemType === 'SCHEDULE.TIME') timeItem.itemValue = `${DATE}T10:00`;
    });
    tournamentEngine.setState(tournamentRecord);
    const { matchUp: hydrated } = tournamentEngine.findMatchUp({ matchUpId: matchUp.matchUpId, inContext: true });
    expect(hydrated.schedule.scheduledTime).toEqual(`${DATE}T10:00`);

    // inside the window: accepted
    result = tournamentEngine.modifyCourtAvailability({
      dateAvailability: [{ startTime: '08:00', endTime: '20:00' }],
      courtId,
    });
    expect(result.success).toEqual(true);

    // the window no longer covers 10:00: refused, naming the matchUp
    result = tournamentEngine.modifyCourtAvailability({
      dateAvailability: [{ startTime: '12:00', endTime: '20:00' }],
      courtId,
    });
    expect(result.error).toBeDefined();
    expect(result.matchUpIds).toEqual([matchUp.matchUpId]);
  });
});

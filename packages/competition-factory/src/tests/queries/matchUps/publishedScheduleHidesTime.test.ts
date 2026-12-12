import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

/**
 * Display settings that hide `scheduledTime` hide the time wherever the published schedule would carry it: a field
 * figured from the scheduled time (`isoDateString`, a time after recovery) obeys the same setting.
 */
const scheduledDate = '2024-06-15';
const scheduledTime = '2024-06-15T10:00';
const hiddenTime = '10:00';
const timeAfterRecovery = '12:30';

function publishedWithHiddenTime(scheduleDetails?: any[]) {
  const {
    eventIds: [eventId],
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4 }],
    startDate: scheduledDate,
    setState: true,
  });
  const matchUpId = tournamentEngine.allTournamentMatchUps().matchUps[0].matchUpId;
  let result: any = tournamentEngine.addMatchUpScheduledDate({ matchUpId, drawId, scheduledDate });
  expect(result.success).toEqual(true);
  result = tournamentEngine.addMatchUpScheduledTime({ matchUpId, drawId, scheduledTime });
  expect(result.success).toEqual(true);

  result = tournamentEngine.setEventDisplay({
    displaySettings: {
      draws: { default: { scheduleDetails: scheduleDetails ?? [{ attributes: { scheduledTime: false } }] } },
    },
    eventId,
  });
  expect(result.success).toEqual(true);
  result = tournamentEngine.publishEvent({ eventId });
  expect(result.success).toEqual(true);
  result = tournamentEngine.publishOrderOfPlay();
  expect(result.success).toEqual(true);

  return { eventId, drawId, matchUpId };
}

describe('a scheduled time hidden by display settings is hidden from every published read', () => {
  it('carries the scheduled time and its iso date string unpublished', () => {
    const { matchUpId } = publishedWithHiddenTime();
    const { schedule } = tournamentEngine
      .allTournamentMatchUps({ afterRecoveryTimes: true })
      .matchUps.find((matchUp: any) => matchUp.matchUpId === matchUpId);
    expect(schedule.scheduledTime).toEqual(hiddenTime);
    expect(schedule.isoDateString).toEqual(scheduledTime);
    // reckoned from the scheduled time: the time plus the average minutes plus the recovery minutes
    expect(schedule.timeAfterRecovery).toEqual(timeAfterRecovery);
  });

  it('keeps the date and leaves the time out of the published matchUps', () => {
    const { eventId, matchUpId } = publishedWithHiddenTime();

    const schedule = tournamentEngine
      .competitionScheduleMatchUps({ usePublishState: true, afterRecoveryTimes: true })
      .dateMatchUps.find((matchUp: any) => matchUp.matchUpId === matchUpId)?.schedule;
    expect(schedule.scheduledDate).toEqual(scheduledDate);
    expect(schedule.scheduledTime).toBeUndefined();
    expect(schedule.isoDateString).toEqual(scheduledDate);
    expect(schedule.timeAfterRecovery).toBeUndefined();
    expect(schedule.typeChangeTimeAfterRecovery).toBeUndefined();
    expect(schedule.dateAfterRecovery).toEqual(scheduledDate);

    const payloads = {
      competitionScheduleMatchUps: tournamentEngine.competitionScheduleMatchUps({
        usePublishState: true,
        afterRecoveryTimes: true,
      }),
      allTournamentMatchUps: tournamentEngine.allTournamentMatchUps({
        usePublishState: true,
        afterRecoveryTimes: true,
      }),
      getEventData: tournamentEngine.getEventData({ eventId, usePublishState: true }),
    };
    for (const [read, payload] of Object.entries(payloads)) {
      const scheduled = JSON.stringify(payload);
      expect(scheduled.includes(scheduledDate), read).toEqual(true);
      // as a value of its own or within the scheduled date's iso string: a bare `10:00` also matches a timestamp
      // written while the wall clock reads 10:00
      for (const time of [hiddenTime, timeAfterRecovery]) {
        expect(scheduled.includes(`"${time}"`), read).toEqual(false);
        expect(scheduled.includes(`${scheduledDate}T${time}`), read).toEqual(false);
      }
    }
  });

  it('hides the iso date string altogether when the date is hidden too', () => {
    const { matchUpId } = publishedWithHiddenTime([{ attributes: { scheduledTime: false, scheduledDate: false } }]);
    const schedule = tournamentEngine
      .allTournamentMatchUps({ usePublishState: true })
      .matchUps.find((matchUp: any) => matchUp.matchUpId === matchUpId)?.schedule;
    expect(schedule.scheduledDate).toBeUndefined();
    expect(schedule.isoDateString).toBeUndefined();
  });
});

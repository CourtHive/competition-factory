import { setClock, setCompetitionClock } from '@Tools/clock';
import { getMatchUpIds } from '@Functions/global/extractors';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

/**
 * 8.0.0 removed the date helpers' and publishing checks' implicit "now". The engine's own callers pass the instant the
 * engine captured for the call, so no engine method changes behaviour: embargoes still follow the competition clock,
 * and scheduling still places times of day without any instant from the caller.
 */

const START_DATE = '2025-06-15';
const BEFORE = Date.parse('2025-06-15T12:00:00Z');
const EMBARGO = '2025-06-20T12:00:00Z';
const AFTER = Date.parse('2025-06-21T00:00:00Z');

afterEach(() => {
  setCompetitionClock();
  setClock();
});

function publishedWithEmbargo() {
  const drawId = 'draw1';
  const eventId = 'event1';
  mocksEngine.generateTournamentRecord({
    eventProfiles: [{ eventId, drawProfiles: [{ drawSize: 8, drawId }] }],
    venueProfiles: [{ courtsCount: 4 }],
    startDate: START_DATE,
    setState: true,
  });
  const { upcomingMatchUps, pendingMatchUps } = tournamentEngine.getCompetitionMatchUps();
  const matchUpIds = getMatchUpIds([...(upcomingMatchUps ?? []), ...(pendingMatchUps ?? [])]);
  expect(tournamentEngine.scheduleMatchUps({ scheduleDate: START_DATE, matchUpIds }).success).toEqual(true);
  expect(
    tournamentEngine.publishEvent({
      drawDetails: { [drawId]: { publishingDetail: { published: true, embargo: EMBARGO } } },
      eventId,
    }).success,
  ).toEqual(true);
  expect(tournamentEngine.publishOrderOfPlay({ scheduledDates: [START_DATE] }).success).toEqual(true);
  return { drawId, eventId };
}

function publicReads(eventId: string) {
  const embargoes = tournamentEngine.getPublishState().publishState.embargoes;
  const { dateMatchUps } = tournamentEngine.competitionScheduleMatchUps({
    matchUpFilters: { scheduledDate: START_DATE },
    usePublishState: true,
  });
  const { eventData } = tournamentEngine.getEventData({ eventId, usePublishState: true });
  return {
    embargoActive: embargoes.find((entry: any) => entry.type === 'draw')?.embargoActive,
    scheduled: dateMatchUps.length,
    draws: eventData.drawsData?.length ?? 0,
  };
}

describe('engine callers pass the captured instant', () => {
  it('judges embargoes on the competition clock, with no asOf from the caller', () => {
    setClock(BEFORE);
    const { eventId } = publishedWithEmbargo();

    expect(publicReads(eventId)).toEqual({ embargoActive: true, scheduled: 0, draws: 0 });

    setCompetitionClock({ nowMs: () => AFTER });
    const lifted = publicReads(eventId);
    expect(lifted.embargoActive).toEqual(false);
    expect(lifted.scheduled).toBeGreaterThan(0);
    expect(lifted.draws).toEqual(1);
  });

  it('schedules the same times of day whatever the clock reads', () => {
    const scheduledTimes = (clock: string) => {
      setClock(clock);
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 16, drawId: 'd1', idPrefix: 'm' }],
        venueProfiles: [{ venueId: 'v1', courtsCount: 3, startTime: '08:00', endTime: '20:00' }],
        schedulingProfile: [
          {
            scheduleDate: START_DATE,
            venues: [
              {
                venueId: 'v1',
                rounds: [
                  { drawId: 'd1', roundNumber: 1 },
                  { drawId: 'd1', roundNumber: 2 },
                ],
              },
            ],
          },
        ],
        startDate: START_DATE,
        endDate: START_DATE,
        autoSchedule: true,
        setState: true,
      });
      const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
      const { tournamentRecord } = tournamentEngine.getTournament();
      const report = tournamentEngine.getVenuesReport({
        tournamentRecords: { [tournamentRecord.tournamentId]: tournamentRecord },
      }).venuesReport;
      return {
        times: matchUps
          .map((matchUp: any) => [matchUp.matchUpId, matchUp.schedule?.scheduledTime, matchUp.schedule?.courtId])
          .filter(([, time]: any) => time)
          .map(([matchUpId, time]: any) => `${matchUpId}@${time.slice(-5)}`)
          .sort(),
        minutes: report.map((venue: any) => Object.values(venue.venueReport).map((day: any) => day.availableMinutes)),
      };
    };

    const winter = scheduledTimes('2026-01-15T10:00:00Z');
    const summer = scheduledTimes('2026-07-15T22:00:00Z');
    expect(winter.times.length).toBeGreaterThan(0);
    expect(summer).toEqual(winter);
  });
});

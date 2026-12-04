import { captureNotices } from '../notifications/noticeConformance/harness';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it, describe } from 'vitest';

// constants
import { SCHEDULE_CONFLICT_COURT_UNAVAILABLE } from '@Constants/errorConditionConstants';
import { MODIFY_VENUE } from '@Constants/topicConstants';

/*
 * modifyCourtAvailability refuses a new availability that leaves a scheduled, unplayed matchUp on the court outside
 * every window. The profile scheduler times matchUps without choosing courts, so these tests assign matchUps to the
 * court explicitly; otherwise the court holds nothing and every case passes without checking anything.
 */

const startDate = '2023-01-01';
const endDate = '2023-01-06';
const venueId = 'v1';

type Setup = { completeAllMatchUps?: boolean; times?: string[] };

/** one court, with a round 1 matchUp assigned to it at each of `times` on startDate */
function courtWithScheduledMatchUps({ times = ['09:00', '15:00'], completeAllMatchUps }: Setup = {}) {
  mocksEngine.generateTournamentRecord({
    venueProfiles: [
      { dateAvailability: [{ date: startDate, startTime: '07:00', endTime: '19:00' }], courtsCount: 1, venueId },
    ],
    drawProfiles: [{ drawSize: 8 }],
    completeAllMatchUps,
    setState: true,
    startDate,
    endDate,
  });

  const { courts } = tournamentEngine.getCourts();
  const courtId = courts[0].courtId;
  const matchUps = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } }).matchUps;
  const matchUpIds = times.map((scheduledTime, index) => {
    const { matchUpId, drawId } = matchUps[index];
    const result = tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: startDate, scheduledTime, courtId, venueId },
      matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
    return matchUpId;
  });

  const onCourt = tournamentEngine
    .allTournamentMatchUps()
    .matchUps.filter((matchUp) => matchUp.schedule?.courtId === courtId);
  expect(onCourt.map(({ matchUpId }) => matchUpId).sort()).toEqual([...matchUpIds].sort());

  return { courtId, matchUpIds };
}

function storedAvailability(courtId: string) {
  return tournamentEngine.getCourts().courts.find((court) => court.courtId === courtId)?.dateAvailability;
}

/** the call is refused with the conflicting matchUpIds; the record is unchanged and nothing is announced */
function expectRefused(params: any, conflictIds: string[]) {
  const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  let result: any;
  const notices = captureNotices(() => {
    result = tournamentEngine.modifyCourtAvailability(params);
  });
  expect(result.error).toEqual(SCHEDULE_CONFLICT_COURT_UNAVAILABLE);
  expect([...result.matchUpIds].sort()).toEqual([...conflictIds].sort());
  expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
  expect(notices).toEqual([]);
}

/** the call succeeds, stores the availability and announces the venue */
function expectAccepted(params: any) {
  let result: any;
  const notices = captureNotices(() => {
    result = tournamentEngine.modifyCourtAvailability(params);
  });
  expect(result.error).toBeUndefined();
  expect(result.success).toEqual(true);
  expect(storedAvailability(params.courtId)).toEqual(params.dateAvailability);
  expect(notices.filter(({ topic }) => topic === MODIFY_VENUE)).toHaveLength(1);
}

describe('court availability conflict detection', () => {
  it('accepts a dated window that holds every scheduled matchUp', () => {
    const { courtId } = courtWithScheduledMatchUps();
    expectAccepted({ dateAvailability: [{ date: startDate, startTime: '08:00', endTime: '21:00' }], courtId });
  });

  it('accepts a window whose start and end are the scheduled times', () => {
    const { courtId } = courtWithScheduledMatchUps();
    expectAccepted({ dateAvailability: [{ date: startDate, startTime: '09:00', endTime: '15:00' }], courtId });
  });

  it('accepts an undated window that holds every scheduled matchUp', () => {
    const { courtId } = courtWithScheduledMatchUps();
    expectAccepted({ dateAvailability: [{ startTime: '07:00', endTime: '22:00' }], courtId });
  });

  it('refuses an undated window that leaves a scheduled matchUp outside', () => {
    const { courtId, matchUpIds } = courtWithScheduledMatchUps();
    expectRefused({ dateAvailability: [{ startTime: '10:00', endTime: '22:00' }], courtId }, [matchUpIds[0]]);
  });

  it('refuses a window that ends before a scheduled matchUp', () => {
    const { courtId, matchUpIds } = courtWithScheduledMatchUps();
    const dateAvailability = [{ date: startDate, startTime: '07:00', endTime: '12:00' }];
    expectRefused({ dateAvailability, courtId }, [matchUpIds[1]]);
  });

  it('refuses a window that starts after a scheduled matchUp', () => {
    const { courtId, matchUpIds } = courtWithScheduledMatchUps();
    const dateAvailability = [{ date: startDate, startTime: '14:00', endTime: '20:00' }];
    expectRefused({ dateAvailability, courtId }, [matchUpIds[0]]);
  });

  it('refuses a narrow window that holds no scheduled matchUp', () => {
    const { courtId, matchUpIds } = courtWithScheduledMatchUps();
    const dateAvailability = [{ date: startDate, startTime: '18:00', endTime: '19:00' }];
    expectRefused({ dateAvailability, courtId }, matchUpIds);
  });

  it('refuses an availability with no window for the scheduled date', () => {
    const { courtId, matchUpIds } = courtWithScheduledMatchUps();
    const dateAvailability = [{ date: '2023-01-02', startTime: '07:00', endTime: '19:00' }];
    expectRefused({ dateAvailability, courtId }, matchUpIds);
  });

  it('a dated window takes precedence over the undated one for its date', () => {
    const { courtId, matchUpIds } = courtWithScheduledMatchUps();
    const dateAvailability = [
      { startTime: '07:00', endTime: '22:00' },
      { date: startDate, startTime: '14:00', endTime: '20:00' },
    ];
    expectRefused({ dateAvailability, courtId }, [matchUpIds[0]]);
  });

  it('allows the modification when the force flag is set despite conflicts', () => {
    const { courtId } = courtWithScheduledMatchUps();
    expectAccepted({
      dateAvailability: [{ date: startDate, startTime: '18:00', endTime: '19:00' }],
      force: true,
      courtId,
    });
  });

  it('succeeds when the court has no scheduled matchUps', () => {
    const { courtId } = courtWithScheduledMatchUps({ times: [] });
    expectAccepted({ dateAvailability: [{ date: startDate, startTime: '10:00', endTime: '12:00' }], courtId });
  });

  it('ignores completed matchUps when checking new availability against schedule', () => {
    // Reported by an operator 2026-05-31: an availability change was blocked
    // because a COMPLETED matchUp's historical scheduledTime fell outside the
    // new window. Completed play is historical — modifying future availability
    // should never depend on what already happened.
    const { courtId } = courtWithScheduledMatchUps({ completeAllMatchUps: true });
    expectAccepted({ dateAvailability: [{ date: startDate, startTime: '18:00', endTime: '19:00' }], courtId });
  });
});

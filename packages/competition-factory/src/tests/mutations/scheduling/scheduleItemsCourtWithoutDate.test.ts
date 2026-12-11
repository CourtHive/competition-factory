import { COURT_NEEDS_DATE } from '@Mutate/matchUps/schedule/scheduleItems/scheduleItems';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { UNWRITABLE_SCHEDULE_ATTRIBUTES } from '@Constants/errorConditionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * A court is assigned for a day. `addMatchUpScheduleItems` writes a `courtId` only with a `scheduledDate` in the same
 * call, and how a court assigned ahead of its day should behave is not designed yet (#7053). Until it is, the court
 * stays unwritten, but the caller is told: it is named back as an UNWRITABLE_SCHEDULE_ATTRIBUTES warning, with the
 * reason in `info`, where the call used to return a bare `{ success: true }`.
 */

const START_DATE = '2026-06-15';

function setup() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: SINGLE_ELIMINATION, drawSize: 8 }],
    venueProfiles: [{ courtsCount: 2 }],
    startDate: START_DATE,
    setState: true,
  });
  const { matchUps }: any = tournamentEngine.allTournamentMatchUps();
  const { matchUpId, drawId } = matchUps.find((m: any) => m.roundNumber === 1);
  const { courts }: any = tournamentEngine.getVenuesAndCourts();
  return { matchUpId, drawId, courts };
}

const scheduleOf = (matchUpId: string) =>
  tournamentEngine.findMatchUp({ matchUpId, inContext: true }).matchUp?.schedule;

function unwritableWarning(result: any) {
  return (result.warnings ?? []).find((w: any) => w.code === UNWRITABLE_SCHEDULE_ATTRIBUTES.code);
}

describe('a courtId sent without scheduledDate', () => {
  it('is not written, and the caller is told why', () => {
    const { matchUpId, drawId, courts } = setup();
    tournamentEngine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { scheduledDate: START_DATE } });

    // the matchUp already has its day; the court still needs the date in the same call
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { courtId: courts[0].courtId, courtOrder: 1 },
      matchUpId,
      drawId,
    });
    expect(result).toMatchObject(SUCCESS);
    expect(unwritableWarning(result)).toMatchObject({ attributes: ['courtId'], info: COURT_NEEDS_DATE });
    expect(scheduleOf(matchUpId)?.courtId).toBeUndefined();
    expect(scheduleOf(matchUpId)?.courtOrder).toEqual(1);
  });

  it('is named back beside a venue that is written', () => {
    const { matchUpId, drawId, courts } = setup();
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { courtId: courts[0].courtId, venueId: courts[0].venueId },
      matchUpId,
      drawId,
    });
    expect(result).toMatchObject(SUCCESS);
    expect(unwritableWarning(result)?.attributes).toEqual(['courtId']);
    expect(scheduleOf(matchUpId)?.venueId).toEqual(courts[0].venueId);
    expect(scheduleOf(matchUpId)?.courtId).toBeUndefined();
  });

  it('is refused before anything is written with errorOnUnknownAttributes', () => {
    const { matchUpId, drawId, courts } = setup();
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { courtId: courts[0].courtId, venueId: courts[0].venueId },
      errorOnUnknownAttributes: true,
      matchUpId,
      drawId,
    });
    expect(result.error).toEqual(UNWRITABLE_SCHEDULE_ATTRIBUTES);
    expect(result.info).toContain(COURT_NEEDS_DATE);
    expect(scheduleOf(matchUpId)?.venueId).toBeUndefined();
  });

  it('stays silent when it is the court the matchUp already has', () => {
    const { matchUpId, drawId, courts } = setup();
    tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: START_DATE, courtId: courts[0].courtId },
      matchUpId,
      drawId,
    });
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { courtId: courts[0].courtId, scheduledTime: '10:00' },
      matchUpId,
      drawId,
    });
    expect(result).toMatchObject(SUCCESS);
    expect(result.warnings).toBeUndefined();
    expect(scheduleOf(matchUpId)?.courtId).toEqual(courts[0].courtId);
  });

  it('is a different court from the one the matchUp has: named back, and the court is unchanged', () => {
    const { matchUpId, drawId, courts } = setup();
    tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: START_DATE, courtId: courts[0].courtId },
      matchUpId,
      drawId,
    });
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { courtId: courts[1].courtId },
      matchUpId,
      drawId,
    });
    expect(unwritableWarning(result)?.attributes).toEqual(['courtId']);
    expect(scheduleOf(matchUpId)?.courtId).toEqual(courts[0].courtId);
  });
});

describe('unchanged around it', () => {
  it('writes a courtId sent with scheduledDate, without a warning', () => {
    const { matchUpId, drawId, courts } = setup();
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: START_DATE, courtId: courts[0].courtId },
      matchUpId,
      drawId,
    });
    expect(result).toMatchObject(SUCCESS);
    expect(result.warnings).toBeUndefined();
    expect(scheduleOf(matchUpId)?.courtId).toEqual(courts[0].courtId);
  });

  it('clears a court without a date, without a warning', () => {
    const { matchUpId, drawId, courts } = setup();
    tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: START_DATE, courtId: courts[0].courtId },
      matchUpId,
      drawId,
    });
    const result: any = tournamentEngine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { courtId: null } });
    expect(result).toMatchObject(SUCCESS);
    expect(result.warnings).toBeUndefined();
    expect(scheduleOf(matchUpId)?.courtId).toBeUndefined();
  });
});

import { clearScheduledMatchUps } from '@Mutate/matchUps/schedule/clearScheduledMatchUps';
import { storePlacement } from '@Tests/helpers/storedPlacement';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { MATCHUPS_SCHEDULED_OUTSIDE_DATES } from '@Constants/errorConditionConstants';
import { BRIDGE, LEGACY, NATIVE, type SchemaWriteMode } from '@Constants/schemaWriteModeConstants';

function scheduleOutOfRange(mode: SchemaWriteMode) {
  const drawId = 'drawId';
  const venueProfiles = [{ courtsCount: 4, startTime: '08:00', endTime: '21:00', venueId: 'venueId' }];
  mocksEngine.generateTournamentRecord({
    setState: true,
    venueProfiles,
    drawProfiles: [{ drawId, drawSize: 32 }],
    startDate: '2026-06-22',
    endDate: '2026-06-28',
  });
  const courts = tournamentEngine.getVenuesAndCourts().courts;
  const target = tournamentEngine
    .allTournamentMatchUps()
    .matchUps.find((m) => m.roundNumber === 1 && m.sides?.every((s) => s.participant));
  // catalog-style placement: date + court + courtOrder, no scheduledTime
  tournamentEngine.addMatchUpScheduleItems({
    drawId,
    matchUpId: target.matchUpId,
    removePriorValues: true,
    schedule: { scheduledDate: '2026-06-22', courtOrder: 3, venueId: 'venueId', courtId: courts[2].courtId },
  });
  // "called to court" stamp — a full unschedule must drop this too
  tournamentEngine.setMatchUpCalledAt({ drawId, matchUpId: target.matchUpId, calledAt: '2026-06-22T09:00:00.000Z' });
  const { tournamentRecord } = tournamentEngine.getTournament();
  storePlacement(tournamentRecord, drawId, target.matchUpId, mode);
  tournamentEngine.setState(tournamentRecord);
  return { drawId, matchUpId: target.matchUpId };
}

function rawMatchUp(tournamentRecord: any, matchUpId: string) {
  for (const event of tournamentRecord.events ?? [])
    for (const drawDefinition of event.drawDefinitions ?? [])
      for (const structure of drawDefinition.structures ?? [])
        for (const matchUp of structure.matchUps ?? []) if (matchUp.matchUpId === matchUpId) return matchUp;
  return undefined;
}

it.each([NATIVE, BRIDGE, LEGACY] as const)('clearScheduledMatchUps clears the placement from a %s record', (mode) => {
  const { matchUpId } = scheduleOutOfRange(mode);
  // operate on (and assert against) the same record instance the function mutates
  const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;

  const result = clearScheduledMatchUps({ scheduledDates: ['2026-06-22'], tournamentRecord });
  expect(result.clearedScheduleCount).toEqual(1);

  const after = rawMatchUp(tournamentRecord, matchUpId);
  expect(after.schedule?.scheduledDate).toBeUndefined();
  expect(after.schedule?.courtId).toBeUndefined();
  expect(after.schedule?.courtOrder).toBeUndefined();
  expect(after.schedule?.calledAt).toBeUndefined();
  // legacy schedule timeItems are also gone
  const scheduleTimeItems = (after.timeItems ?? []).filter((ti: any) => ti.itemType?.startsWith('SCHEDULE.'));
  expect(scheduleTimeItems.length).toEqual(0);
});

it.each([NATIVE, BRIDGE, LEGACY] as const)(
  'setTournamentDates force-unschedules an out-of-range matchUp from a %s record',
  (mode) => {
    const { matchUpId } = scheduleOutOfRange(mode);

    // without force → blocked (non-completed matchUp scheduled outside range)
    const blocked = tournamentEngine.setTournamentDates({ startDate: '2026-06-23' });
    expect(blocked.error.code).toEqual(MATCHUPS_SCHEDULED_OUTSIDE_DATES.code);

    // with force → proceeds and clears the placement (this returned SCHEDULE_NOT_CLEARED
    // in NATIVE before the first-class clear was added)
    const forced = tournamentEngine.setTournamentDates({ startDate: '2026-06-23', force: true });
    expect(forced.success).toEqual(true);
    expect(forced.unscheduledMatchUpIds).toEqual([matchUpId]);
    expect(tournamentEngine.getTournamentInfo().tournamentInfo.startDate).toEqual('2026-06-23');

    const after = tournamentEngine.allTournamentMatchUps().matchUps.find((m) => m.matchUpId === matchUpId);
    expect(after.schedule?.scheduledDate).toBeUndefined();
  },
);

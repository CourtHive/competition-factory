import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';

import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { ASSIGN_COURT, ASSIGN_VENUE, COURT_ORDER, SCHEDULED_DATE, SCHEDULED_TIME } from '@Constants/timeItemConstants';
import { SINGLES } from '@Constants/eventConstants';

function setupSingleMatchUpTournament() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    startDate: '2026-01-01',
    endDate: '2026-01-10',
    drawProfiles: [{ drawSize: 4, eventType: SINGLES }],
    venueProfiles: [{ venueName: 'Center', courtsCount: 2 }],
  });
  tournamentEngine.setState(tournamentRecord);

  const drawId = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].drawId;
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId });
  const matchUp =
    matchUps.find((m: any) => m.sides?.every((s: any) => s?.participantId) && m.roundNumber === 1) ??
    matchUps.find((m: any) => m.roundNumber === 1) ??
    matchUps[0];
  return { tournamentRecord, drawId, matchUpId: matchUp.matchUpId };
}

function rawMatchUp(drawId: string, matchUpId: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  for (const structure of drawDefinition.structures) {
    const match = structure.matchUps?.find((m: any) => m.matchUpId === matchUpId);
    if (match) return match;
  }
  return undefined;
}

describe('first-class matchUp schedules', () => {
  function assertSurfaces(rawMu: any, attribute: string, itemType: string, expected: any) {
    const firstClass = rawMu.schedule?.[attribute];
    const ti = (rawMu.timeItems ?? []).find((t: any) => t?.itemType === itemType);
    expect(firstClass).toEqual(expected);
    expect(ti).toBeUndefined();
  }

  it('addMatchUpScheduledDate routes to the correct surface(s)', () => {
    const { drawId, matchUpId } = setupSingleMatchUpTournament();

    const r = tournamentEngine.addMatchUpScheduledDate({ drawId, matchUpId, scheduledDate: '2026-01-05' });
    expect(r.success).toEqual(true);
    assertSurfaces(rawMatchUp(drawId, matchUpId), 'scheduledDate', SCHEDULED_DATE, '2026-01-05');
  });

  it('addMatchUpScheduledTime routes correctly', () => {
    const { drawId, matchUpId } = setupSingleMatchUpTournament();

    const r = tournamentEngine.addMatchUpScheduledTime({ drawId, matchUpId, scheduledTime: '14:00' });
    expect(r.success).toEqual(true);

    const raw = rawMatchUp(drawId, matchUpId);
    expect(raw.schedule?.scheduledTime).toContain('14:00');
    expect(raw.timeItems?.find((t: any) => t.itemType === SCHEDULED_TIME)).toBeUndefined();
  });

  it('addMatchUpCourtOrder routes correctly', () => {
    const { drawId, matchUpId } = setupSingleMatchUpTournament();

    const r = tournamentEngine.addMatchUpCourtOrder({ drawId, matchUpId, courtOrder: 3 });
    expect(r.success).toEqual(true);
    assertSurfaces(rawMatchUp(drawId, matchUpId), 'courtOrder', COURT_ORDER, 3);
  });

  it('assignMatchUpVenue routes correctly', () => {
    const { tournamentRecord, drawId, matchUpId } = setupSingleMatchUpTournament();
    const venueId = defined(tournamentRecord.venues, 'venues')[0].venueId;

    const r = tournamentEngine.assignMatchUpVenue({ drawId, matchUpId, venueId });
    expect(r.success).toEqual(true);
    assertSurfaces(rawMatchUp(drawId, matchUpId), 'venueId', ASSIGN_VENUE, venueId);
  });

  it('assignMatchUpCourt routes correctly', () => {
    const { tournamentRecord, drawId, matchUpId } = setupSingleMatchUpTournament();
    const venue = defined(tournamentRecord.venues, 'venues')[0];
    const courtId = defined(venue.courts, 'courts')[0].courtId;

    const r = tournamentEngine.assignMatchUpCourt({
      drawId,
      matchUpId,
      courtId,
      courtDayDate: '2026-01-05',
    });
    expect(r.success).toEqual(true);
    assertSurfaces(rawMatchUp(drawId, matchUpId), 'courtId', ASSIGN_COURT, courtId);
  });
});

function loadStoredSchedule(shape: 'native' | 'bridge' | 'legacy') {
  const { drawId, matchUpId, tournamentRecord } = setupSingleMatchUpTournament();
  const draw = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'draws')[0];
  const stored = defined(matchUpsOf(defined(draw.structures, 'structures')[0]), 'matchUps').find(
    (m) => m.matchUpId === matchUpId,
  );
  const matchUp = defined(stored, 'stored matchUp');
  if (shape !== 'legacy') matchUp.schedule = { scheduledDate: '2026-01-05', scheduledTime: '10:30', courtOrder: 2 };
  if (shape !== 'native')
    matchUp.timeItems = [
      { itemType: SCHEDULED_DATE, itemValue: '2026-01-05' },
      { itemType: SCHEDULED_TIME, itemValue: '10:30' },
    ];
  tournamentEngine.setState(tournamentRecord);
  return { drawId, matchUpId };
}

it.each(['native', 'bridge', 'legacy'] as const)('hydrates a stored %s schedule', (shape) => {
  const { drawId, matchUpId } = loadStoredSchedule(shape);
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  const hydrated = matchUps.find((m: any) => m.matchUpId === matchUpId);
  expect(hydrated.schedule?.scheduledDate).toEqual('2026-01-05');
  expect(hydrated.schedule?.scheduledTime).toContain('10:30');
});

it('replaces a stored date time item on the next schedule write', () => {
  const { drawId, matchUpId } = loadStoredSchedule('legacy');
  const before = rawMatchUp(drawId, matchUpId);
  expect(before.schedule?.scheduledDate).toBeUndefined();
  expect(before.timeItems).toContainEqual(expect.objectContaining({ itemType: SCHEDULED_DATE }));
  expect(tournamentEngine.addMatchUpScheduledDate({ drawId, matchUpId, scheduledDate: '2026-01-07' }).success).toBe(
    true,
  );
  const after = rawMatchUp(drawId, matchUpId);
  expect(after.schedule?.scheduledDate).toEqual('2026-01-07');
  expect(after.timeItems?.some((t: any) => t.itemType === SCHEDULED_DATE)).toBe(false);
});

it('clears the date from both stored shapes while preserving court order', () => {
  const { drawId, matchUpId } = loadStoredSchedule('bridge');
  expect(tournamentEngine.clearMatchUpSchedule({ drawId, matchUpId }).success).toBe(true);
  const after = rawMatchUp(drawId, matchUpId);
  expect(after.schedule?.scheduledDate).toBeUndefined();
  expect(after.schedule?.courtOrder).toBe(2);
  expect(after.timeItems?.some((t: any) => t.itemType === SCHEDULED_DATE)).toBe(false);
});

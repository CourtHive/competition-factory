import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

/**
 * Hydration reads each matchUp's schedule from the stored matchUp, which names neither its draw nor its event: the
 * schedule visibility filters and an event's per-draw display settings are matched on the draw and the event the
 * matchUp is read with.
 */
const scheduledDate = '2026-01-05';
const scheduledTime = '2026-01-05T10:00';

function scheduledDraw() {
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

  const scheduleOf = (params: any) =>
    tournamentEngine.allTournamentMatchUps(params).matchUps.find((matchUp: any) => matchUp.matchUpId === matchUpId)
      .schedule;

  return { eventId, drawId, scheduleOf };
}

describe('schedule visibility filters name the events and draws whose schedules are shown', () => {
  const visibilityThreshold = scheduledDate;

  it('shows the schedule of a matchUp in a listed event, and hides it for an event that is not listed', () => {
    const { eventId, scheduleOf } = scheduledDraw();

    expect(
      scheduleOf({ scheduleVisibilityFilters: { visibilityThreshold, eventIds: [eventId] } }).scheduledDate,
    ).toEqual(scheduledDate);
    expect(
      scheduleOf({ scheduleVisibilityFilters: { visibilityThreshold, eventIds: ['anotherEvent'] } }).scheduledDate,
    ).toBeUndefined();
  });

  it('shows the schedule of a matchUp in a listed draw, and hides it for a draw that is not listed', () => {
    const { drawId, scheduleOf } = scheduledDraw();

    expect(scheduleOf({ scheduleVisibilityFilters: { visibilityThreshold, drawIds: [drawId] } }).scheduledDate).toEqual(
      scheduledDate,
    );
    expect(
      scheduleOf({ scheduleVisibilityFilters: { visibilityThreshold, drawIds: ['anotherDraw'] } }).scheduledDate,
    ).toBeUndefined();
  });
});

describe("an event's display settings for one draw are applied to that draw's published schedules", () => {
  it('withholds the schedule attributes the draw hides, in the published view only', () => {
    const { eventId, drawId, scheduleOf } = scheduledDraw();

    const result = tournamentEngine.setEventDisplay({
      displaySettings: { draws: { [drawId]: { scheduleDetails: [{ attributes: { scheduledTime: false } }] } } },
      eventId,
    });
    expect(result.success).toEqual(true);

    expect(scheduleOf({ usePublishState: false }).scheduledTime).toEqual('10:00');

    const published = scheduleOf({ usePublishState: true });
    expect(published.scheduledTime).toBeUndefined();
    expect(published.scheduledDate).toEqual(scheduledDate);
  });

  it('leaves another draw of the event to the default settings', () => {
    const { eventId, scheduleOf } = scheduledDraw();

    const result = tournamentEngine.setEventDisplay({
      displaySettings: { draws: { anotherDraw: { scheduleDetails: [{ attributes: { scheduledTime: false } }] } } },
      eventId,
    });
    expect(result.success).toEqual(true);

    expect(scheduleOf({ usePublishState: true }).scheduledTime).toEqual('10:00');
  });
});

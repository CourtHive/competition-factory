import asyncGlobalState from '@Server/providers/factory/engines/asyncGlobalState';
import { captureNotices } from '../notifications/noticeConformance/harness';
import { getMethodFootprint } from '@Query/footprint/mutationFootprints';
import { storeCourtRow } from '@Tests/helpers/storeCourtRow';
import { setStateProvider } from '@Global/state/globalState';
import syncGlobalState from '@Global/state/syncGlobalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import asyncEngine from '@Engines/asyncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { BLOCKED } from '@Constants/scheduleConstants';

/**
 * CA 2026-12-26: "every schedule write to a grid row/court combination that is held should move to a grid row with a
 * greater index". A matchUp an engine call writes onto a court row (scheduledDate, courtId, courtOrder) another matchUp
 * holds, or a grid booking blocks, moves to the first free row after it; only the matchUp written moves (CA 2026-12-26:
 * "moving other matchUps was never part of the intent"). Occupancy is judged on the call's end state, so writes that
 * trade rows move nothing.
 */
const scheduledDate = '2024-01-15';

function setup({ drawProfiles = [{ drawSize: 16, idPrefix: 'm', drawId: 'd1' }] }: { drawProfiles?: any[] } = {}) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ courtsCount: 4, idPrefix: 'c', venueId: 'v1' }],
    endDate: '2024-01-21',
    startDate: '2024-01-15',
    drawProfiles,
  });
  tournamentEngine.setState(tournamentRecord);
  const matchUps = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } }).matchUps;
  return { tournamentRecord, matchUps };
}

const place = (matchUp: any, courtOrder: number, extra: any = {}) => ({
  method: 'addMatchUpScheduleItems',
  params: {
    schedule: { scheduledDate, courtId: 'c-1', courtOrder, ...extra },
    matchUpId: matchUp.matchUpId,
    removePriorValues: true,
    drawId: matchUp.drawId,
  },
});

const courtRows = (courtId = 'c-1', date = scheduledDate) =>
  Object.fromEntries(
    tournamentEngine
      .allTournamentMatchUps({ inContext: true })
      .matchUps.filter((m) => m.schedule?.courtId === courtId && m.schedule?.scheduledDate === date)
      .map((m) => [m.matchUpId, m.schedule.courtOrder]),
  );

describe('a write to a held court row moves to the first free row after it', () => {
  it('moves the write, and skips every row already held', () => {
    const { matchUps } = setup();
    const [a, b, c] = matchUps;
    let result: any = tournamentEngine.executionQueue([place(a, 1), place(b, 2)]);
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toBeUndefined();

    result = tournamentEngine.addMatchUpScheduleItems(place(c, 1).params);
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toEqual([{ matchUpId: c.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 3 }]);
    expect(courtRows()).toEqual({ [a.matchUpId]: 1, [b.matchUpId]: 2, [c.matchUpId]: 3 });
  });

  it('moves a write to a row held by a completed matchUp', () => {
    const { matchUps } = setup();
    const [a, b] = matchUps;
    let result: any = tournamentEngine.addMatchUpScheduleItems(place(a, 3).params);
    expect(result.success).toEqual(true);
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    result = tournamentEngine.setMatchUpStatus({ matchUpId: a.matchUpId, drawId: a.drawId, outcome });
    expect(result.success).toEqual(true);

    result = tournamentEngine.addMatchUpScheduleItems(place(b, 3, { scheduledTime: '16:30' }).params);
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toEqual([{ matchUpId: b.matchUpId, courtId: 'c-1', scheduledDate, from: 3, to: 4 }]);
    expect(courtRows()).toEqual({ [a.matchUpId]: 3, [b.matchUpId]: 4 });
  });

  it('skips a row a grid booking blocks', () => {
    const { matchUps } = setup();
    const [a, b] = matchUps;
    let result: any = tournamentEngine.addCourtGridBooking({
      courtId: 'c-1',
      courtOrder: 2,
      bookingType: BLOCKED,
      scheduledDate,
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addMatchUpScheduleItems(place(a, 1).params);
    expect(result.success).toEqual(true);

    result = tournamentEngine.addMatchUpScheduleItems(place(b, 1).params);
    expect(result.courtRowMoves).toEqual([{ matchUpId: b.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 3 }]);
    expect(courtRows()).toEqual({ [a.matchUpId]: 1, [b.matchUpId]: 3 });
  });

  it('moves a matchUp whose new date puts it on a row held that day', () => {
    const { matchUps } = setup();
    const [a, b] = matchUps;
    let result: any = tournamentEngine.executionQueue([place(a, 1), place(b, 1, { scheduledDate: '2024-01-16' })]);
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toBeUndefined();

    // the same court and row, a day earlier: a date sent alone takes the matchUp off the grid (scheduleItems.ts)
    result = tournamentEngine.addMatchUpScheduleItems(place(b, 1).params);
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toEqual([{ matchUpId: b.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 2 }]);
  });

  it('moves a schedule carried by a score onto a held row (the outcome pipeline writes it)', () => {
    const { matchUps } = setup();
    const [a, b] = matchUps;
    let result: any = tournamentEngine.addMatchUpScheduleItems(place(a, 1).params);
    expect(result.success).toEqual(true);

    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    result = tournamentEngine.setMatchUpStatus({
      schedule: { scheduledDate, courtId: 'c-1', courtOrder: 1 },
      matchUpId: b.matchUpId,
      drawId: b.drawId,
      outcome,
    });
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toEqual([{ matchUpId: b.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 2 }]);
    expect(courtRows()).toEqual({ [a.matchUpId]: 1, [b.matchUpId]: 2 });
  });

  it('moves a write onto a row held by a matchUp of another draw', () => {
    setup({
      drawProfiles: [
        { drawSize: 8, idPrefix: 'x', drawId: 'd1' },
        { drawSize: 8, idPrefix: 'y', drawId: 'd2' },
      ],
    });
    const all = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } }).matchUps;
    const a = all.find((m) => m.drawId === 'd1');
    const b = all.find((m) => m.drawId === 'd2');
    let result: any = tournamentEngine.addMatchUpScheduleItems(place(a, 1).params);
    expect(result.success).toEqual(true);

    result = tournamentEngine.addMatchUpScheduleItems(place(b, 1).params);
    expect(result.courtRowMoves).toEqual([{ matchUpId: b.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 2 }]);
  });
});

describe('only the matchUp the call wrote moves', () => {
  it('a row two matchUps already share keeps both; a third written to it moves', () => {
    const { matchUps } = setup();
    const [a, b, c] = matchUps;
    storeCourtRow(a.matchUpId, { scheduledDate, courtId: 'c-1', courtOrder: 1 });
    storeCourtRow(b.matchUpId, { scheduledDate, courtId: 'c-1', courtOrder: 1 });

    let result: any = tournamentEngine.addMatchUpScheduleItems(place(c, 1).params);
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toEqual([{ matchUpId: c.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 2 }]);
    expect(courtRows()).toEqual({ [a.matchUpId]: 1, [b.matchUpId]: 1, [c.matchUpId]: 2 });
  });

  it('a write elsewhere on the same court moves nothing', () => {
    const { matchUps } = setup();
    const [a, b, c] = matchUps;
    storeCourtRow(a.matchUpId, { scheduledDate, courtId: 'c-1', courtOrder: 1 });
    storeCourtRow(b.matchUpId, { scheduledDate, courtId: 'c-1', courtOrder: 1 });

    let result: any = tournamentEngine.addMatchUpScheduleItems(place(c, 4).params);
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toBeUndefined();
    expect(courtRows()).toEqual({ [a.matchUpId]: 1, [b.matchUpId]: 1, [c.matchUpId]: 4 });
  });
});

describe('occupancy is judged on the end state of the engine call', () => {
  it('a swap written as two writes in one queue ends swapped, with no moves', () => {
    const { matchUps } = setup();
    const [a, b] = matchUps;
    let result: any = tournamentEngine.executionQueue([place(a, 1), place(b, 2)]);
    expect(result.success).toEqual(true);

    result = tournamentEngine.executionQueue([place(a, 2), place(b, 1)]);
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toBeUndefined();
    expect(courtRows()).toEqual({ [a.matchUpId]: 2, [b.matchUpId]: 1 });
  });

  it('in one queue, the matchUp that held the row stays and the first written of the others keeps the next row', () => {
    const { matchUps } = setup();
    const [a, b, c] = matchUps;
    let result: any = tournamentEngine.addMatchUpScheduleItems(place(a, 1).params);
    expect(result.success).toEqual(true);

    result = tournamentEngine.executionQueue([place(c, 1), place(b, 1)]);
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toEqual([
      { matchUpId: c.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 2 },
      { matchUpId: b.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 3 },
    ]);
    expect(courtRows()).toEqual({ [a.matchUpId]: 1, [c.matchUpId]: 2, [b.matchUpId]: 3 });
  });

  it('a bulk scheduler that puts many matchUps on one row ends with no row shared', () => {
    const { matchUps } = setup();
    const ids = matchUps.slice(0, 4).map(({ matchUpId }) => matchUpId);
    let result: any = tournamentEngine.bulkScheduleTournamentMatchUps({
      schedule: { scheduledDate, courtId: 'c-1', courtOrder: 1 },
      matchUpIds: ids,
    });
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves.map(({ to }) => to)).toEqual([2, 3, 4]);
    const rows = Object.values(courtRows());
    expect(rows.length).toEqual(4);
    expect(new Set(rows).size).toEqual(4);
  });

  it('a validateOnly call moves nothing', () => {
    const { matchUps } = setup();
    const [a, b] = matchUps;
    let result: any = tournamentEngine.addMatchUpScheduleItems(place(a, 1).params);
    expect(result.success).toEqual(true);
    result = tournamentEngine.addMatchUpScheduleItems({ ...place(b, 1).params, validateOnly: true });
    expect(result.success).toEqual(true);
    expect(result.courtRowMoves).toBeUndefined();
    expect(courtRows()).toEqual({ [a.matchUpId]: 1 });
  });

  it('a queue rolled back on a later refusal restores the record and reports no move', () => {
    const { matchUps } = setup();
    const [a, b] = matchUps;
    let result: any = tournamentEngine.addMatchUpScheduleItems(place(a, 1).params);
    expect(result.success).toEqual(true);
    const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);

    result = tournamentEngine.executionQueue(
      [place(b, 1), { method: 'addMatchUpScheduleItems', params: { drawId: 'd1', matchUpId: 'gone', schedule: {} } }],
      true,
    );
    expect(result.error).toBeDefined();
    expect(result.courtRowMoves).toBeUndefined();
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
  });

  it('a queue that commits before a refusal settles what it committed', () => {
    const { matchUps } = setup();
    const [a, b] = matchUps;
    let result: any = tournamentEngine.addMatchUpScheduleItems(place(a, 1).params);
    expect(result.success).toEqual(true);

    result = tournamentEngine.executionQueue([
      place(b, 1),
      { method: 'addMatchUpScheduleItems', params: { drawId: 'd1', matchUpId: 'gone', schedule: {} } },
    ]);
    expect(result.error).toBeDefined();
    expect(result.courtRowMoves).toEqual([{ matchUpId: b.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 2 }]);
    expect(courtRows()).toEqual({ [a.matchUpId]: 1, [b.matchUpId]: 2 });
  });

  it('a move reaches subscribers in the same notification as the write', () => {
    const { matchUps } = setup();
    const [a, b] = matchUps;
    let result: any = tournamentEngine.addMatchUpScheduleItems(place(a, 1).params);
    expect(result.success).toEqual(true);

    const notices = captureNotices(() => {
      result = tournamentEngine.addMatchUpScheduleItems(place(b, 1).params);
    });
    expect(result.courtRowMoves).toHaveLength(1);
    const modified = notices
      .filter(({ topic }) => topic === MODIFY_MATCHUP)
      .map(({ payload }) => payload.matchUp)
      .filter((matchUp) => matchUp.matchUpId === b.matchUpId);
    expect(modified.length).toBeGreaterThan(0);
    expect(modified.at(-1).schedule.courtOrder).toEqual(2);
  });
});

describe('the async engine settles the same way, per request', () => {
  it('executionQueue and a single invocation', async () => {
    const { tournamentRecord, matchUps } = setup();
    const [a, b, c] = matchUps;
    setStateProvider(asyncGlobalState);
    try {
      const outcome = await asyncGlobalState.runWithInstanceState(async () => {
        await asyncEngine.setState(structuredClone(tournamentRecord));
        const queued: any = await asyncEngine.executionQueue([place(a, 1), place(b, 1)]);
        const invoked: any = await asyncEngine.addMatchUpScheduleItems(place(c, 1).params);
        return { queued, invoked };
      });
      expect(outcome.queued.courtRowMoves).toEqual([
        { matchUpId: b.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 2 },
      ]);
      expect(outcome.invoked.courtRowMoves).toEqual([
        { matchUpId: c.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 3 },
      ]);
    } finally {
      setStateProvider(syncGlobalState);
    }
  });

  it('interleaved requests each settle their own writes', async () => {
    const { tournamentRecord, matchUps } = setup();
    const [a, b, c] = matchUps;
    setStateProvider(asyncGlobalState);
    try {
      const request = (directives: any[]) =>
        asyncGlobalState.runWithInstanceState(async () => {
          await asyncEngine.setState(structuredClone(tournamentRecord));
          await new Promise((resolve) => setTimeout(resolve, 0));
          const result: any = await asyncEngine.executionQueue(directives);
          return result.courtRowMoves;
        });
      const [first, second] = await Promise.all([request([place(a, 1), place(b, 1)]), request([place(c, 5)])]);
      expect(first).toEqual([{ matchUpId: b.matchUpId, courtId: 'c-1', scheduledDate, from: 1, to: 2 }]);
      expect(second).toBeUndefined();
    } finally {
      setStateProvider(syncGlobalState);
    }
  });
});

describe('footprints', () => {
  it('a write that places a matchUp on the grid needs the whole record; other schedule writes stay draw-scoped', () => {
    const footprint = (schedule: any) => getMethodFootprint('addMatchUpScheduleItems', { drawId: 'd1', schedule });
    expect(footprint({ courtOrder: 2 }).shards).toEqual(['tournament']);
    expect(footprint({ courtId: 'c-1' }).shards).toEqual(['tournament']);
    expect(footprint({ scheduledDate }).shards).toEqual(['tournament']);
    expect(footprint({ scheduledTime: '10:00' })).toEqual({ shards: ['shell', 'draw'], drawIds: ['d1'] });
    expect(footprint({ scheduledTime: '2024-01-15T10:00' }).shards).toEqual(['tournament']);
    expect(getMethodFootprint('addMatchUpScheduledTime', { drawId: 'd1', scheduledTime: '10:00' }).drawIds).toEqual([
      'd1',
    ]);
    expect(
      getMethodFootprint('addMatchUpScheduledTime', { drawId: 'd1', scheduledTime: '2024-01-15T10:00' }).shards,
    ).toEqual(['tournament']);
    expect(getMethodFootprint('setMatchUpStatus', { drawId: 'd1', schedule: { courtOrder: 1 } }).shards).toEqual([
      'tournament',
    ]);
    for (const method of ['addMatchUpCourtOrder', 'assignMatchUpCourt', 'addMatchUpScheduledDate'])
      expect(getMethodFootprint(method, { drawId: 'd1' }).shards).toEqual(['tournament']);
  });
});

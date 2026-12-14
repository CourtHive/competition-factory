import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getTournamentRecord } from '@Global/state/globalState';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import mocksEngine from '@Assemblies/engines/mock';
import syncEngine from '@Engines/syncEngine';

// `readOnly` reads (CA 2026-12-14, the 8.x step of the immutable-records goal for 9.0.0): the engine's own records,
// without a deep copy. Copying stays the default; the `readOnlyGuard` dev context makes any write throw, which is how
// a consumer's tests prove its readers only read.

const TOURNAMENT_ID = 'read-only-t1';

beforeEach(() => {
  mocksEngine.generateTournamentRecord({
    tournamentAttributes: { tournamentId: TOURNAMENT_ID },
    drawProfiles: [{ drawSize: 8 }],
    setState: true,
  });
});

afterEach(() => {
  syncEngine.devContext(false);
});

describe('readOnly reads hand back the engine record, not a copy', () => {
  it('returns the same object on every read, and the default still copies', () => {
    const first = syncEngine.getTournament({ readOnly: true }).tournamentRecord;
    const second = syncEngine.getTournament({ readOnly: true }).tournamentRecord;
    expect(second).toBe(first);
    expect(first).toBe(getTournamentRecord(TOURNAMENT_ID));

    const copy = syncEngine.getTournament().tournamentRecord;
    expect(copy).not.toBe(first);
    expect(copy).toEqual(first);
  });

  it('shows later mutations, because it is live state', () => {
    const record = syncEngine.getTournament({ readOnly: true }).tournamentRecord;
    const copy = syncEngine.getTournament().tournamentRecord;
    let result: any = syncEngine.setTournamentName({ tournamentName: 'Renamed' });
    expect(result.success).toBe(true);
    expect(record.tournamentName).toBe('Renamed');
    expect(copy.tournamentName).not.toBe('Renamed');
  });

  it('getState({ readOnly: true }) hands back the records the engine holds', () => {
    const { tournamentRecords, tournamentId } = syncEngine.getState({ readOnly: true });
    expect(tournamentId).toBe(TOURNAMENT_ID);
    expect(tournamentRecords[TOURNAMENT_ID]).toBe(getTournamentRecord(TOURNAMENT_ID));
    expect(syncEngine.getState().tournamentRecords[TOURNAMENT_ID]).not.toBe(getTournamentRecord(TOURNAMENT_ID));
  });

  it('copies anyway when extensions are converted or removed, since that transforms the record', () => {
    const live = getTournamentRecord(TOURNAMENT_ID);
    expect(syncEngine.getTournament({ readOnly: true, removeExtensions: true }).tournamentRecord).not.toBe(live);
    expect(syncEngine.getTournament({ readOnly: true, convertExtensions: true }).tournamentRecord).not.toBe(live);
    expect(syncEngine.getState({ readOnly: true, removeExtensions: true }).tournamentRecords[TOURNAMENT_ID]).not.toBe(
      live,
    );
  });
});

describe('the readOnlyGuard dev context refuses every write', () => {
  beforeEach(() => {
    syncEngine.devContext({ readOnlyGuard: true });
  });

  it('reads pass through at any depth', () => {
    const record: any = syncEngine.getTournament({ readOnly: true }).tournamentRecord;
    const live: any = getTournamentRecord(TOURNAMENT_ID);
    expect(record.tournamentId).toBe(TOURNAMENT_ID);
    expect(record.events[0].drawDefinitions[0].structures[0].matchUps.length).toBe(
      live.events[0].drawDefinitions[0].structures[0].matchUps.length,
    );
    expect(record.participants.map((p: any) => p.participantId)).toEqual(
      live.participants.map((p: any) => p.participantId),
    );
    // the same nested object reads as the same view
    expect(record.events[0]).toBe(record.events[0]);
    // serialises as the record does: a guarded read can be sent or stored as it is
    expect(JSON.stringify(record)).toBe(JSON.stringify(live));
  });

  it('a set, a delete, a push or an in-place sort throws, and engine state is unchanged', () => {
    const record: any = syncEngine.getTournament({ readOnly: true }).tournamentRecord;
    const before = makeDeepCopy(getTournamentRecord(TOURNAMENT_ID));

    expect(() => (record.tournamentName = 'written')).toThrow(/read-only engine state/);
    expect(() => delete record.tournamentName).toThrow(/read-only engine state/);
    expect(() => (record.events[0].eventName = 'written')).toThrow(/read-only engine state/);
    expect(() => record.participants.push({ participantId: 'new' })).toThrow(/read-only engine state/);
    expect(() => record.participants.sort()).toThrow(/read-only engine state/);
    expect(() => Object.defineProperty(record, 'added', { value: 1 })).toThrow(/read-only engine state/);
    expect(() => Object.setPrototypeOf(record, null)).toThrow(/read-only engine state/);

    expect(getTournamentRecord(TOURNAMENT_ID)).toEqual(before);
  });

  it('getState({ readOnly: true }) is guarded too', () => {
    const { tournamentRecords } = syncEngine.getState({ readOnly: true });
    expect(() => ((tournamentRecords as any)[TOURNAMENT_ID].tournamentName = 'written')).toThrow(
      /read-only engine state/,
    );
  });

  it('makeDeepCopy of a guarded record gives a plain copy that can be written', () => {
    const record = syncEngine.getTournament({ readOnly: true }).tournamentRecord;
    const copy: any = makeDeepCopy(record);
    copy.tournamentName = 'mine';
    expect(copy.tournamentName).toBe('mine');
    expect(getTournamentRecord(TOURNAMENT_ID)?.tournamentName).not.toBe('mine');
  });

  it('the engine itself still writes: a mutation after a guarded read succeeds', () => {
    syncEngine.getTournament({ readOnly: true });
    let result: any = syncEngine.setTournamentName({ tournamentName: 'Engine wrote' });
    expect(result.success).toBe(true);
    expect(syncEngine.getTournament({ readOnly: true }).tournamentRecord.tournamentName).toBe('Engine wrote');
  });
});

describe('without the guard, a readOnly read is the raw record', () => {
  it('is not wrapped, so it costs nothing to read', () => {
    const record = syncEngine.getTournament({ readOnly: true }).tournamentRecord;
    expect(record).toBe(getTournamentRecord(TOURNAMENT_ID));
  });
});

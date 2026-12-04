import * as asyncState from '../../../examples/asyncEngine/asyncGlobalState';
import asyncGlobalState from '../../../examples/asyncEngine/asyncGlobalState';
import * as syncState from '@Global/state/syncGlobalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

const t = (tournamentId: string) => ({ tournamentId }) as any;

// The active tournament id must name a loaded record: it is the sole loaded id, a loaded id the caller chose, or
// undefined. A removed or replaced record never stays active.
const providers = [
  { name: 'syncGlobalState', state: syncState, run: (fn: () => void) => fn() },
  { name: 'asyncGlobalState', state: asyncState, run: (fn: () => void) => asyncGlobalState.runWithInstanceState(fn) },
];

describe.each(providers)('$name active tournament id', ({ state, run }) => {
  it('removing the active record of three clears the active id', () =>
    run(() => {
      state.setTournamentRecords({ A: t('A'), B: t('B'), C: t('C') });
      expect(state.setTournamentId('A')).toMatchObject({ success: true });
      expect(state.removeTournamentRecord('A')).toMatchObject({ success: true });
      expect(state.getTournamentRecord('A')).toBeUndefined();
      expect(state.getTournamentId()).toBeUndefined();
    }));

  it('removing an inactive record keeps the active id', () =>
    run(() => {
      state.setTournamentRecords({ A: t('A'), B: t('B'), C: t('C') });
      state.setTournamentId('A');
      state.removeTournamentRecord('B');
      expect(state.getTournamentId()).toBe('A');
    }));

  it('removing the active record of two makes the remaining record active', () =>
    run(() => {
      state.setTournamentRecords({ A: t('A'), B: t('B') });
      state.setTournamentId('A');
      state.removeTournamentRecord('A');
      expect(state.getTournamentId()).toBe('B');
    }));

  it('setTournamentRecords without the active id clears it', () =>
    run(() => {
      state.setTournamentRecords({ A: t('A'), B: t('B') });
      state.setTournamentId('A');
      state.setTournamentRecords({ B: t('B'), C: t('C') });
      expect(state.getTournamentId()).toBeUndefined();
    }));

  it('setTournamentRecords that still holds the active id keeps it', () =>
    run(() => {
      state.setTournamentRecords({ A: t('A'), B: t('B') });
      state.setTournamentId('A');
      state.setTournamentRecords({ A: t('A'), C: t('C') });
      expect(state.getTournamentId()).toBe('A');
    }));
});

it('engine.removeTournamentRecord of the active record leaves no active id while two remain', () => {
  const records = [1, 2, 3].map(() => mocksEngine.generateTournamentRecord().tournamentRecord);
  const [a, b] = records.map((record) => record.tournamentId);
  tournamentEngine.setState(records);
  expect(tournamentEngine.setTournamentId(a).success).toBe(true);
  expect(tournamentEngine.removeTournamentRecord(a).success).toBe(true);
  expect(tournamentEngine.getTournamentId()).toBeUndefined();
  expect(Object.keys(tournamentEngine.getState().tournamentRecords)).not.toContain(a);

  expect(tournamentEngine.removeTournamentRecord(b).success).toBe(true);
  expect(tournamentEngine.getTournamentId()).toBe(records[2].tournamentId);
});

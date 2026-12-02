import { getFactoryBackend, setFactoryBackend } from '@Global/state/factoryBackend';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { ScoringEngine } from '@Scoring/engine/ScoringEngine';
import { createBackendHarness } from './backendHarness';
import { routeScoringEngine } from './scoringBackend';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {
  BACKEND_PROTOCOL_VERSION,
  PROTOCOL_VERSION_MISMATCH,
  PROTOCOL_VERSION_MISSING,
  readHandshake,
} from './backendProtocol';

// constants
import { INVALID_TIME_ZONE } from '@Constants/errorConditionConstants';

// types
import type { BackendMode } from './backendHarness';

/**
 * The second-backend protocol against its executable fixture, referenceBackend/referenceBackend.mjs: a conforming
 * process in both modes, and each way a backend can break the protocol's version agreement or the engine's answers.
 * Each variant is the reference under environment knobs, behind a wrapper executable.
 */
const REFERENCE = path.join(__dirname, 'referenceBackend', 'referenceBackend.mjs');
const directory = fs.mkdtempSync(path.join(tmpdir(), 'reference-backend-'));
afterAll(() => fs.rmSync(directory, { recursive: true, force: true }));

let wrappers = 0;
function variant(knobs: Record<string, string> = {}) {
  const file = path.join(directory, `backend-${++wrappers}.sh`);
  const exports = Object.entries(knobs).map(([key, value]) => `export ${key}='${value}'`);
  fs.writeFileSync(file, ['#!/bin/sh', ...exports, `exec '${process.execPath}' '${REFERENCE}' "$@"`, ''].join('\n'));
  fs.chmodSync(file, 0o755);
  return file;
}

const previous = getFactoryBackend();
let close: (() => void) | undefined;
afterEach(() => {
  setFactoryBackend(previous);
  close?.();
  close = undefined;
});

function install(mode: BackendMode, command = variant()) {
  const harness = createBackendHarness({ mode, command });
  harness.setCurrentFile('reference');
  close = harness.close;
  setFactoryBackend(harness.backend);
  return harness;
}

function loadTournament() {
  tournamentEngine.reset();
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ tournamentName: 'Before' });
  tournamentEngine.setState(tournamentRecord);
  return tournamentRecord.tournamentId;
}
const stored = () => tournamentEngine.getTournament().tournamentRecord;
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error: any) {
    return error.code ?? error.message;
  }
  return 'no error';
};

describe('the handshake', () => {
  it('reads the methods and the scoring methods of a backend that states this protocol version', () => {
    expect(readHandshake(variant())).toEqual({
      methods: ['setTournamentName', 'setTournamentLocalTimeZone'],
      scoringMethods: [],
    });
  });

  it.each([
    ['an unversioned array of names (the pre-8.0.0 handshake)', 'array', PROTOCOL_VERSION_MISSING],
    ['an object without protocolVersion', 'absent', PROTOCOL_VERSION_MISSING],
    ['another version', String(BACKEND_PROTOCOL_VERSION + 1), PROTOCOL_VERSION_MISMATCH],
  ])('refuses %s, and installs nothing', (_, advertised, code) => {
    const command = variant({ REFERENCE_BACKEND_ADVERTISE: advertised });
    expect(codeOf(() => readHandshake(command))).toEqual(code);
    for (const mode of ['external', 'differential'] as const)
      expect(codeOf(() => createBackendHarness({ mode, command }))).toEqual(code);
    expect(getFactoryBackend()).toBe(previous);
  });
});

describe('a request in another version is refused before its records are read', () => {
  const request = { method: 'setTournamentName', params: { tournamentName: 'After' }, activeTournamentId: 't' };
  const records = [{ tournamentId: 't', tournamentName: 'Before' }];
  const ask = (call: object) =>
    JSON.parse(
      execFileSync(variant(), {
        input: JSON.stringify(call),
        encoding: 'utf8',
        timeout: 60_000,
        killSignal: 'SIGKILL',
      }),
    );

  it('answers a request in its own version', () => {
    expect(ask({ protocolVersion: BACKEND_PROTOCOL_VERSION, ...request, records })).toEqual({
      protocolVersion: BACKEND_PROTOCOL_VERSION,
      result: { success: true },
      records: [{ tournamentId: 't', tournamentName: 'After' }],
    });
  });

  it.each([
    ['states no version', {}, PROTOCOL_VERSION_MISSING],
    ['states another', { protocolVersion: BACKEND_PROTOCOL_VERSION + 1 }, PROTOCOL_VERSION_MISMATCH],
  ])('refuses a request that %s, returning no records', (_, version, code) => {
    const answer = ask({ ...version, ...request, records });
    expect(answer).toEqual({ protocolVersion: BACKEND_PROTOCOL_VERSION, failure: expect.any(String), code });
  });
});

describe.each(['external', 'differential'] as const)('%s: a version disagreement on a call', (mode) => {
  it.each([
    [
      'the backend refuses the request',
      { REFERENCE_BACKEND_ACCEPT: String(BACKEND_PROTOCOL_VERSION + 1) },
      PROTOCOL_VERSION_MISMATCH,
    ],
    ['the answer states no version', { REFERENCE_BACKEND_ANSWER: 'absent' }, PROTOCOL_VERSION_MISSING],
    [
      'the answer states another',
      { REFERENCE_BACKEND_ANSWER: String(BACKEND_PROTOCOL_VERSION + 1) },
      PROTOCOL_VERSION_MISMATCH,
    ],
  ])('when %s, throws and runs nothing here instead', (_, knobs, code) => {
    // the handshake agrees; only the call disagrees
    const harness = install(mode, variant(knobs));
    loadTournament();
    const before = structuredClone(stored());
    expect(codeOf(() => tournamentEngine.setTournamentName({ tournamentName: 'After' }))).toEqual(code);
    // not adopted from the backend and not run locally: the record is as it was, stamp and all
    expect(stored()).toEqual(before);
    expect(harness.routed.reference ?? {}).toEqual({});
  });
});

describe('external: the backend answer stands', () => {
  it('routes a listed method and stores the records it returns', () => {
    const harness = install('external');
    const tournamentId = loadTournament();
    expect(tournamentEngine.setTournamentName({ tournamentName: 'After' })).toEqual({ success: true });
    expect(stored()).toMatchObject({ tournamentId, tournamentName: 'After' });
    expect(harness.routed.reference).toEqual({ setTournamentName: 1 });
  });

  it("stores the backend's record, not this engine's: a divergent answer is what the record holds", () => {
    install('external', variant({ REFERENCE_BACKEND_DIVERGE: 'setTournamentName' }));
    loadTournament();
    tournamentEngine.setTournamentName({ tournamentName: 'After' });
    expect(stored().tournamentName).toEqual('After (diverged)');
  });

  it('runs a method the backend does not list on this engine, uncounted', () => {
    const harness = install('external');
    loadTournament();
    expect(tournamentEngine.setTournamentNotes({ notes: 'Local' })).toEqual({ success: true });
    expect(stored().notes).toEqual('Local');
    expect(harness.routed.reference ?? {}).toEqual({});
  });

  it('runs a call the backend declines on this engine, counted as declined', () => {
    const harness = install('external');
    loadTournament();
    // a param the reference does not read: it declines rather than guess
    const params = { tournamentName: 'After', sponsorName: 'Unread' };
    const result = tournamentEngine.setTournamentName(params as any);
    expect(result).toEqual({ success: true });
    expect(stored().tournamentName).toEqual('After');
    expect(harness.routed.reference).toEqual({ 'setTournamentName (declined)': 1 });
  });

  it("returns the backend's refusal as this engine's error, and leaves the record unchanged", () => {
    const harness = install('external');
    loadTournament();
    const before = structuredClone(stored());
    const result: any = tournamentEngine.setTournamentLocalTimeZone({ localTimeZone: 'Not/AZone' });
    expect(result.error).toBe(INVALID_TIME_ZONE);
    expect(stored()).toEqual(before);
    expect(harness.routed.reference).toEqual({ setTournamentLocalTimeZone: 1 });
  });
});

describe('differential: both run, and any difference fails', () => {
  it('agrees with a conforming backend on writes, an unrouted method and a refusal', () => {
    const harness = install('differential');
    loadTournament();
    expect(tournamentEngine.setTournamentName({ tournamentName: 'After' })).toEqual({ success: true });
    expect(tournamentEngine.setTournamentLocalTimeZone({ localTimeZone: 'Europe/Paris' })).toEqual({ success: true });
    expect((tournamentEngine.setTournamentLocalTimeZone({ localTimeZone: 'Not/AZone' }) as any).error).toBe(
      INVALID_TIME_ZONE,
    );
    expect(tournamentEngine.setTournamentNotes({ notes: 'Local' })).toEqual({ success: true });
    expect(stored()).toMatchObject({ tournamentName: 'After', localTimeZone: 'Europe/Paris', notes: 'Local' });
    expect(harness.routed.reference).toEqual({ setTournamentName: 1, setTournamentLocalTimeZone: 2 });
  });

  it('catches a backend that writes a different record, and saves the call to replay', () => {
    const command = variant({ REFERENCE_BACKEND_DIVERGE: 'setTournamentName' });
    install('differential', command);
    const tournamentId = loadTournament();
    let message = '';
    try {
      tournamentEngine.setTournamentName({ tournamentName: 'After' });
    } catch (error: any) {
      message = error.message;
    }
    expect(message).toContain('setTournamentName: the second implementation disagrees');
    expect(message).toContain(`records: ${tournamentId} differs at /tournamentName ("After" vs "After (diverged)")`);

    // the saved call is a versioned request: replayed by hand, the backend answers it the same way
    const file = message.match(/\(the call: (.+?)\)/)?.[1] ?? '';
    const call = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(call).toMatchObject({ protocolVersion: BACKEND_PROTOCOL_VERSION, method: 'setTournamentName' });
    const replayed = JSON.parse(
      execFileSync(command, { input: fs.readFileSync(file), encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' }),
    );
    expect(replayed.records[0].tournamentName).toEqual('After (diverged)');
    fs.rmSync(file, { force: true });
  });

  it('catches a backend that accepts what this engine refuses', () => {
    install('differential', variant({ REFERENCE_BACKEND_DIVERGE: 'setTournamentLocalTimeZone' }));
    loadTournament();
    expect(() => tournamentEngine.setTournamentLocalTimeZone({ localTimeZone: 'Not/AZone' })).toThrow(
      'result: this engine error ERR_INVALID_TIME_ZONE, the second success',
    );
  });
});

describe('a scoring-session call', () => {
  it('carries the protocol version, and an answer in no version throws', () => {
    const requests: any[] = [];
    const restore = routeScoringEngine({
      bridge: { call: (request: unknown) => (requests.push(request), { result: {} }) },
      methods: ['addPoint'],
      counted: () => undefined,
    });
    try {
      const engine = new ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' });
      expect(codeOf(() => engine.addPoint({ winner: 0 }))).toEqual(PROTOCOL_VERSION_MISSING);
      expect(requests).toEqual([
        expect.objectContaining({ protocolVersion: BACKEND_PROTOCOL_VERSION, method: 'addPoint' }),
      ]);
    } finally {
      restore();
    }
    // restored: the class runs on its own again
    expect(() => new ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' }).addPoint({ winner: 0 })).not.toThrow();
  });

  it.each([
    ['states no version', {}, PROTOCOL_VERSION_MISSING],
    ['states another', { protocolVersion: BACKEND_PROTOCOL_VERSION + 1 }, PROTOCOL_VERSION_MISMATCH],
    [
      'is a refusal',
      { protocolVersion: BACKEND_PROTOCOL_VERSION, failure: 'refused', code: PROTOCOL_VERSION_MISMATCH },
      PROTOCOL_VERSION_MISMATCH,
    ],
  ])('refuses an answer that %s before the instance runs the call, leaving its state untouched', (_, answer, code) => {
    // points scored before routing: the state a refused call must leave exactly as it was
    const engine = new ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' });
    for (const winner of [0, 1, 0] as const) engine.addPoint({ winner });
    const before = structuredClone(engine.getState());
    const asked: string[] = [];
    const restore = routeScoringEngine({
      bridge: { call: (request: any) => (asked.push(request.method), answer) },
      methods: ['addPoint', 'undo'],
      counted: () => undefined,
    });
    try {
      // each checked on its own: an undo run after a point would put the state back and hide both
      expect(codeOf(() => engine.addPoint({ winner: 1 }))).toEqual(code);
      expect(engine.getState()).toEqual(before);
      expect(codeOf(() => engine.undo())).toEqual(code);
      expect(engine.getState()).toEqual(before);
    } finally {
      restore();
    }
    expect(asked).toEqual(['addPoint', 'undo']);
    expect(engine.getState()).toEqual(before);
  });
});

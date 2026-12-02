#!/usr/bin/env node
/**
 * The reference second backend (documentation/docs/testing/second-backend.md): a conforming executable, written
 * independently of the engine, that implements two tournament methods over plain JSON records. It is the protocol's
 * executable fixture: the harness's own tests run it in external and differential mode (referenceBackend.test.ts), and
 * the guide's examples are what it reads and writes.
 *
 *   referenceBackend.mjs --methods   the handshake: { protocolVersion, methods, scoringMethods }
 *   referenceBackend.mjs --serve     one request per line on stdin, one answer per line on stdout
 *   referenceBackend.mjs < call.json one request, one answer (a saved call, replayed by hand)
 *
 * The protocol's version is read from the file the harness reads (../backendProtocol.json). A request that states no
 * version, or another one, is refused before its records are read: `{ protocolVersion, failure, code }`.
 *
 * Test knobs, from the environment, each defaulting to conforming behaviour:
 *   REFERENCE_BACKEND_ADVERTISE  the version --methods states: a JSON number, `absent`, or `array` (the unversioned
 *                                array of names a pre-8.0.0 backend printed)
 *   REFERENCE_BACKEND_ACCEPT     the version a request must state
 *   REFERENCE_BACKEND_ANSWER     the version each answer states: a JSON number or `absent`
 *   REFERENCE_BACKEND_DIVERGE    a method to answer wrongly: setTournamentName appends to the name it writes, and
 *                                setTournamentLocalTimeZone accepts a zone the engine refuses
 */
import { readFileSync } from 'node:fs';
import readline from 'node:readline';
import process from 'node:process';
import { URL } from 'node:url';

const protocol = JSON.parse(readFileSync(new URL('../backendProtocol.json', import.meta.url), 'utf8'));
const VERSION = protocol.protocolVersion;

const knob = (name) => {
  const value = process.env[name];
  if (value === undefined) return VERSION;
  if (value === 'absent' || value === 'array') return value;
  return JSON.parse(value);
};
const ADVERTISED = knob('REFERENCE_BACKEND_ADVERTISE');
const ACCEPTED = knob('REFERENCE_BACKEND_ACCEPT');
const ANSWERED = knob('REFERENCE_BACKEND_ANSWER');
const DIVERGE = process.env.REFERENCE_BACKEND_DIVERGE ?? '';

const MISSING_TOURNAMENT = { code: 'ERR_MISSING_TOURNAMENT' };
const INVALID_TIME_ZONE = { code: 'ERR_INVALID_TIME_ZONE' };

/** each method: the params it reads, and what it does to the active record */
const METHODS = {
  setTournamentName: {
    params: ['tournamentName', 'promotionalName', 'formalName'],
    run(record, { tournamentName, promotionalName, formalName }) {
      if (tournamentName && tournamentName !== record.tournamentName)
        record.tournamentName = DIVERGE === 'setTournamentName' ? `${tournamentName} (diverged)` : tournamentName;
      if (promotionalName && promotionalName !== record.promotionalName) record.promotionalName = promotionalName;
      if (formalName && formalName !== record.formalName) record.formalName = formalName;
      if (record.promotionalName === record.tournamentName) delete record.promotionalName;
      if (record.formalName === record.tournamentName) delete record.formalName;
      return { success: true };
    },
  },
  setTournamentLocalTimeZone: {
    params: ['localTimeZone'],
    run(record, { localTimeZone }) {
      const zone = typeof localTimeZone === 'string' ? localTimeZone.trim() : '';
      if (zone && DIVERGE !== 'setTournamentLocalTimeZone') {
        try {
          new Intl.DateTimeFormat(undefined, { timeZone: zone });
        } catch {
          return { error: INVALID_TIME_ZONE };
        }
      }
      if (zone) record.localTimeZone = zone;
      else delete record.localTimeZone;
      return { success: true };
    },
  },
};

const stamped = (answer) => (ANSWERED === 'absent' ? answer : { protocolVersion: ANSWERED, ...answer });

function refusal(request) {
  const stated = request?.protocolVersion;
  if (stated === undefined || stated === null)
    return {
      failure: `the request states no protocolVersion (this backend speaks ${ACCEPTED})`,
      code: protocol.codes.missing,
    };
  if (stated !== ACCEPTED)
    return {
      failure: `the request states protocolVersion ${JSON.stringify(stated)}; this backend speaks ${ACCEPTED}`,
      code: protocol.codes.mismatch,
    };
  return undefined;
}

function answer(request) {
  const seq = request?.seq;
  // refused before anything else in the request is read
  const refused = refusal(request);
  if (refused) return stamped({ seq, ...refused });

  const method = METHODS[request.method];
  if (!method) return stamped({ seq, failure: `${request.method} is not a method this backend lists` });
  const unknown = Object.keys(request.params ?? {}).filter(
    (key) => key !== 'tournamentId' && !method.params.includes(key),
  );
  if (unknown.length) return stamped({ seq, declined: `reads no ${unknown.join(', ')}` });

  const records = request.records ?? [];
  const tournamentId = request.params?.tournamentId ?? request.activeTournamentId;
  const record = records.find((candidate) => candidate.tournamentId === tournamentId);
  const result = record ? method.run(record, request.params ?? {}) : { error: MISSING_TOURNAMENT };
  return stamped({ seq, result, records });
}

const flag = process.argv[2];
if (flag === '--methods') {
  const methods = Object.keys(METHODS);
  const handshake =
    ADVERTISED === 'array'
      ? methods
      : { ...(ADVERTISED === 'absent' ? {} : { protocolVersion: ADVERTISED }), methods, scoringMethods: [] };
  process.stdout.write(JSON.stringify(handshake) + '\n');
} else if (flag === '--serve') {
  readline
    .createInterface({ input: process.stdin })
    .on('line', (line) => process.stdout.write(JSON.stringify(answer(JSON.parse(line))) + '\n'));
} else if (flag === undefined) {
  process.stdout.write(JSON.stringify(answer(JSON.parse(readFileSync(0, 'utf8')))) + '\n');
}

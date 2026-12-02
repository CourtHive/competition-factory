import { getTournamentId, getTournamentRecords, hasTopic, setTournamentId } from '@Global/state/globalState';
import { errorConditionConstants } from '@Constants/errorConditionConstants';
import { checkAnswer, readHandshake, versioned } from './backendProtocol';
import { canonicalHash, canonicalObject } from './corpus/hash';
import { NATIVE } from '@Constants/schemaWriteModeConstants';
import { randomSource, setRandomSource } from '@Tools/prng';
import { topicConstants } from '@Constants/topicConstants';
import { adoptBackendRecords } from './backendRecords';
import { createBackendBridge } from './backendBridge';
import { differingPaths } from './backendDiff';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// types
import type { FactoryBackend, FactoryBackendCall } from '@Global/state/factoryBackend';
import type { SeededRandom } from '@Tools/prng';

export const BACKEND_MODES = ['external', 'differential'] as const;
export type BackendMode = (typeof BACKEND_MODES)[number];

/** the calls a harness routed, per test file and method */
export type RoutedCounts = { [file: string]: { [method: string]: number } };

/**
 * A second implementation of the engine's methods (documentation/docs/testing/second-backend.md), as the test
 * harness drives it: `command` names an executable that answers one engine call (its methods with `--methods`, a call
 * as one JSON line on `--serve`), and every call to a method it lists is routed to it:
 *
 * - `external`: its answer is the call's answer, and the records it returns are the engine's state;
 * - `differential`: the engine runs the call too, and its answer stands; a different result (success or the error's
 *   code) or a different record (canonical hash, version stamps aside) throws, naming both.
 *
 * The handshake and every answer are checked against the protocol's version (backendProtocol.ts) before anything in
 * them is used, and a refused one throws: a call is never quietly run on this engine instead. The executable may
 * decline a call it does not implement with the params given (`{ declined: reason }`): this engine then runs it, and
 * the counts record it as declined, not as routed.
 */
export function createBackendHarness({ mode, command }: { mode: BackendMode; command: string }) {
  if (!BACKEND_MODES.includes(mode))
    throw new Error(`FACTORY_BACKEND=${mode} is not one of ${BACKEND_MODES.join(', ')}`);

  const { methods, scoringMethods } = readHandshake(command);
  const methodSet = new Set(methods);
  const errorsByCode = new Map<string, unknown>(
    Object.values(errorConditionConstants)
      .filter((value: any) => typeof value?.code === 'string')
      .map((value: any) => [value.code, value]),
  );
  const bridge = createBackendBridge(command);
  const routed: RoutedCounts = {};
  let lastRequest = '';
  let currentFile = '';

  const backend: FactoryBackend = {
    name: mode,
    implements: (methodName) => methodSet.has(methodName),
    invoke: (call) => (mode === 'external' ? external(call) : differential(call)),
  };

  const counts = () => (routed[currentFile] ??= {});

  /** the call as the second implementation reads it: plain data, the records in state, the instant and the stream */
  function ask({ methodName, params, timeStamp }: FactoryBackendCall) {
    const source = randomSource() as SeededRandom;
    const request = versioned({
      method: methodName,
      params: callParams(params),
      records: Object.values(getTournamentRecords() ?? {}),
      activeTournamentId: getTournamentId(),
      clock: new Date(timeStamp).toISOString(),
      seed: typeof source.state === 'function' ? source.state() : undefined,
      // a method announces to a subscribed topic instead of writing (an audit, for one)
      topics: Object.values(topicConstants).filter((topic) => hasTopic(topic)),
      // how the engine writes a schedule attribute; native is the only write mode from 8.0.0
      writeMode: NATIVE,
    });
    // saved as sent: the request holds the live records, which a differential run then changes on this engine
    lastRequest = JSON.stringify(request);
    // checked before it is counted or read: a refused answer throws, and the call is not run here instead
    const answer = checkAnswer(bridge.call(request), `${command} (${methodName})`);
    const tally = counts();
    if (answer.declined) {
      // the second implementation does not answer this call with these params: this engine runs it
      tally[`${methodName} (declined)`] = (tally[`${methodName} (declined)`] ?? 0) + 1;
    } else {
      tally[methodName] = (tally[methodName] ?? 0) + 1;
    }
    return answer as { result: any; records: any[]; seed?: number; declined?: string };
  }

  function hashOf(list: any[]) {
    return list.map((record) => `${record.tournamentId}:${canonicalHash(record)}`).sort((a, b) => a.localeCompare(b));
  }

  /** an error as this engine returns it: the constant its code names, else as given */
  function asEngineResult(result: any) {
    const code = result?.error?.code;
    return code && errorsByCode.has(code) ? { ...result, error: errorsByCode.get(code) } : result;
  }

  function external(call: FactoryBackendCall) {
    const activeTournamentId = getTournamentId();
    const answer = ask(call);
    if (answer.declined) return call.runLocal();
    // the engine stamps the records a method changed (getMutationStatus): tell it which
    adoptBackendRecords(answer.records);
    if (activeTournamentId) setTournamentId(activeTournamentId);
    if (answer.seed !== undefined) setRandomSource(answer.seed);
    return asEngineResult(answer.result);
  }

  function differential(call: FactoryBackendCall) {
    const answer = ask(call);
    if (answer.declined) return call.runLocal();
    const local = call.runLocal();
    const records: any[] = Object.values(getTournamentRecords() ?? {});
    const kind = (result: any) => (result?.error ? `error ${result.error.code ?? result.error}` : 'success');
    const disagreements: string[] = [];
    if (kind(answer.result) !== kind(local))
      disagreements.push(`result: this engine ${kind(local)}, the second ${kind(answer.result)}`);
    const [ours, theirs] = [hashOf(records), hashOf(answer.records)];
    if (JSON.stringify(ours) !== JSON.stringify(theirs)) {
      const theirsById = new Map(answer.records.map((record) => [record.tournamentId, record]));
      for (const record of records) {
        const paths = differingPaths(canonicalObject(record), canonicalObject(theirsById.get(record.tournamentId)));
        disagreements.push(
          `records: ${record.tournamentId} differs at ${paths.join('; ') || 'no path (record missing)'}`,
        );
      }
    }
    if (disagreements.length) {
      // the call as sent, to replay by hand: <command> < file
      const file = path.join(tmpdir(), `backend-call-${process.pid}-${Date.now()}.json`);
      fs.writeFileSync(file, lastRequest + '\n');
      throw new Error(
        `${call.methodName}: the second implementation disagrees (the call: ${file})\n  ${disagreements.join('\n  ')}`,
      );
    }
    return local;
  }

  return {
    backend,
    bridge,
    routed,
    scoringMethods,
    /** the test file the counts that follow belong to */
    setCurrentFile(file: string) {
      currentFile = file;
    },
    /** one more call counted for the current file (a routed scoring call, an exclusion) */
    count(key: string) {
      const tally = counts();
      tally[key] = (tally[key] ?? 0) + 1;
    },
    close() {
      bridge.close();
    },
  };
}

/** the params as the caller gave them: without the records and the active tournament the engine adds (the call
 * carries those itself) and without functions, which no other process can read */
function callParams(params: { [key: string]: unknown } | undefined) {
  const added = new Set(['activeTournamentId', 'tournamentRecord', 'tournamentRecords']);
  return Object.fromEntries(
    Object.entries(params ?? {}).filter(([key, value]) => !added.has(key) && typeof value !== 'function'),
  );
}

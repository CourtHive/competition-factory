import { execFileSync } from 'node:child_process';
import protocol from './backendProtocol.json';

/**
 * The second-backend protocol's version (documentation/docs/testing/second-backend.md). One number, read from
 * backendProtocol.json by this harness and by the reference backend alike, so the two cannot drift apart:
 *
 * - `<command> --methods` answers `{ protocolVersion, methods, scoringMethods? }`;
 * - every request the harness sends, tournament call or scoring-session call, carries `protocolVersion`;
 * - every answer carries it back.
 *
 * Either side refuses a version that is absent or not its own before it reads a record: the harness at the handshake
 * and on each answer, by throwing, never by running the call on this engine instead; a backend by answering
 * `{ protocolVersion, failure, code }` and touching nothing.
 */
export const BACKEND_PROTOCOL_VERSION: number = protocol.protocolVersion;
export const PROTOCOL_VERSION_MISSING: string = protocol.codes.missing;
export const PROTOCOL_VERSION_MISMATCH: string = protocol.codes.mismatch;

export type BackendHandshake = { methods: string[]; scoringMethods: string[] };

/** the error a refused version raises: its code first, so a run names which agreement failed */
export class BackendProtocolError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

/** why `value` is not this protocol's version, or undefined when it is */
export function versionRefusal(value: unknown, where: string): BackendProtocolError | undefined {
  if (value === undefined || value === null)
    return new BackendProtocolError(
      PROTOCOL_VERSION_MISSING,
      `${where} states no protocolVersion (this harness speaks ${BACKEND_PROTOCOL_VERSION})`,
    );
  if (value !== BACKEND_PROTOCOL_VERSION)
    return new BackendProtocolError(
      PROTOCOL_VERSION_MISMATCH,
      `${where} states protocolVersion ${JSON.stringify(value)}; this harness speaks ${BACKEND_PROTOCOL_VERSION}`,
    );
  return undefined;
}

/** the handshake: what `<command> --methods` lists, refused unless it states this protocol's version */
export function readHandshake(command: string): BackendHandshake {
  const text = execFileSync(command, ['--methods'], { encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' });
  return parseHandshake(JSON.parse(text), `${command} --methods`);
}

export function parseHandshake(answer: any, where: string): BackendHandshake {
  // an unversioned array is the pre-8.0.0 handshake: it states no version, so it is refused as one that is missing
  const refusal = versionRefusal(Array.isArray(answer) ? undefined : answer?.protocolVersion, where);
  if (refusal) throw refusal;
  const names = (value: unknown, field: string) => {
    if (value === undefined && field === 'scoringMethods') return [];
    if (!Array.isArray(value) || value.some((name) => typeof name !== 'string'))
      throw new Error(`${where}: ${field} is not an array of method names`);
    return value as string[];
  };
  return { methods: names(answer.methods, 'methods'), scoringMethods: names(answer.scoringMethods, 'scoringMethods') };
}

/** a request as sent: the protocol's version first */
export function versioned<T extends object>(request: T): T & { protocolVersion: number } {
  return { protocolVersion: BACKEND_PROTOCOL_VERSION, ...request };
}

/**
 * An answer as the harness reads it, checked before anything in it is used: a backend's refusal of the request
 * (`failure`) and an answer in another version both throw. Nothing here falls back to this engine.
 */
export function checkAnswer(answer: any, where: string) {
  if (answer?.failure) {
    const code = typeof answer.code === 'string' ? answer.code : 'ERR_BACKEND_FAILURE';
    throw new BackendProtocolError(code, `${where}: ${answer.failure}`);
  }
  const refusal = versionRefusal(answer?.protocolVersion, `the answer from ${where}`);
  if (refusal) throw refusal;
  return answer;
}

import { BACKEND_PROTOCOL_VERSION, PROTOCOL_VERSION_MISMATCH, PROTOCOL_VERSION_MISSING } from './backendProtocol';
import { getFactoryBackend, setFactoryBackend } from '@Global/state/factoryBackend';
import { ScoringEngine } from '@Scoring/engine/ScoringEngine';
import { createBackendHarness } from './backendHarness';
import { routeScoringEngine } from './scoringBackend';
import tournamentEngine from '@Engines/syncEngine';
import { execFileSync } from 'node:child_process';
import { afterEach, expect, it } from 'vitest';
import { REPO_ROOT } from './repoRoot';
import path from 'node:path';
import fs from 'node:fs';

/**
 * The testing guide's protocol examples (documentation/docs/testing/second-backend.md) are executable: each titled JSON
 * fence is what the reference backend prints, answers, or is sent by this harness. A change to the protocol that the
 * guide does not follow fails here.
 */
const GUIDE = path.join(REPO_ROOT, 'documentation/docs/testing/second-backend.md');
const REFERENCE = path.join(__dirname, 'referenceBackend', 'referenceBackend.mjs');
const markdown = fs.readFileSync(GUIDE, 'utf8');
const fences = new Map(
  [...markdown.matchAll(/^```json title="([^"]+)"\n([\s\S]*?)^```/gm)].map(([, title, body]) => [
    title,
    JSON.parse(body),
  ]),
);
const fence = (title: string) => {
  if (!fences.has(title)) throw new Error(`second-backend.md has no json fence titled "${title}"`);
  return fences.get(title);
};
const replay = (request: unknown) =>
  JSON.parse(
    execFileSync(REFERENCE, {
      input: JSON.stringify(request),
      encoding: 'utf8',
      timeout: 60_000,
      killSignal: 'SIGKILL',
    }),
  );

const previous = getFactoryBackend();
afterEach(() => setFactoryBackend(previous));

it('states the version and the refusal codes the protocol file holds', () => {
  expect(markdown).toContain(`The protocol has one version, a whole number: **${BACKEND_PROTOCOL_VERSION}**.`);
  expect(markdown).toContain(PROTOCOL_VERSION_MISSING);
  expect(markdown).toContain(PROTOCOL_VERSION_MISMATCH);
});

it('shows the handshake the reference backend prints', () => {
  expect(
    JSON.parse(execFileSync(REFERENCE, ['--methods'], { encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' })),
  ).toEqual(fence('--methods'));
});

it('shows a request and the answer the reference backend gives it', () => {
  expect(replay(fence('request'))).toEqual(fence('answer'));
});

it('shows a request without a version and the refusal the reference backend gives it', () => {
  expect(replay(fence('request without a version'))).toEqual(fence('refusal'));
});

it('shows the fields this harness sends on a call', () => {
  const harness = createBackendHarness({ mode: 'external', command: REFERENCE });
  const sent: any[] = [];
  const call = harness.bridge.call;
  harness.bridge.call = (request: any) => (sent.push(request), call(request));
  try {
    tournamentEngine.reset();
    tournamentEngine.setState({ tournamentId: 't1', tournamentName: 'Before' } as any);
    setFactoryBackend(harness.backend);
    tournamentEngine.setTournamentName({ tournamentName: 'After' });
  } finally {
    harness.close();
  }
  // the bridge adds seq
  expect(Object.keys(sent[0]).concat('seq').sort()).toEqual(Object.keys(fence('request')).sort());
  expect(sent[0].writeMode).toEqual(fence('request').writeMode);
});

it('shows the fields this harness sends on a scoring-session call', () => {
  const sent: any[] = [];
  const restore = routeScoringEngine({
    bridge: { call: (request: unknown) => (sent.push(request), { protocolVersion: BACKEND_PROTOCOL_VERSION }) },
    methods: ['addPoint'],
    counted: () => undefined,
  });
  try {
    new ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' }).addPoint({ winner: 0 });
  } catch {
    // the stub's answer is compared and differs; only the request is read here
  } finally {
    restore();
  }
  expect(Object.keys(sent[0]).concat('seq').sort()).toEqual(Object.keys(fence('scoring request')).sort());
  expect(fence('scoring request').protocolVersion).toEqual(BACKEND_PROTOCOL_VERSION);
});

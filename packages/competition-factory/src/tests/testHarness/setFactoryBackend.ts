import { afterAll, beforeAll, beforeEach, expect } from 'vitest';
import { setFactoryBackend } from '@Global/state/factoryBackend';
import { BACKEND_EXCLUSIONS } from './backendExclusions';
import { createBackendHarness } from './backendHarness';
import fs from 'node:fs';

// types
import type { BackendMode } from './backendHarness';

/**
 * Vitest setupFiles hook: the suite against a SECOND IMPLEMENTATION of the engine's methods (documentation/docs/testing/
 * second-backend.md). `FACTORY_BACKEND` is `external` or `differential` (backendHarness.ts) and
 * `FACTORY_BACKEND_COMMAND` names the executable. The handshake is read here, once per worker, and a backend that does
 * not state this harness's protocol version (backendProtocol.ts) fails the run before any test starts.
 *
 * The executable is started once per worker (`--serve`, backendBridge.ts) and answers every routed call. Unset, this
 * file does nothing. With `FACTORY_BACKEND_REPORT`, each worker appends per test file the calls it routed, by method,
 * so a run can show the second implementation was actually reached (a test that routed nothing tested only this
 * engine).
 */
const mode = process.env.FACTORY_BACKEND;
const command = process.env.FACTORY_BACKEND_COMMAND;

if (mode) {
  if (!command) throw new Error('FACTORY_BACKEND needs FACTORY_BACKEND_COMMAND, the executable that answers a call');
  const harness = createBackendHarness({ mode: mode as BackendMode, command });

  // the scoring engine class, per instance (scoringBackend.ts): compared only, so only under differential. Installed
  // once the test file has loaded, never at setup: importing the engine here would cache its modules before the test
  // file's own vi.mock calls are registered
  const scoringMethods = mode === 'differential' ? harness.scoringMethods : [];
  beforeAll(async () => {
    if (!scoringMethods.length) return;
    const { routeScoringEngine } = await import('./scoringBackend');
    routeScoringEngine({
      counted: (method) => harness.count(`scoring.${method}`),
      methods: scoringMethods,
      bridge: harness.bridge,
    });
  });

  beforeEach(() => {
    const currentFile = expect.getState().testPath ?? '';
    harness.setCurrentFile(currentFile);
    const excluded = BACKEND_EXCLUSIONS.find(({ file }) => currentFile.endsWith(file));
    if (excluded) (harness.routed[currentFile] ??= {})[`excluded: ${excluded.reason}`] = 1;
    setFactoryBackend(excluded ? undefined : harness.backend);
  });

  afterAll(() => {
    harness.close();
    const report = process.env.FACTORY_BACKEND_REPORT;
    if (!report) return;
    for (const [file, counts] of Object.entries(harness.routed))
      fs.appendFileSync(report, JSON.stringify({ file, routed: counts }) + '\n');
  });
}

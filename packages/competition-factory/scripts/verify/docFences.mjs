#!/usr/bin/env node

// Check every TypeScript fence (```ts / ```typescript) in the documentation against the built package.
//
// docExamples.mjs checks hand-picked fences for their results and docMockExamples.mjs runs every fence that generates
// a mock tournament; this gate takes every other TypeScript fence, so none goes unchecked. A fence the mock gate runs
// is left to it, since it also checks the generation's result.
//
// What a fence is decides how it is checked (kindOf in ../lib/docFences.mjs):
//   - code runs, on a shared setup, as a reader runs it in the middle of a session: a generated tournament (a singles
//     draw with a round played, a doubles draw, an AD_HOC draw with no rounds, a venue with courts) is loaded into
//     tournamentEngine and competitionEngine, and the ids and objects an example usually assumes are already named
//     (setupNames below). A fence that declares one of those names shadows it. It fails when it uses a name it neither
//     declares nor finds in the setup, throws, fails an expect(), or when an engine call, a governor call
//     (`eventGovernor.addEvent(...)`, `governors.eventGovernor...`) or a tools call (`tools.formats.validateTieFormat`)
//     in it returns an `error` (or a preview foresees a refusal) that the fence's text does not name
//     (`// result.error -> INVALID_VALUES`).
//   - a shape (`{ drawId: string; ... }`, a parameter or result object described by its types) must parse as the type
//     it describes, and a list of signatures (`init(record: any): void`) as an interface body.
//   - anything else does not parse, and fails.
//
// A function the reader's own application provides is declared in the fence (`declare function render(x: any): void;`)
// and stands in as a function that does nothing.
//
// A page whose examples build on a helper it shows once marks that fence `<!-- docs-fences:setup -->`: it runs, and
// then runs again ahead of every later fence on the page.
//
// A fence that is deliberately partial (a fragment, a design sketch, an API that no longer exists) is marked
// `<!-- docs-fences:partial — why -->` (in .mdx, `{/* docs-fences:partial — why */}`) on one of the two lines above
// it. There is no baseline: a fence passes or carries the marker and its reason, and the marker count is printed so a
// growing list is seen. --list prints every marked fence with its reason; --only=<path part> checks matching pages.
//
// --self-test runs deliberately broken fences through the same checks and fails unless they are caught.

import { PACKAGE_ROOT, REPO_ROOT } from '../lib/repoRoot.mjs';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { expect } from 'vitest';
import path from 'node:path';
import {
  CATALOGUE,
  PACKAGE,
  fencesOf,
  implicitScope,
  kindOf,
  rewriteImports,
  runFence,
  silenced,
  testHarness,
  transpile,
  typeKindOf,
  walkDocs,
} from '../lib/docFences.mjs';

const DOCS = path.join(REPO_ROOT, 'documentation', 'docs');
const SELF_TEST = process.argv.includes('--self-test');
const VERBOSE = process.argv.includes('--verbose');
const LIST = process.argv.includes('--list');
const ONLY = process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length);

const PARTIAL = 'docs-fences:partial';
const SETUP = 'docs-fences:setup';
const MOCK_IGNORE = 'doc-mock-examples:ignore';
const TYPE_WORD = /^needs outside code: (string|number|boolean|object|any|unknown|never|bigint|symbol) is not defined/;
// the docMockExamples.mjs selection: a fence it runs is not run twice
const MOCK_SELECT = /(?:mocksEngine|mocksGovernor)\s*\.\s*generateTournamentRecord\s*\(/;

const require = createRequire(path.join(PACKAGE_ROOT, 'package.json'));
const DIST = path.join(PACKAGE_ROOT, 'dist') + path.sep;
const ENTRY = path.join(DIST, 'tods-competition-factory.development.cjs.js');
// the catalogue package's build (verify:catalogue builds it): its named formats and organisation policies
const catalogue = require(path.join(PACKAGE_ROOT, '../competition-catalogue/dist/index.cjs'));
const TIMEOUT_MS = 20_000;

// A fresh instance of the package for every fence: its process-wide settings (a random source, a clock, a state
// provider, subscriptions) start at their defaults, whatever the fence before it set.
//
// Deleting a cache entry is not enough to let the old copy go: Node also lists every module it loads in its parent's
// `children`, and the parent here is `createRequire`'s module, which is not in `require.cache`. Left there, every copy
// stayed reachable (~1.6 MB a fence), and the whole site run in one process exhausted a 4 GB heap.
function freshPackage() {
  for (const key of Object.keys(require.cache)) {
    if (!key.startsWith(DIST)) continue;
    const parent = require.cache[key].parent;
    if (parent?.children) parent.children = parent.children.filter((child) => !child.id.startsWith(DIST));
    delete require.cache[key];
  }
  return require(ENTRY);
}

// The shared setup, generated once and loaded afresh (a deep copy) before every fence.
const { tournamentRecord: SETUP_RECORD, error: setupError } = freshPackage().mocksEngine.generateTournamentRecord({
  tournamentAttributes: { tournamentId: 'docs-tournament', tournamentName: 'Docs Open' },
  startDate: '2026-06-01',
  endDate: '2026-06-07',
  drawProfiles: [
    {
      eventId: 'docs-singles',
      drawId: 'docs-draw',
      drawSize: 16,
      eventName: 'Singles',
      outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-1 6-1', winningSide: 1 }],
    },
    { eventId: 'docs-doubles', drawId: 'docs-doubles-draw', drawSize: 8, eventType: 'DOUBLES', eventName: 'Doubles' },
    {
      eventId: 'docs-adhoc',
      drawId: 'docs-adhoc-draw',
      drawType: 'AD_HOC',
      drawSize: 16,
      roundsCount: 0,
      eventName: 'Ad hoc',
    },
  ],
  venueProfiles: [{ venueId: 'docs-venue', venueName: 'Docs Venue', courtsCount: 4 }],
  nonRandom: 1,
});
if (setupError) throw new Error(`[docs-fences] the shared setup did not generate: ${JSON.stringify(setupError)}`);

// The draw `drawId` names: the singles elimination draw, except on a page about AD_HOC draws, where it is the AD_HOC
// draw with no rounds yet.
const PAGE_DRAWS = [
  ['draw-types/drawmatic.md', 'docs-adhoc-draw'],
  ['draw-types/swiss.md', 'docs-adhoc-draw'],
];

// The names an example assumes, read from the setup once it is loaded.
function setupNames(factory, page) {
  const drawId = PAGE_DRAWS.find(([suffix]) => page.endsWith(suffix))?.[1] ?? 'docs-draw';
  const tournamentRecord = factory.tournamentEngine.getTournament().tournamentRecord;
  const { event, drawDefinition } = factory.tournamentEngine.getEvent({ drawId });
  const structure = drawDefinition.structures[0];
  const matchUps = factory.tournamentEngine.allTournamentMatchUps().matchUps;
  const drawMatchUps = matchUps.filter((m) => m.drawId === drawId);
  const matchUp = drawMatchUps.find((m) => m.readyToScore) ?? drawMatchUps[0];
  const participants = factory.tournamentEngine.getParticipants().participants;
  const participantIds = event.entries.map((entry) => entry.participantId);
  const venue = tournamentRecord.venues[0];
  return {
    tournamentRecord,
    tournamentId: tournamentRecord.tournamentId,
    event,
    eventId: event.eventId,
    drawDefinition,
    drawId: drawDefinition.drawId,
    structure,
    structureId: structure.structureId,
    matchUps,
    matchUp,
    matchUpId: matchUp?.matchUpId,
    participants,
    participantIds,
    participantId: participantIds[0],
    venue,
    venueId: venue.venueId,
    courtId: venue.courts[0].courtId,
    startDate: tournamentRecord.startDate,
    endDate: tournamentRecord.endDate,
  };
}

const ENGINES = ['tournamentEngine', 'competitionEngine', 'syncEngine', 'asyncEngine'];

// A bare `engine` is the engine the page is about: the ScoringEngine and the AvailabilityEngine pages use the name for
// their own class, every other page for tournamentEngine.
const PAGE_ENGINES = [
  ['scoring-engine/', (factory) => new factory.scoreGovernor.ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' })],
  [
    'availability-engine/',
    (factory) => {
      const engine = new factory.AvailabilityEngine();
      engine.init(factory.tournamentEngine.getTournament().tournamentRecord);
      return engine;
    },
  ],
];

// An engine whose methods record what they return, so an `error` the fence ignores is still seen. A method that
// returns the engine itself (chaining) returns the recording engine.
function recordingEngine(engine, results) {
  const recording = new Proxy(engine, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      return (...args) => {
        const result = value.apply(target, args);
        const settle = (settled) => {
          results.push({ method: key, result: settled });
          return settled === target ? recording : settled;
        };
        return typeof result?.then === 'function' ? result.then(settle) : settle(result);
      };
    },
  });
  return recording;
}

// The package's namespaces of plain functions a fence calls directly: each governor, `governors` (every governor under
// one name) and `tools`. Their calls are recorded as engine calls are, so an `error` a governor or a tool returns and
// the fence ignores is seen too.
const RECORDED_NAMESPACES = (factory) =>
  Object.keys(factory).filter(
    (name) => (/Governor$/.test(name) || name === 'governors' || name === 'tools') && isNamespace(factory[name]),
  );

const isNamespace = (value) =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

// A namespace whose functions record what they return, nested namespaces (`tools.formats`, `governors.eventGovernor`)
// included. A function is wrapped in a proxy rather than a closure, so a class it exports (`scoreGovernor.ScoringEngine`)
// is still constructed with `new`, and each property gives the same wrapper every time it is read.
function recordingNamespace(namespace, results, name) {
  const wrappers = new Map();
  const source = name.startsWith('tools') ? 'tools' : 'governor';
  const recordingFunction = (fn, method) =>
    new Proxy(fn, {
      apply(target, thisArg, args) {
        const result = Reflect.apply(target, thisArg === proxy ? namespace : thisArg, args);
        const settle = (settled) => {
          results.push({ method, result: settled, source });
          return settled;
        };
        return typeof result?.then === 'function' ? result.then(settle) : settle(result);
      },
    });
  const proxy = new Proxy(namespace, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof key !== 'string') return value;
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
      // a proxy must give a fixed property its own value
      if (descriptor && !descriptor.configurable && !descriptor.writable) return value;
      if (typeof value !== 'function' && !isNamespace(value)) return value;
      if (!wrappers.has(key)) {
        const path = `${name}.${key}`;
        wrappers.set(
          key,
          typeof value === 'function' ? recordingFunction(value, path) : recordingNamespace(value, results, path),
        );
      }
      return wrappers.get(key);
    },
  });
  return proxy;
}

// A fence that awaits what never settles fails rather than ending the run; the timer is what keeps the process alive.
async function settled(promise) {
  let timer;
  const expiry = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`did not settle in ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, expiry]);
  } finally {
    clearTimeout(timer);
  }
}

// A function the reader's application provides (a toast, a render) is declared in the fence, as TypeScript has it:
// `declare function showToast(message: string): void;`. The declaration is erased when the fence runs, so the gate
// stands in for it with a function that does nothing.
function readerFunctions(code) {
  const names = [...code.matchAll(/^\s*declare\s+function\s+(\w+)/gm)].map(([, name]) => name);
  return Object.fromEntries(names.map((name) => [name, () => undefined]));
}

// `setup` is the page's own setup fences, run first; the fence itself runs in a block of its own after them, so it may
// declare a name they declare too.
async function run(code, page = '', setup = []) {
  const pieces = [...setup, code].map(rewriteImports);
  const outside = pieces.flatMap((piece) => piece.outside);
  if (outside.length) return `imports from outside the package: ${[...new Set(outside)].join(', ')}`;
  const own = pieces.at(-1).code;
  const body = setup.length
    ? `${pieces
        .slice(0, -1)
        .map((piece) => piece.code)
        .join('\n')}\n{\n${own}\n}`
    : own;
  let js;
  try {
    js = transpile(body);
  } catch (error) {
    return `does not compile: ${error.message}`;
  }
  const factory = freshPackage();
  factory.tournamentEngine.setState(structuredClone(SETUP_RECORD));
  factory.competitionEngine.setState(structuredClone(SETUP_RECORD));
  const results = [];
  const engines = Object.fromEntries(ENGINES.map((name) => [name, recordingEngine(factory[name], results)]));
  const namespaces = Object.fromEntries(
    RECORDED_NAMESPACES(factory).map((name) => [name, recordingNamespace(factory[name], results, name)]),
  );
  const pending = [];
  const pkg = { ...factory, ...namespaces, ...engines };
  const scope = {
    ...implicitScope(factory, catalogue),
    ...setupNames(factory, page),
    ...readerFunctions([...setup, code].join('\n')),
    ...testHarness(pending, expect),
    ...namespaces,
    ...engines,
    ScoringEngine: factory.scoreGovernor.ScoringEngine,
    engine: PAGE_ENGINES.find(([prefix]) => page.includes(prefix))?.[1](factory) ?? engines.tournamentEngine,
    __import: (specifier) => {
      if (specifier === PACKAGE) return pkg;
      if (specifier === CATALOGUE) return catalogue;
      return require(specifier);
    },
  };
  const reason = await silenced(() => settled(runFence(js, scope, pending))).catch(
    (error) => `throws: ${error.message}`,
  );
  if (reason) return reason;
  // A fence that shows a refusal names it (`// result.error -> INVALID_VALUES`, `expect(result.error).toContain(...)`):
  // an error the fence's text names is documented, any other is the example failing.
  const text = [...setup, code].join('\n');
  const nameOf = (error) =>
    String(error.code ?? error.message ?? error)
      .replace(/^ERR_/, '')
      .match(/^\w+/)?.[0] ?? '';
  // a preview (dryRun, explain) reports the refusal it foresees as `reason`
  const refusalOf = (result) => result.error ?? (result.wouldSucceed === false ? result.reason : undefined);
  const unexpected = results
    .filter(({ result }) => result && typeof result === 'object' && refusalOf(result))
    .map(({ method, result, source = 'engine' }) => ({ method, source, error: nameOf(refusalOf(result)) }))
    .find(({ error }) => !error || !text.includes(error));
  if (unexpected) return `${unexpected.source} error: ${unexpected.error} from ${String(unexpected.method)}`;
  return undefined;
}

async function selfTest() {
  const cases = [
    ['a missing name', 'notDeclaredAnywhere.call();'],
    ['a throw', "throw new Error('broken');"],
    ['a failed expect', 'expect(1).toBe(2);'],
    ['an undocumented engine error', "tournamentEngine.getEvent({ drawId: 'no-such-draw' });"],
    [
      'an undocumented governor error',
      "eventGovernor.addEvent({ tournamentRecord, event: { eventType: 'NOT_AN_EVENT_TYPE' } });",
    ],
    ['an undocumented governor error under governors', 'governors.queryGovernor.getEvent({ tournamentRecord });'],
    [
      'an undocumented governor error, imported',
      "import { eventGovernor as eg } from 'competition-factory';\neg.addEvent({ tournamentRecord, event: { eventType: 'X' } });",
    ],
    ['an undocumented tools error', 'tools.formats.validateTieFormat({ tieFormat: {} });'],
    ['an undocumented nested tools error', 'tools.matchUps.getMatchUpType({});'],
    ['an import from outside', "import { x } from '@Fixtures/x';\nx();"],
    ['a fragment', 'tournamentEngine.addEvent({ ... });'],
    ['a shape that is not a type either', '{\n  drawId: string,\n  participantIds: [...],\n}'],
  ];
  const passing = [
    'const { drawDefinition: d } = tournamentEngine.getEvent({ drawId });\nexpect(d.drawId).toBe(drawId);',
    "import { tournamentEngine as te } from 'competition-factory';\nte.getParticipants({ participantFilters: { participantIds: [participantId] } });",
    "const result = tournamentEngine.getEvent({ drawId: 'no-such-draw' });\n// result.error -> MISSING_EVENT_ID",
    'const result = tools.formats.validateTieFormat({ tieFormat: {} });\n// result.error -> INVALID_TIE_FORMAT',
    'const { participants: ps } = governors.queryGovernor.getParticipants({ tournamentRecord });\nexpect(ps.length).toBeGreaterThan(0);',
    "const scoring = new scoreGovernor.ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' });\nexpect(scoring).toBeInstanceOf(scoreGovernor.ScoringEngine);",
    '{\n  drawId: string;\n  roundsCount?: number; // a shape, read as a type\n}',
    'declare function render(drawDefinition: unknown): void;\nrender(tournamentEngine.getEvent({ drawId }).drawDefinition);',
    'init(tournamentRecord: any, config?: Partial<EngineConfig>): void',
  ];
  const missed = [];
  const check = async (code) => {
    const { kind, reason } = kindOf(code);
    if (kind === 'invalid') return reason;
    return kind === 'statements' ? run(code) : undefined;
  };
  for (const [what, code] of cases) if (!(await check(code))) missed.push(`did not catch ${what}`);
  for (const code of passing) {
    const reason = await check(code);
    if (reason) missed.push(`refused a sound fence (${reason}):\n${code}`);
  }
  if (missed.length) {
    console.error(`[docs-fences] self-test failed:\n  ${missed.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`[docs-fences] self-test: ${cases.length} broken fences caught, ${passing.length} sound fences run`);
}

if (SELF_TEST) await selfTest();

// A full run is split across child processes for speed: each takes every SHARDS-th page and runs in parallel with the
// others, and the parent merges what they found. (Memory does not need the split: `freshPackage` releases each copy.)
const SHARD = process.argv.find((arg) => arg.startsWith('--shard='))?.slice('--shard='.length);
const SHARDS = 6;
// each shard writes what it found to a file: a pipe's last line can be lost when a child exits
const RESULT_FILE = process.argv.find((arg) => arg.startsWith('--result='))?.slice('--result='.length);

const failures = [];
const partial = [];
const counts = { statements: 0, setup: 0, type: 0, members: 0, mock: 0 };

if (!SHARD && !ONLY) {
  const script = fileURLToPath(import.meta.url);
  const resultDir = mkdtempSync(path.join(tmpdir(), 'docs-fences-'));
  const shardRun = (index) =>
    new Promise((resolve, reject) => {
      const resultFile = path.join(resultDir, `shard-${index}.json`);
      const child = spawn(process.execPath, [script, `--shard=${index}/${SHARDS}`, `--result=${resultFile}`], {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      child.on('error', reject);
      child.on('close', (code) => {
        // a shard that ends without its result (a crash, an exhausted heap) fails the gate: it was not checked
        let result;
        try {
          result = JSON.parse(readFileSync(resultFile, 'utf8'));
        } catch {
          return reject(new Error(`shard ${index}/${SHARDS} exited ${code} without a result`));
        }
        if (code !== 0) return reject(new Error(`shard ${index}/${SHARDS} exited ${code}`));
        resolve(result);
      });
    });
  const shards = await Promise.all(Array.from({ length: SHARDS }, (_, index) => shardRun(index))).catch((error) => {
    console.error(`[docs-fences] ${error.message}`);
    process.exit(1);
  });
  rmSync(resultDir, { recursive: true, force: true });
  for (const shard of shards) {
    failures.push(...shard.failures);
    partial.push(...shard.partial);
    for (const key of Object.keys(counts)) counts[key] += shard.counts[key];
  }
}

const [shardIndex, shardCount] = SHARD ? SHARD.split('/').map(Number) : [0, 1];
let pageIndex = -1;
for (const file of SHARD || ONLY ? walkDocs(DOCS) : []) {
  const where = path.relative(REPO_ROOT, file);
  if (ONLY && !where.includes(ONLY)) continue;
  pageIndex += 1;
  if (pageIndex % shardCount !== shardIndex) continue;
  const setup = [];
  for (const fence of fencesOf(file, { language: /^(ts|typescript)$/, markers: [PARTIAL, SETUP, MOCK_IGNORE] })) {
    const at = `${where}:${fence.line}`;
    if (fence.marked[PARTIAL] !== undefined) {
      partial.push({ where: at, reason: fence.marked[PARTIAL] });
      continue;
    }
    if (fence.marked[SETUP] !== undefined) {
      counts.setup += 1;
      const reason = await run(fence.code, where, setup);
      if (reason) failures.push({ where: at, reason });
      setup.push(fence.code);
      continue;
    }
    if (MOCK_SELECT.test(fence.code) && fence.marked[MOCK_IGNORE] === undefined) {
      counts.mock += 1;
      continue;
    }
    const { kind, reason: invalid } = kindOf(fence.code);
    if (kind === 'invalid') {
      failures.push({ where: at, reason: `does not parse: ${invalid}` });
      continue;
    }
    const reason = kind === 'statements' ? await run(fence.code, where, setup) : undefined;
    // a type keyword read as a value: a one-line type, not code
    const asType = TYPE_WORD.test(reason ?? '') && typeKindOf(fence.code);
    counts[asType || kind] += 1;
    if (reason && !asType) failures.push({ where: at, reason });
  }
}

if (SHARD) {
  writeFileSync(RESULT_FILE, JSON.stringify({ failures, partial, counts }));
  process.exit(0);
}

console.log(
  `[docs-fences] ${counts.statements} TypeScript fence(s) run, after ${counts.setup} page setup fence(s); ${counts.type} type shape(s) and ${counts.members} ` +
    `signature list(s) parsed; ${counts.mock} left to docs-mock-examples; ${partial.length} marked partial`,
);
if (LIST) for (const fence of partial) console.log(`  ${fence.where}  ${fence.reason}`);
if (VERBOSE || failures.length) for (const failure of failures) console.error(`  ${failure.where}  ${failure.reason}`);
if (failures.length) {
  console.error(
    `[docs-fences] ${failures.length} failing fence(s). Fix the example to match the API; a fence that is ` +
      `deliberately partial is marked \`<!-- ${PARTIAL} — why -->\` on one of the two lines above it.`,
  );
  process.exit(1);
}
console.log('[docs-fences] OK');

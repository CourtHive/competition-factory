#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { REPO_ROOT } from '../lib/repoRoot.mjs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Type-check and execute the actual selected fences, not a second copy of the examples.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const factory = require(join(root, 'dist/tods-competition-factory.development.cjs.js'));
const packageTypes = join(root, 'dist/tods-competition-factory');
// the catalogue package's build (verify:catalogue builds it): examples import named formats and organisation policies
const CATALOGUE = '@courthive/competition-catalogue';
const catalogueRoot = join(root, '../competition-catalogue/dist');
const catalogue = require(join(catalogueRoot, 'index.cjs'));
const catalogueNames = (code) =>
  [...code.matchAll(/^import \{([^}]*)\} from '@courthive\/competition-catalogue';/gm)].flatMap((match) =>
    match[1]
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
  );
const docs = join(REPO_ROOT, 'documentation/docs');
const factorySetup = `
tournamentEngine.setState({ tournamentId: 'docs', participants: [
  { participantId: 'player-123', participantName: 'Docs Player', participantType: 'INDIVIDUAL', person: { personId: 'person-docs', standardGivenName: 'Docs' } }
], events: [{ eventId: 'event', eventType: 'SINGLES', entries: [] }] });
const eventId = 'event';`;
// A page's own fence, by a line it contains: a shared helper an example builds on, run as the page shows it.
function fenceOf(page, contains) {
  const markdown = readFileSync(join(docs, page), 'utf8');
  const fences = [...markdown.matchAll(/^```(?:js|javascript|ts|typescript)\s*\n([\s\S]*?)^```/gm)]
    .map((match) => match[1])
    .filter((code) => code.includes(contains));
  if (fences.length !== 1) throw new Error(`${page}: expected exactly one fence containing ${contains}`);
  return fences[0];
}
const RATINGS_OTHER_SPORTS = 'policies/ratingsOtherSports.md';
const recordResult = fenceOf(RATINGS_OTHER_SPORTS, 'function recordResult(');
const ratedAs = (values, expected) =>
  `if (JSON.stringify(${values}) !== JSON.stringify(${JSON.stringify(expected)})) throw new Error('${values}: ' + JSON.stringify(${values}));`;

const cases = [
  {
    page: 'concepts/draw-types/competition-profile.md',
    contains: 'const timedRound =',
    check: `if (!timedRound.success || !('success' in timedResult && timedResult.success) || timedRound.matchUps?.[0]?.matchUpFormat !== 'SET1-S:T15P') throw new Error('timed rotating round');
const creditedPoints = (timedStandings.standings ?? []).map(row => row.pointsScored).sort((a,b) => b-a);
if (JSON.stringify(creditedPoints) !== '[11,11,8,8]') throw new Error('timed individual points: ' + JSON.stringify(creditedPoints));`,
  },
  {
    page: RATINGS_OTHER_SPORTS,
    contains: 'TEMPLATE_RATINGS_ELO_538_NBA.ratings',
    setup: recordResult,
    check: ratedAs('nbaValues', [1532, 1468]),
  },
  {
    page: RATINGS_OTHER_SPORTS,
    contains: 'TEMPLATE_RATINGS_ELO_538_NFL.ratings',
    setup: recordResult,
    check: ratedAs('nflValues', [1537, 1463]),
  },
  {
    page: RATINGS_OTHER_SPORTS,
    contains: 'TEMPLATE_RATINGS_WORLD_RUGBY.ratings',
    setup: recordResult,
    check: ratedAs('rugbyValues', [80.56, 75.72]),
  },
  {
    page: RATINGS_OTHER_SPORTS,
    contains: 'TEMPLATE_RATINGS_FIVB.ratings',
    setup: recordResult,
    check: ratedAs('volleyballValues', [416.51, 190.49]),
  },
  {
    page: RATINGS_OTHER_SPORTS,
    contains: 'TEMPLATE_RATINGS_FIFA_WOMEN.ratings',
    setup: recordResult,
    check: ratedAs('womenValues', [1520, 1480]),
  },
  {
    page: RATINGS_OTHER_SPORTS,
    contains: 'ratingsPolicy: ratingsPresets.TEMPLATE_RATINGS_ELO_538_NHL',
    setup: recordResult,
    check: ratedAs('hockeyNames', ['Elo, FiveThirtyEight NHL']),
  },
  {
    page: 'scoring-engine/event-handlers.md',
    contains: 'const notifications: string[]',
    check: `if (notifications.length !== 1 || scorer.getPointCount() !== 1) throw new Error('no-op event dispatch');`,
  },
  {
    page: 'scoring-engine/scoring-engine-overview.md',
    contains: 'const scoreboard = engine.getScoreboard()',
    check: `if (scoreboard !== '1-0' || pointCount !== 4 || engine.getScoreboard() !== '1-0') throw new Error('opening game/redo');
engine.undo(); if (engine.getScoreboard() !== '0-0 (40-0)') throw new Error('undo scoreboard');`,
  },
  {
    page: 'scoring-engine/visualization-applications.md',
    contains: 'const mixed = new ScoringEngine',
    setup: 'const { ScoringEngine } = scoreGovernor;',
    check: `if (timeline.length !== 2 || timeline[0].game.complete || timeline[1].set.index !== 2) throw new Error('mixed episodes');`,
  },
  {
    page: 'scoring-engine/visualization-applications.md',
    contains: 'const grid = episodes.map',
    setup: `const engine = new scoreGovernor.ScoringEngine({ matchUpFormat: 'SET3-S:6/TB7' });
engine.addPoint({ winner: 0, rallyLength: 9 });`,
    check: `if (grid[0].size !== 9 || grid[0].game !== 0 || grid[0].set !== 0) throw new Error('episode metadata/index');`,
  },
  {
    page: 'scoring-engine/scoring-engine-api.md',
    contains: 'const set1Stats = engine.getStatistics',
    setup: `const engine = new scoreGovernor.ScoringEngine({ matchUpFormat: 'SET1-S:TB1' }); engine.addPoint({ winner: 0 });`,
    check: `if (set1Stats.counters.teams[0].pointsWon.length !== 1) throw new Error('first set statistics');`,
  },
  {
    page: 'concepts/draw-links.mdx',
    contains: 'tournamentEngine.addLinkedConsolationStructure',
    setup: factorySetup,
    check: `if (!result.success) throw new Error('linked consolation');
const { drawDefinition: linkedDraw } = tournamentEngine.getEvent({ drawId });
if (linkedDraw?.structures?.length !== 2) throw new Error('attached structures');`,
  },
  {
    page: 'tmx/draws.md',
    contains: 'const structureId = drawDefinition.structures?.[0]?.structureId',
    setup: factorySetup,
    check: `if (!result.success) throw new Error('draw attachment');
const seeded = tournamentEngine.modifySeedAssignment({drawId, structureId, participantId: 'player-123', seedValue: '1'});
if (!('success' in seeded) || !seeded.success) throw new Error('seed assignment');
const positions = tournamentEngine.getPositionAssignments({drawId, structureId});
if (positions.positionAssignments?.length !== 32) throw new Error('positions');`,
  },
  {
    page: 'tmx/participants.md',
    contains: 'person: { contacts:',
    setup: factorySetup + "\nconst participantId = 'player-123';",
    check: `const found = tournamentEngine.getParticipants({participantFilters:{participantIds:[participantId]}}).participants?.[0];
if (found?.person?.contacts?.[0]?.mobileTelephone !== '+1-555-0123') throw new Error('contact persistence');`,
  },

  {
    page: 'implementation/draws/getDrawTypeCoercion.md',
    contains: 'const drawTypeCoercion = tools.draws.getDrawTypeCoercion',
    setup: `const policyDefinitions = { draws: { drawTypeCoercion: false } }; const appliedPolicies = {}; const drawType = 'SINGLE_ELIMINATION';`,
    check: `if (drawTypeCoercion !== false) throw new Error('coercion policy must return boolean false');`,
  },
  {
    page: 'implementation/records/participantScheduledMatchUps.md',
    contains: 'const scheduledResult = tools.matchUps.participantScheduledMatchUps',
    setup: `const matchUps = [{ matchUpId: 'late', schedule: { scheduledDate: '2026-10-18', scheduledTime: '12:00' } }, { matchUpId: 'early', schedule: { scheduledDate: '2026-10-18', scheduledTime: '09:00' } }];`,
    check: `const grouped = 'scheduledMatchUps' in scheduledResult ? scheduledResult.scheduledMatchUps : undefined;
const rows = grouped && Object.values(grouped)[0];
if (!Array.isArray(rows) || rows.map((m) => m.matchUpId).join(',') !== 'early,late') throw new Error('grouping/sort result');`,
  },
  {
    page: 'implementation/records/getMatchUpContextIds.md',
    contains: 'const { drawId, eventId, structureId, tournamentId, error }',
    setup:
      factorySetup.replace("const eventId = 'event';", '') +
      `
const engine = tournamentEngine; const matchUpId = 'context'; const matchUps = [{ matchUpId, drawId: 'd', eventId: 'e', structureId: 's', tournamentId: 't' }];`,
    check: `if (error || drawId !== 'd' || eventId !== 'e' || structureId !== 's' || tournamentId !== 't') throw new Error('top-level context ids');`,
  },

  {
    page: 'implementation/records/addNotes.md',
    contains: "const result = tournamentEngine.execute({ method: 'addNotes'",
    check: `const refusal = result as { error?: { code?: string }; context?: { method?: string } } | undefined;
if (refusal?.error?.code !== 'ERR_METHOD_REMOVED' || refusal?.context?.method !== 'addNotes' || element.notes !== 'Original note') throw new Error('retired addNotes must identify itself and preserve the notes');`,
  },

  {
    page: 'implementation/validation/validMatchUp.md',
    contains: 'const valid = tools.matchUps.validMatchUp(matchUp)',
    setup: `const matchUp = { matchUpId: 'shape' };`,
    check: `if (valid !== true) throw new Error('raw matchUp boolean validation');`,
  },
  {
    page: 'implementation/validation/validMatchUps.md',
    contains: 'const valid = tools.matchUps.validMatchUps(matchUps)',
    setup: `const matchUps = [{ matchUpId: 'shape' }];`,
    check: `if (valid !== true) throw new Error('raw array boolean validation');`,
  },
  {
    page: 'implementation/records/categoryCanContain.md',
    contains: '  childCategory,\n  withDetails: true,',
    setup:
      factorySetup +
      `\nconst engine = tournamentEngine; const category = { ageMax: 16 }; const childCategory = { ageMax: 18 };`,
    check: `if (result.valid || !result.invalidAgeMax || !result.categoryDetails || !result.childCategoryDetails || 'details' in result) throw new Error('flat category flags and source details');`,
  },
];
// Keep the advertised complete index synchronized with public class methods. The class is the reducer's shell
// (`v2/engine.ts`) since SE4; `ScoringEngine.ts` re-exports it.
const SCORER_SOURCE = 'src/scoring/engine/v2/engine.ts';
const source = ts.createSourceFile(
  'engine.ts',
  readFileSync(join(root, SCORER_SOURCE), 'utf8'),
  ts.ScriptTarget.Latest,
  true,
);
const scorerClass = source.statements.find(
  (node) => ts.isClassDeclaration(node) && node.name?.text === 'ScoringEngine',
);
if (!scorerClass) throw new Error(`No ScoringEngine class in ${SCORER_SOURCE}: the API index cannot be checked`);
const api = readFileSync(join(docs, 'scoring-engine/scoring-engine-api.md'), 'utf8');
const headings = new Set([...api.matchAll(/^### (\w+)\s*$/gm)].map((match) => match[1]));
const methods = scorerClass.members.filter(
  (node) =>
    ts.isMethodDeclaration(node) && !node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.PrivateKeyword),
);
const missing = methods.map((node) => node.name.getText(source)).filter((name) => !headings.has(name));
if (missing.length) throw new Error(`Missing ScoringEngine reference entries: ${missing.join(', ')}`);
console.log(`[docs-examples] ${methods.length} public ScoringEngine methods indexed`);

const workdir = mkdtempSync(join(root, '.doc-examples-'));
try {
  const files = cases.map((example, index) => {
    const markdown = readFileSync(join(docs, example.page), 'utf8');
    const fences = [...markdown.matchAll(/^```(?:js|javascript|ts|typescript)\s*\n([\s\S]*?)^```/gm)]
      .map((match) => match[1])
      .filter((code) => code.includes(example.contains));
    if (fences.length !== 1)
      throw new Error(`${example.page}: expected exactly one selected fence, got ${fences.length}`);
    example.code = `${example.setup ?? ''}\n${fences[0]}\n${example.check}`;
    const body = example.code
      .replaceAll("from 'tods-competition-factory'", `from ${JSON.stringify(packageTypes)}`)
      .replaceAll(`from '${CATALOGUE}'`, `from ${JSON.stringify(join(catalogueRoot, 'index.mjs'))}`);
    const file = join(workdir, `example-${index}.ts`);
    const imports = `import { scoreGovernor, tournamentEngine, mocksEngine, tournamentGovernor, matchUpGovernor, scaleEngine, fixtures, tools } from ${JSON.stringify(packageTypes)};\n`;
    // The overview already imports scoreGovernor; avoid a duplicate import.
    writeFileSync(file, (body.includes('import { scoreGovernor }') ? '' : imports) + body + '\nexport {};\n');
    return file;
  });
  const program = ts.createProgram(files, {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length) {
    console.error(
      ts.formatDiagnosticsWithColorAndContext(diagnostics, {
        getCanonicalFileName: (name) => name,
        getCurrentDirectory: () => root,
        getNewLine: () => '\n',
      }),
    );
    throw new Error('Documentation example typecheck failed');
  }
  for (const example of cases) {
    const fromCatalogue = catalogueNames(example.code);
    const sourceCode = example.code.replace(/^import .* from .*;\s*$/gm, '');
    const code = ts.transpileModule(sourceCode, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    new Function(
      'scoreGovernor',
      'tournamentEngine',
      'mocksEngine',
      'tournamentGovernor',
      'matchUpGovernor',
      'scaleEngine',
      'fixtures',
      'tools',
      ...fromCatalogue,
      code,
    )(
      factory.scoreGovernor,
      factory.tournamentEngine,
      factory.mocksEngine,
      factory.tournamentGovernor,
      factory.matchUpGovernor,
      factory.scaleEngine,
      factory.fixtures,
      factory.tools,
      ...fromCatalogue.map((name) => catalogue[name]),
    );
    console.log(`[docs-examples] PASS ${example.page}: ${example.contains}`);
  }
} finally {
  rmSync(workdir, { recursive: true, force: true });
}

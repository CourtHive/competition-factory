#!/usr/bin/env node

// Execute every documented generateTournamentRecord fence (mocksEngine or mocksGovernor) against the built package.
//
// A mock generation needs no state but its own arguments, and the generator refuses an unknown key and reports a
// setup it cannot build, so a fence runs as written and fails on its own: a thrown error, or any generation in it that
// returns `error`. docExamples.mjs checks 22 hand-picked fences for their results; this one checks every mock fence
// only for running at all.
//
// A fence that builds on code outside itself (a variable from an earlier fence, a placeholder) is marked with
// `<!-- doc-mock-examples:ignore -->` on one of the two lines above it. Failures already known are listed in
// docMockExamples.baseline.json, which only shrinks: fix the page, then rerun with --update-baseline.

import { REPO_ROOT } from '../lib/repoRoot.mjs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import {
  CATALOGUE,
  PACKAGE,
  fencesOf,
  implicitScope,
  rewriteImports,
  runFence,
  testHarness,
  transpile,
  walkDocs,
} from '../lib/docFences.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DOCS = path.join(REPO_ROOT, 'documentation', 'docs');
const BASELINE = path.join(ROOT, 'scripts', 'verify', 'docMockExamples.baseline.json');
const UPDATE = process.argv.includes('--update-baseline');
const VERBOSE = process.argv.includes('--verbose');

const require = createRequire(import.meta.url);
const factory = require(path.join(ROOT, 'dist/tods-competition-factory.development.cjs.js'));
// the catalogue package's build (verify:catalogue builds it): its named formats and organisation policies
const catalogue = require(path.join(ROOT, '../competition-catalogue/dist/index.cjs'));

const IGNORE = 'doc-mock-examples:ignore';
const SELECT = /(?:mocksEngine|mocksGovernor)\s*\.\s*generateTournamentRecord\s*\(/;

const mockFencesOf = (file) =>
  fencesOf(file, { language: /^(js|javascript|ts|typescript|jsx|tsx)$/, markers: [IGNORE] })
    .map((fence) => ({ ...fence, ignored: fence.marked[IGNORE] !== undefined }))
    .filter((fence) => SELECT.test(fence.code));

const implicit = implicitScope(factory, catalogue);

// The fence runs with a mocksEngine whose generateTournamentRecord keeps each result, so an `error` the fence ignores
// is still seen.
async function run(code) {
  const { code: body, outside } = rewriteImports(code);
  if (outside.length) return `imports from outside the package: ${[...new Set(outside)].join(', ')}`;
  const results = [];
  const recorded =
    (generate) =>
    (...args) => {
      const result = generate(...args);
      results.push(result);
      return result;
    };
  const mocksEngine = Object.create(factory.mocksEngine);
  mocksEngine.generateTournamentRecord = recorded(factory.mocksEngine.generateTournamentRecord);
  const mocksGovernor = {
    ...factory.mocksGovernor,
    generateTournamentRecord: recorded(factory.mocksGovernor.generateTournamentRecord),
  };
  const pending = [];
  const recording = { mocksEngine, mocksGovernor };
  const pkg = { ...factory, ...recording };
  const scope = {
    ...implicit,
    ...testHarness(pending, expect),
    ...recording,
    __import: (specifier) => {
      if (specifier === PACKAGE) return pkg;
      if (specifier === CATALOGUE) return catalogue;
      return require(specifier);
    },
  };
  factory.tournamentEngine.reset?.();
  const reason = await runFence(transpile(body), scope, pending);
  if (reason) return reason;
  // A fence that shows a refusal says so (`// result.error -> INVALID_VALUES`): that error must come back, and only it.
  const documented = [...code.matchAll(/\.error\s*->\s*(\w+)/g)].map(([, name]) => name.replace(/^ERR_/, ''));
  const codeOf = (result) => String(result.error.code ?? result.error.message ?? JSON.stringify(result.error));
  const errors = results.filter((result) => result?.error).map((result) => codeOf(result).replace(/^ERR_/, ''));
  const unexpected = errors.find((error) => !documented.includes(error));
  if (unexpected) return `generation error: ${unexpected}`;
  const missing = documented.find((name) => !errors.includes(name));
  if (missing) return `documents error ${missing}, none returned`;
  if (!results.length) return 'no generation ran';
  return undefined;
}

const failures = [];
let checked = 0;
let ignored = 0;
for (const file of walkDocs(DOCS)) {
  for (const fence of mockFencesOf(file)) {
    if (fence.ignored) {
      ignored += 1;
      continue;
    }
    checked += 1;
    const reason = await run(fence.code);
    if (reason) failures.push({ where: `${path.relative(REPO_ROOT, file)}:${fence.line}`, reason });
  }
}

console.log(`[docs-mock-examples] ${checked} fence(s) run` + (ignored ? `; ${ignored} ignored` : ''));

// keyed without the line number, so an edit above a known failure does not make it new
const key = ({ where, reason }) => JSON.stringify([where.replace(/:\d+$/, ''), reason]);
const tally = (keys) => keys.reduce((counts, k) => counts.set(k, (counts.get(k) ?? 0) + 1), new Map());

if (UPDATE) {
  const entries = failures.map(key).sort();
  const baseline = {
    comment:
      'Documented mocksEngine fences that fail when run. Shrink this by fixing them — never grow it to silence a ' +
      'finding. Regenerate: pnpm verify:docs-mock-examples --update-baseline',
    generated: 'node scripts/verify/docMockExamples.mjs --update-baseline',
    count: entries.length,
    entries,
  };
  fs.writeFileSync(BASELINE, JSON.stringify(baseline, null, 2) + '\n');
  console.log(`[docs-mock-examples] baseline rewritten with ${entries.length} entr(ies)`);
  process.exit(0);
}

const known = tally(fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')).entries : []);
const fresh = failures.filter((failure) => {
  const k = key(failure);
  const left = known.get(k) ?? 0;
  known.set(k, left - 1);
  return left <= 0;
});
const fixed = [...known.values()].filter((left) => left > 0).reduce((sum, left) => sum + left, 0);
if (VERBOSE) for (const failure of failures) console.log(`  ${failure.where}  ${failure.reason}`);
if (fixed) console.log(`[docs-mock-examples] ${fixed} baseline entr(ies) now pass — rerun with --update-baseline`);
if (fresh.length) {
  console.error(`[docs-mock-examples] ${fresh.length} new failing fence(s):`);
  for (const failure of fresh) console.error(`  ${failure.where}  ${failure.reason}`);
  console.error(
    'Fix the example. A fence that builds on code outside itself is marked ' +
      '`<!-- doc-mock-examples:ignore -->` rather than baselined.',
  );
  process.exit(1);
}
console.log(`[docs-mock-examples] OK — ${failures.length} known, 0 new`);

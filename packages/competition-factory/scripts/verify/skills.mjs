#!/usr/bin/env node

// verify:skills — every agent skill in the repository's skills/ folder is checked as a reader would use it.
//
// A skill is skills/<name>/SKILL.md: YAML frontmatter with a kebab-case `name` equal to its folder and a
// `description`, then instructions. Every TypeScript fence (```ts / ```typescript) is a complete program: it
// imports what it uses from `competition-factory` (or a subpath of it) and `node:assert`, it type-checks strictly
// against the built declarations, and it runs against the built package. A fence that throws, or whose
// assertion no longer holds, fails the gate. There is no ignore marker and no baseline: a fence that cannot run
// as written is written in another language (```text) or not at all.
//
// --self-test runs a deliberately broken fence through the same checks and fails unless they catch it.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { REPO_ROOT, PACKAGE_ROOT } from '../lib/repoRoot.mjs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import ts from 'typescript';

const SKILLS = join(REPO_ROOT, 'skills');
const PACKAGE = 'competition-factory';
const FENCE = /^```(\w*)[^\n]*\n([\s\S]*?)^```\s*$/gm;
const TS_FENCE = /^(ts|typescript)$/;
// public-text rule: the package has one name
const RETIRED_NAME = new RegExp(['tods', 'competition', 'factory'].join('-'));
const SELF_TEST = process.argv.includes('--self-test');

const require = createRequire(join(PACKAGE_ROOT, 'package.json'));
const factory = require(join(PACKAGE_ROOT, 'dist/tods-competition-factory.development.cjs.js'));

function frontmatterOf(markdown) {
  const match = markdown.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) return undefined;
  const fields = {};
  for (const line of match[1].split('\n')) {
    const field = line.match(/^(\w[\w-]*):\s*(.*)$/);
    if (field) fields[field[1]] = field[2].replace(/^(['"])(.*)\1$/, '$2').trim();
  }
  return fields;
}

function skillProblems(name, markdown) {
  const problems = [];
  const fields = frontmatterOf(markdown);
  if (!fields) return ['no YAML frontmatter'];
  if (fields.name !== name) problems.push(`frontmatter name "${fields.name}" is not the folder name "${name}"`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) problems.push(`"${name}" is not kebab-case`);
  if (!fields.description) problems.push('no description');
  else if (fields.description.length > 1024) problems.push('description is longer than 1024 characters');
  if (RETIRED_NAME.test(markdown)) problems.push('names the retired 7.x package; the package is competition-factory');
  return problems;
}

function fencesOf(markdown) {
  return [...markdown.matchAll(FENCE)]
    .filter(([, lang]) => TS_FENCE.test(lang))
    .map((match) => ({ code: match[2], line: markdown.slice(0, match.index).split('\n').length }));
}

// The package root and its subpaths resolve through the package's own `exports` (a self-reference), as they
// resolve for an installed consumer; node: builtins are allowed for assertions. Anything else is outside code.
function requireFor(fence) {
  return (specifier) => {
    if (specifier === PACKAGE) return factory;
    if (specifier.startsWith(`${PACKAGE}/`) || specifier.startsWith('node:')) return require(specifier);
    throw new Error(`${fence}: imports ${specifier}, which is neither ${PACKAGE} nor a node: builtin`);
  };
}

function typecheck(files) {
  const program = ts.createProgram(files, {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: ['node'],
    typeRoots: [join(PACKAGE_ROOT, 'node_modules/@types')],
  });
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const where = diagnostic.file
      ? `${relative(PACKAGE_ROOT, diagnostic.file.fileName)}:${diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1}`
      : '';
    return `${where} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`;
  });
}

function execute(code, where) {
  const js = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const quiet = { log() {}, info() {}, warn() {}, table() {}, dir() {}, error() {} };
  factory.tournamentEngine.reset?.();
  factory.competitionEngine?.reset?.();
  new Function('require', 'module', 'exports', 'console', js)(requireFor(where), module, module.exports, quiet);
}

// Fences are written beside the package so `competition-factory` resolves for tsc as it does for a consumer.
function checkFences(fences) {
  const failures = [];
  const workdir = mkdtempSync(join(PACKAGE_ROOT, '.skill-examples-'));
  try {
    const files = fences.map((fence, index) => {
      const file = join(workdir, `fence-${index}.ts`);
      writeFileSync(file, `${fence.code}\nexport {};\n`);
      fence.file = file;
      return file;
    });
    const diagnostics = typecheck(files);
    for (const fence of fences) {
      const own = diagnostics.filter((line) => line.startsWith(relative(PACKAGE_ROOT, fence.file)));
      if (own.length) {
        failures.push({
          where: fence.where,
          reason: `type error: ${own.map((d) => d.split(' ').slice(1).join(' ')).join('; ')}`,
        });
        continue;
      }
      try {
        execute(fence.code, fence.where);
      } catch (error) {
        // an assertion's message spans lines (expected, actual): keep its first few, on one line
        const message = String(error?.message ?? error)
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        failures.push({ where: fence.where, reason: `throws: ${message.slice(0, 4).join(' ')}` });
      }
    }
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
  return failures;
}

if (SELF_TEST) {
  const broken = [
    {
      where: 'self-test:assertion',
      code: `import assert from 'node:assert/strict';\nimport { mocksEngine } from 'competition-factory';\nconst { drawIds } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });\nassert.equal(drawIds.length, 2);`,
    },
    {
      where: 'self-test:type',
      code: `import { tournamentEngine } from 'competition-factory';\ntournamentEngine.noSuchMethodAnywhere();`,
    },
    {
      where: 'self-test:outside-import',
      code: `import { something } from 'left-pad';\nexport const x = something;`,
    },
  ];
  const caught = checkFences(broken);
  const missed = broken.filter((fence) => !caught.some((failure) => failure.where === fence.where));
  if (missed.length) {
    console.error(`[verify:skills] self-test: did not catch ${missed.map((fence) => fence.where).join(', ')}`);
    process.exit(1);
  }
  console.log(`[verify:skills] self-test: caught ${caught.length} broken fence(s)`);
}

if (!existsSync(SKILLS)) {
  console.error(`[verify:skills] no skills folder at ${SKILLS}`);
  process.exit(1);
}

const problems = [];
const fences = [];
const names = readdirSync(SKILLS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
for (const name of names) {
  const file = join(SKILLS, name, 'SKILL.md');
  if (!existsSync(file)) {
    problems.push(`skills/${name}: no SKILL.md`);
    continue;
  }
  const markdown = readFileSync(file, 'utf8');
  for (const problem of skillProblems(name, markdown)) problems.push(`skills/${name}/SKILL.md: ${problem}`);
  const own = fencesOf(markdown);
  if (!own.length) problems.push(`skills/${name}/SKILL.md: no TypeScript example`);
  for (const fence of own) fences.push({ ...fence, where: `skills/${name}/SKILL.md:${fence.line}` });
}
if (!names.length) problems.push('skills/: no skills');

const failures = checkFences(fences);
for (const failure of failures) problems.push(`${failure.where}  ${failure.reason}`);

console.log(`[verify:skills] ${names.length} skill(s), ${fences.length} TypeScript fence(s) type-checked and run`);
if (problems.length) {
  console.error(`[verify:skills] ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log('[verify:skills] OK');

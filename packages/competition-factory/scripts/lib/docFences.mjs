/**
 * What the documentation gates share when they run a page's code fences against the built package.
 *
 *   walkDocs(dir)          every .md / .mdx file below `dir`
 *   fencesOf(file, ...)    a page's fences in the given languages, each with its line, its code, and the marker (if
 *                          any) on one of the two lines above it
 *   implicitScope(...)     the names a page uses without importing them
 *   testHarness(pending)   test/it/describe/expect, so a fence written as a test runs as one
 *   rewriteImports(code)   imports from the package become destructures of __import(); any other is reported
 *   kindOf(code)           whether a fence is statements to run, a type shape, a list of signatures, or invalid
 *   transpile(code)        TypeScript to JavaScript, with `export` dropped from declarations
 *   runFence(js, scope)    run transpiled code with `scope` in reach and the console silenced
 */
import path from 'node:path';
import ts from 'typescript';
import fs from 'node:fs';

export const PACKAGE = 'competition-factory';
export const CATALOGUE = '@courthive/competition-catalogue';

const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor;

export function* walkDocs(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walkDocs(full);
    else if (/\.mdx?$/.test(entry.name)) yield full;
  }
}

// The words after a marker, without the comment's closing: `<!-- marker — why -->` gives `why`.
const reasonOf = (line, marker) =>
  line
    .slice(line.indexOf(marker) + marker.length)
    .replace(/(--!?>|\*\/\})\s*$/, '')
    .replace(/^\s*[—:-]?\s*/, '')
    .trim();

// `language` matches the word after the opening backticks. Each of `markers` is looked for on the two lines above the
// fence; `marked[marker]` is then the reason given after it (a string, possibly empty), and undefined when absent.
export function fencesOf(file, { language, markers = [] }) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const fences = [];
  let open = null;
  lines.forEach((line, index) => {
    if (open) {
      if (/^```\s*$/.test(line)) {
        fences.push(open);
        open = null;
      } else open.lines.push(line);
      return;
    }
    const opening = line.match(/^```(\w*)/);
    if (!opening) return;
    if (!language.test(opening[1])) {
      open = { skip: true, lines: [] };
      return;
    }
    const above = lines.slice(Math.max(0, index - 2), index);
    const marked = {};
    for (const marker of markers) {
      const line = above.find((text) => text.includes(marker));
      if (line !== undefined) marked[marker] = reasonOf(line, marker);
    }
    open = { line: index + 1, marked, lines: [] };
  });
  return fences.filter((fence) => !fence.skip).map((fence) => ({ ...fence, code: fence.lines.join('\n') }));
}

// Names a page uses without importing them, as the docs do for brevity: every constant (ROUND_ROBIN, MALE), every
// policy fixture, and the catalogue package's exports (resolveTieFormat, its policies and tie format names). The
// package's own exports win a collision.
export function implicitScope(factory, catalogue) {
  const constants = Object.fromEntries(
    Object.keys(factory)
      .filter((name) => /Constants$/.test(name) && factory[name] && typeof factory[name] === 'object')
      .flatMap((name) => Object.entries(factory[name])),
  );
  return {
    ...constants,
    ...catalogue.tieFormatConstants,
    ...catalogue,
    ...factory.fixtures?.policies,
    ...factory,
  };
}

// A fence may be written as a test: test/it/describe run their callback at once, beforeEach runs before each test, and
// expect is vitest's own, so a documented assertion that no longer holds fails here too.
export function testHarness(pending, expect) {
  const before = [];
  const call = (fn) =>
    fn &&
    pending.push(
      Promise.resolve().then(async () => {
        for (const hook of before) await hook();
        await fn();
      }),
    );
  const test = (_name, fn) => call(fn);
  test.each = (rows) => (_name, fn) => rows.forEach((row) => call(() => fn(...(Array.isArray(row) ? row : [row]))));
  test.skip = () => undefined;
  test.todo = () => undefined;
  const describe = (_name, fn) => fn();
  describe.each = (rows) => (_name, fn) => rows.forEach((row) => fn(...(Array.isArray(row) ? row : [row])));
  return {
    test,
    it: test,
    describe,
    expect,
    beforeEach: (fn) => before.push(fn),
    afterEach: () => undefined,
    beforeAll: (fn) => fn(),
    afterAll: () => undefined,
  };
}

// An import from the package, one of its subpaths, or the catalogue package becomes a destructure of
// `__import(specifier)`, which the caller supplies; an import from anywhere else is a reader's dead end (an internal
// alias such as @Fixtures, a relative path) and is reported in `outside`.
export function rewriteImports(code) {
  const outside = [];
  const rewritten = code.replace(
    /^\s*import\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm,
    (_statement, typeOnly, clause, source) => {
      if (source === 'vitest') return '';
      if (source !== PACKAGE && !source.startsWith(`${PACKAGE}/`) && source !== CATALOGUE) {
        outside.push(source);
        return '';
      }
      if (typeOnly) return '';
      const from = `__import(${JSON.stringify(source)})`;
      const named = clause.match(/\{([\s\S]*)\}/)?.[1];
      const bindings = (named ?? '')
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part && !part.startsWith('type '))
        .map((part) => part.replace(/\s+as\s+/, ': '));
      const whole = clause
        .replace(/\{[\s\S]*\}/, '')
        .replace(/,/g, '')
        .replace(/\*\s+as\s+/, '')
        .trim();
      return [whole && `const ${whole} = ${from};`, bindings.length && `const { ${bindings.join(', ')} } = ${from};`]
        .filter(Boolean)
        .join(' ');
    },
  );
  return { code: rewritten, outside };
}

const COMPILER_OPTIONS = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext };

export function syntaxErrors(code, offset = 0) {
  const { diagnostics = [] } = ts.transpileModule(code, { reportDiagnostics: true, compilerOptions: COMPILER_OPTIONS });
  return diagnostics.map((diagnostic) => {
    const line = diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line;
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
    return line === undefined ? message : `${message} (fence line ${line + 1 - offset})`;
  });
}

// What a fence is written as. `statements` run. A fence that is a shape rather than code (`{ drawId: string; ... }`, a
// result or a parameter object described by its types) is a `type`, and a list of signatures
// (`init(record: any): void`) is `members`; those are read as the type or interface they describe, and pass when they
// parse as one. Anything else is `invalid`, with the parser's first complaint.
export function kindOf(code) {
  const startsAsObject = /^(\s*\/\/[^\n]*\n)*\s*\{/.test(code);
  const asStatements = syntaxErrors(code);
  if (!startsAsObject && !asStatements.length) return { kind: 'statements' };
  const asType = typeKindOf(code);
  if (asType) return { kind: asType };
  if (!asStatements.length) return { kind: 'statements' };
  const typeError = syntaxErrors(`type __Shape =\n${code}\n;`, 1)[0];
  return { kind: 'invalid', reason: startsAsObject ? `as a type, ${typeError}` : asStatements[0] };
}

// `type` or `members` when the fence parses as the type or the interface body it would describe. A one-line type
// (`tournamentId: string;`, `string | undefined;`) also parses as statements; the gate asks this when running such a
// fence reads a type keyword as a value. The wrapper's first line shifts the fence by one.
export function typeKindOf(code) {
  if (!syntaxErrors(`type __Shape =\n${code}\n;`, 1).length) return 'type';
  if (!syntaxErrors(`interface __Members {\n${code}\n}`, 1).length) return 'members';
  return undefined;
}

// The module marker TypeScript adds to a fence of types alone (`export {};`) goes too: the fence runs as a function body.
export function transpile(code) {
  return ts
    .transpileModule(code.replace(/^\s*export\s+(?=const|let|function|async|class)/gm, ''), {
      compilerOptions: COMPILER_OPTIONS,
    })
    .outputText.replace(/^export \{\s*\};?\s*$/gm, '');
}

const quiet = { log() {}, info() {}, warn() {}, table() {}, dir() {}, error() {}, group() {}, groupEnd() {} };

// Resolves to undefined, or to the reason the fence failed: a SyntaxError or ReferenceError is code the fence does not
// contain, anything else thrown is the example itself failing.
export async function runFence(js, scope, pending = []) {
  try {
    await new AsyncFunction('scope', 'console', `with (scope) {\n${js}\n}`)(scope, quiet);
    for (const test of pending) await test;
  } catch (error) {
    const kind = error instanceof ReferenceError || error instanceof SyntaxError ? 'needs outside code' : 'throws';
    return `${kind}: ${String(error?.message ?? error).split('\n')[0]}`;
  }
  return undefined;
}

// Run `fn` with the process console silenced, so what the package logs while a fence runs does not bury the report.
export async function silenced(fn) {
  const saved = { ...console };
  Object.assign(console, quiet);
  try {
    return await fn();
  } finally {
    Object.assign(console, saved);
  }
}

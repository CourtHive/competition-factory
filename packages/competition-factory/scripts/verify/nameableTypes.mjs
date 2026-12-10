#!/usr/bin/env node
/**
 * verify:nameable-types — every type the published declarations hand a consumer must be one the consumer can name.
 *
 * WHY THIS EXISTS
 * The declaration bundles declare every type the public API uses, but export only some of them. A consumer that emits
 * declarations (`declaration: true`) and lets TypeScript infer a type from a factory call must print that type in its
 * own `.d.ts`. When the type is an interface, an enum or a class that no entry point exports, it cannot:
 *   TS4023  Exported variable 'x' has or is using name 'Y' from external module "…" but cannot be named.
 *   TS2883  The inferred type of 'x' cannot be named without a reference to 'Y' from '…'.
 * and the consumer has to write the shape out by hand. 8.0.0 shipped 70+ such types (`getEntryFeeRange` returned an
 * unexported `EntryFeeRange`, `getEventAnalysis` an unexported `EvaluationSummary`, …).
 *
 * WHAT IT CHECKS
 * For each `types` target the package.json `exports` map names (the `import` set and the `require` set, each its own
 * program), it collects what a consumer can reach: every export of every entry point, and the exports of every
 * namespace reachable from them (rollup writes a nested namespace as `declare const ns_inner: typeof inner`, which is
 * followed). It then walks every declaration reachable from those exports, through the types they reference, and
 * reports each reference a consumer's declaration emit cannot print:
 *   interface        an interface that no entry point exports
 *   enum             an enum used as a type that no entry point exports (`keyof typeof E` is printed as literals: fine)
 *   class            a class whose instance or constructor type is used and that no entry point exports
 *   recursive alias  an unexported type alias that refers to itself (TypeScript cannot expand it inline)
 * A non-recursive type alias and `typeof` a function are not reported: TypeScript expands them inline.
 * A missing type whose name an entry point already exports for a DIFFERENT type is flagged as a collision: it needs a
 * distinct public name, not a second export of the same one.
 *
 * Run after `pnpm build`:  pnpm verify:nameable-types
 * Self-test:              pnpm verify:nameable-types --self-test   (a planted bundle: each kind fires, each control
 *                                                                    stays quiet)
 * Another package:        node scripts/verify/nameableTypes.mjs [--probe] --package <dir>   (an unpacked tarball)
 * Consumer probe:         node scripts/verify/nameableTypes.mjs --probe   (slow: compiles a consumer project with
 *                         `declaration: true` that re-exports the inferred result and parameters of every public
 *                         callable, and fails on any TS2883 / TS4023-family error; the acceptance test for the rule)
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// `--package <dir>` checks another built package (an unpacked tarball, a release's `package/`) instead of this one.
const packageArg = process.argv.indexOf('--package');
const PACKAGE = packageArg > 0 ? resolve(process.argv[packageArg + 1]) : ROOT;
const TAG = '[verify:nameable-types]';
const { SymbolFlags } = ts;

const resolveAlias = (checker, symbol) =>
  symbol && symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
const publicName = (name) => name.replace(/\$\d+$/, '');
/** `${SomeEnum}` evaluates to a union of string literals, which TypeScript prints without naming the enum. */
const inTemplateLiteral = (node) => {
  for (let at = node.parent; at; at = at.parent) if (ts.isTemplateLiteralTypeSpan(at)) return true;
  return false;
};

/** The `types` targets of the package.json `exports` map, grouped by condition (`import`, `require`). */
export function declarationEntries(pkgDir) {
  const { exports } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  const sets = { import: [], require: [] };
  for (const [subpath, target] of Object.entries(exports)) {
    if (!target || typeof target !== 'object') continue;
    for (const condition of Object.keys(sets)) {
      const types = target[condition]?.types;
      if (types) sets[condition].push({ subpath, file: resolve(pkgDir, types) });
    }
  }
  return sets;
}

/**
 * Every reference in the declarations reachable from `entries` that a consumer cannot name.
 * `within` limits the walk to declarations in files under that directory (the package's own).
 */
export function findUnnameable(entries, within) {
  const program = ts.createProgram(
    entries.map((e) => e.file),
    {
      noEmit: true,
      skipLibCheck: true,
      strict: true,
      types: [],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    },
  );
  const checker = program.getTypeChecker();
  const own = (declaration) => resolve(declaration.getSourceFile().fileName).startsWith(within);
  const missingFiles = entries.filter((e) => !program.getSourceFile(e.file)).map((e) => e.file);

  // 1. What a consumer can name. TypeScript prints `import("pkg").X` for a type any entry point exports at its top
  // level, but reaches a type exported only through a namespace (`availability.Block`) only from a file that imports
  // the entry point holding that namespace. So: the top-level exports of every entry, plus, per entry, the namespace
  // exports below its own exports.
  const topLevel = new Set();
  const exportedNames = new Map(); // public name -> Set(symbol)
  const moduleExports = (entry) => {
    const sourceFile = program.getSourceFile(entry.file);
    const moduleSymbol = sourceFile && checker.getSymbolAtLocation(sourceFile);
    return moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];
  };
  const closure = (roots) => {
    const reached = new Set();
    const visit = (symbol) => {
      const target = resolveAlias(checker, symbol);
      if (!target || reached.has(target)) return;
      reached.add(target);
      if (target.flags & (SymbolFlags.Namespace | SymbolFlags.ValueModule)) {
        for (const member of checker.getExportsOfModule(target)) visit(member);
      }
      // rollup writes a nested namespace member as `declare const ns_inner: typeof inner`
      for (const declaration of target.declarations ?? []) {
        if (ts.isVariableDeclaration(declaration) && declaration.type && ts.isTypeQueryNode(declaration.type)) {
          const inner = resolveAlias(checker, checker.getSymbolAtLocation(declaration.type.exprName));
          if (inner && inner.flags & (SymbolFlags.Namespace | SymbolFlags.ValueModule)) visit(inner);
        }
      }
    };
    roots.forEach(visit);
    return reached;
  };
  for (const entry of entries) {
    for (const symbol of moduleExports(entry)) {
      const target = resolveAlias(checker, symbol);
      if (!target) continue;
      topLevel.add(target);
      if (!exportedNames.has(symbol.name)) exportedNames.set(symbol.name, new Set());
      exportedNames.get(symbol.name).add(target);
    }
  }

  // 2. Per entry, walk every declaration reachable from its exports, through what it references.
  const findings = new Map(); // symbol -> { kind, referrers, entries }
  const note = (symbol, kind, owner, subpath) => {
    if (!findings.has(symbol)) findings.set(symbol, { kind, referrers: new Set(), entries: new Set() });
    findings.get(symbol).referrers.add(publicName(owner.name));
    findings.get(symbol).entries.add(subpath);
  };
  for (const entry of entries) {
    const reached = closure(moduleExports(entry));
    const nameable = (symbol) => topLevel.has(symbol) || reached.has(symbol);
    const aliasEdges = new Map(); // unexported alias symbol -> Set(unexported alias symbols it references)
    const seen = new Set();
    const queue = [];
    const enqueue = (symbol, owner) => {
      for (const declaration of symbol.declarations ?? [])
        if (own(declaration) && !seen.has(declaration)) queue.push([declaration, owner]);
    };
    for (const symbol of reached) enqueue(symbol, symbol);

    while (queue.length) {
      const [declaration, owner] = queue.pop();
      if (seen.has(declaration)) continue;
      seen.add(declaration);
      const ownerAlias = ts.isTypeAliasDeclaration(declaration)
        ? checker.getSymbolAtLocation(declaration.name)
        : undefined;
      const walk = (node) => {
        const isReference = ts.isTypeReferenceNode(node);
        const isQuery = ts.isTypeQueryNode(node);
        const isHeritage = ts.isExpressionWithTypeArguments(node);
        if (isReference || isQuery || isHeritage) {
          const name = isReference ? node.typeName : isQuery ? node.exprName : node.expression;
          let left = name;
          while (ts.isQualifiedName(left) || ts.isPropertyAccessExpression(left))
            left = ts.isQualifiedName(left) ? left.left : left.expression;
          const symbols = new Set([
            resolveAlias(checker, checker.getSymbolAtLocation(name)),
            resolveAlias(checker, checker.getSymbolAtLocation(left)),
          ]);
          for (const symbol of symbols) {
            if (!symbol || symbol.flags & SymbolFlags.TypeParameter) continue;
            if (!(symbol.declarations ?? []).some(own)) continue;
            if (!nameable(symbol)) {
              const flags = symbol.flags;
              if (isReference && flags & SymbolFlags.Interface && !(flags & SymbolFlags.Class))
                note(symbol, 'interface', owner, entry.subpath);
              else if (isReference && flags & (SymbolFlags.Enum | SymbolFlags.EnumMember) && !inTemplateLiteral(node)) {
                note(flags & SymbolFlags.EnumMember ? symbol.parent : symbol, 'enum', owner, entry.subpath);
              } else if ((isReference || isQuery) && flags & SymbolFlags.Class)
                note(symbol, 'class', owner, entry.subpath);
              else if (isReference && flags & SymbolFlags.TypeAlias && ownerAlias && !nameable(ownerAlias)) {
                if (!aliasEdges.has(ownerAlias)) aliasEdges.set(ownerAlias, new Set());
                aliasEdges.get(ownerAlias).add(symbol);
              }
            }
            enqueue(symbol, symbol);
          }
        }
        ts.forEachChild(node, walk);
      };
      walk(declaration);
    }

    // 3. Unexported aliases on a cycle cannot be expanded inline.
    for (const start of aliasEdges.keys()) {
      const stack = [...(aliasEdges.get(start) ?? [])];
      const visited = new Set();
      while (stack.length) {
        const next = stack.pop();
        if (next === start) {
          note(start, 'recursive alias', start, entry.subpath);
          break;
        }
        if (visited.has(next)) continue;
        visited.add(next);
        stack.push(...(aliasEdges.get(next) ?? []));
      }
    }
  }

  const rows = [...findings].map(([symbol, { kind, referrers, entries: reachedFrom }]) => {
    const declaration = symbol.declarations.find(own);
    const sourceFile = declaration.getSourceFile();
    const { line } = sourceFile.getLineAndCharacterOfPosition(declaration.getStart());
    const name = publicName(symbol.name);
    // a clash is another type exported under this name from the same bundle (a subpath bundle's copy of a root type
    // is a separate declaration, and the subpath exports it under its own name)
    const clash = [...(exportedNames.get(name) ?? [])].some(
      (other) => other !== symbol && (other.declarations ?? []).some((d) => d.getSourceFile() === sourceFile),
    );
    return {
      name,
      kind,
      clash,
      at: `${relative(within, sourceFile.fileName)}:${line + 1}`,
      referrers: [...referrers].sort(),
      entries: [...reachedFrom].sort(),
    };
  });
  rows.sort((a, b) => a.at.localeCompare(b.at, 'en') || a.name.localeCompare(b.name, 'en'));
  return { rows, missingFiles };
}

function format(row) {
  const via = row.referrers.slice(0, 3).join(', ') + (row.referrers.length > 3 ? `, +${row.referrers.length - 3}` : '');
  return `${row.kind.padEnd(15)} ${row.name}${row.clash ? '  (COLLISION: another type is exported under this name)' : ''}  ${row.at}  <- ${via}  [${row.entries.join(' ')}]`;
}

function checkBuilt() {
  const sets = declarationEntries(PACKAGE);
  const dist = join(PACKAGE, 'dist');
  let ok = true;
  for (const [condition, entries] of Object.entries(sets)) {
    const absent = entries.filter((e) => !existsSync(e.file));
    if (!entries.length || absent.length) {
      console.error(
        `${TAG} ${condition}: declaration entries missing (${absent.map((e) => relative(PACKAGE, e.file)).join(', ') || 'none listed'}). Run \`pnpm build\` first.`,
      );
      ok = false;
      continue;
    }
    const { rows, missingFiles } = findUnnameable(entries, dist);
    if (missingFiles.length) {
      console.error(
        `${TAG} ${condition}: the compiler did not load ${missingFiles.map((f) => relative(PACKAGE, f)).join(', ')}`,
      );
      ok = false;
    }
    if (!rows.length) {
      console.log(
        `${TAG} ${condition}: OK — ${entries.length} entry points, every referenced interface, enum and class is exported`,
      );
      continue;
    }
    ok = false;
    const counts = {};
    for (const row of rows) counts[row.kind] = (counts[row.kind] ?? 0) + 1;
    console.error(
      `${TAG} ${condition}: ${rows.length} types reachable from the public declarations cannot be named by a consumer (${Object.entries(
        counts,
      )
        .map(([k, n]) => `${n} ${k}`)
        .join(', ')}):`,
    );
    for (const row of rows) console.error(`  ${format(row)}`);
  }
  if (!ok) {
    console.error(
      `${TAG} Export each type from the entry point that reaches it (src/index.ts, or the subpath's own entry) with a named \`export type { … }\`, under a name no other exported type uses.`,
    );
  }
  return ok;
}

/**
 * A planted bundle: an interface, an enum, a class, a recursive alias and a name collision that must fire; a type a
 * second entry point reaches only through the first entry's namespace, which must fire for that entry alone; six
 * controls that must not.
 */
function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), 'nameable-types-'));
  try {
    const file = join(dir, 'index.d.ts');
    writeFileSync(
      file,
      `interface Hidden { a: number }
interface Shown { b: Hidden }
interface ViaNamespace { c: number }
type Expanded = { d: number };
type Loop = { next?: Loop };
declare enum Colour { RED = 'RED' }
type ColourName = keyof typeof Colour;
type ColourValue = \`\${Colour}\`;
declare class Builder { private secret; }
declare function make(): Builder;
declare function helper(): Expanded;
declare const ns_inner: ViaNamespace;
declare namespace ns { export { ns_inner as inner, ViaNamespace } }
declare const outer_ns: typeof ns;
declare namespace outer { export { outer_ns as ns } }
interface Exported { e: Colour; f: ColourName; m: ColourValue; g: typeof helper; h: Loop; i: typeof make; j: Expanded }
type ShadowedName$1 = { k: number };
interface ShadowedName { l: number }
declare function shadow(): ShadowedName;
export { outer, shadow };
export type { Exported, Shown, ShadowedName$1 as ShadowedName };
`,
    );
    const sub = join(dir, 'sub.d.ts');
    writeFileSync(sub, "import { outer } from './index';\nexport declare const viaSub: typeof outer.ns.inner;\n");
    const { rows } = findUnnameable(
      [
        { subpath: '.', file },
        { subpath: './sub', file: sub },
      ],
      dir,
    );
    const got = Object.fromEntries(rows.map((r) => [r.name, r]));
    const expect = {
      Hidden: 'interface',
      Colour: 'enum',
      Builder: 'class',
      Loop: 'recursive alias',
      ShadowedName: 'interface',
      ViaNamespace: 'interface',
    };
    let ok = true;
    for (const [name, kind] of Object.entries(expect)) {
      if (got[name]?.kind !== kind) {
        console.error(`${TAG} self-test: expected ${kind} ${name} to fire, got ${got[name]?.kind ?? 'nothing'}`);
        ok = false;
      }
    }
    if (got.ViaNamespace && got.ViaNamespace.entries.join() !== './sub') {
      console.error(
        `${TAG} self-test: ViaNamespace fired for ${got.ViaNamespace.entries.join(', ')}, expected ./sub only`,
      );
      ok = false;
    }
    if (!got.ShadowedName?.clash) {
      console.error(`${TAG} self-test: expected ShadowedName to be flagged as a collision`);
      ok = false;
    }
    for (const name of ['Shown', 'Expanded', 'ColourName', 'ColourValue', 'Exported', 'ShadowedName$1']) {
      if (got[name]) {
        console.error(`${TAG} self-test: control ${name} fired (${got[name].kind})`);
        ok = false;
      }
    }
    if (rows.length !== Object.keys(expect).length) {
      console.error(
        `${TAG} self-test: expected ${Object.keys(expect).length} findings, got ${rows.length}:\n  ${rows.map(format).join('\n  ')}`,
      );
      ok = false;
    }
    console.log(
      `${TAG} self-test ${ok ? 'OK' : 'FAILED'} — ${Object.keys(expect).length} plants fired, 6 controls quiet`,
    );
    return ok;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The acceptance test, from the consumer's side: a project with `declaration: true` that re-exports the inferred
 * result and parameters of every public callable of every entry point, compiled with TypeScript 6 and 7 under
 * `node16` resolution, once as a CommonJS consumer (the `require` declarations) and once as an ES module consumer
 * (the `import` declarations). Any error fails it, so a probe that stopped compiling cannot pass by naming nothing.
 */
function probe() {
  const dir = mkdtempSync(join(tmpdir(), 'nameable-probe-'));
  const { name } = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
  try {
    mkdirSync(join(dir, 'node_modules'));
    symlinkSync(PACKAGE, join(dir, 'node_modules', name), 'dir');
    const entries = declarationEntries(PACKAGE).require;
    const program = ts.createProgram(
      entries.map((e) => e.file),
      {
        noEmit: true,
        skipLibCheck: true,
        types: [],
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
      },
    );
    const checker = program.getTypeChecker();
    const ident = /^[A-Za-z_$][\w$]*$/;
    const files = [];
    let callables = 0;
    entries.forEach((entry, index) => {
      if (entry.subpath.endsWith('.json')) return;
      const specifier = entry.subpath === '.' ? name : `${name}/${entry.subpath.slice(2)}`;
      const sourceFile = program.getSourceFile(entry.file);
      if (!sourceFile) return;
      const seen = new Set();
      const paths = [];
      const consider = (symbol, path, depth) => {
        const target = resolveAlias(checker, symbol);
        if (!target || depth > 4 || seen.has(target)) return;
        seen.add(target);
        if (target.flags & (SymbolFlags.Namespace | SymbolFlags.ValueModule)) {
          for (const member of checker.getExportsOfModule(target))
            if (ident.test(member.name)) consider(member, `${path}.${member.name}`, depth + 1);
          return;
        }
        if (!(target.flags & SymbolFlags.Value)) return;
        const declaration = target.valueDeclaration ?? target.declarations?.[0];
        if (!declaration) return;
        const type = checker.getTypeOfSymbolAtLocation(target, declaration);
        if (type.getCallSignatures().length) paths.push(path);
        if (target.flags & SymbolFlags.Function || depth > 2 || !(type.flags & ts.TypeFlags.Object)) return;
        for (const property of checker.getPropertiesOfType(type)) {
          if (!ident.test(property.name) || seen.has(property)) continue;
          seen.add(property);
          const propertyDeclaration = property.valueDeclaration ?? property.declarations?.[0];
          if (!propertyDeclaration) continue;
          const propertyType = checker.getTypeOfSymbolAtLocation(property, propertyDeclaration);
          if (propertyType.getCallSignatures().length) paths.push(`${path}.${property.name}`);
          else if (depth < 2 && propertyType.flags & ts.TypeFlags.Object && propertyType.getProperties().length)
            consider(property, `${path}.${property.name}`, depth + 1);
        }
      };
      const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
      for (const symbol of checker.getExportsOfModule(moduleSymbol))
        if (ident.test(symbol.name)) consider(symbol, `m.${symbol.name}`, 0);
      const lines = [
        `import * as m from '${specifier}';`,
        'type Fn = (...args: any[]) => any;',
        'declare function ret<F extends Fn>(f: F): ReturnType<F>;',
        'declare function par<F extends Fn>(f: F): Parameters<F>;',
      ];
      paths.forEach((path, i) =>
        lines.push(`/** ${path} */ export const r${i} = ret(${path});`, `export const p${i} = par(${path});`),
      );
      callables += paths.length;
      const file = `probe${index}.ts`;
      writeFileSync(join(dir, file), `${lines.join('\n')}\n`);
      files.push(file);
    });
    const tsconfig = {
      compilerOptions: {
        module: 'node16',
        moduleResolution: 'node16',
        target: 'ESNext',
        lib: ['ESNext'],
        declaration: true,
        emitDeclarationOnly: true,
        strict: true,
        skipLibCheck: true,
        types: [],
        rootDir: '.',
        outDir: 'out',
      },
      files,
    };
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2));
    console.log(`${TAG} probe: ${callables} public callables across ${files.length} entry points`);
    let ok = callables > 0 && files.length === entries.filter((e) => !e.subpath.endsWith('.json')).length;
    if (!ok) console.error(`${TAG} probe: generated ${callables} callables for ${files.length} entry points`);
    const compilers = [
      ['TypeScript 6', join(ROOT, 'node_modules/typescript/bin/tsc')],
      ['TypeScript 7', join(ROOT, 'node_modules/typescript7/bin/tsc')],
    ];
    for (const [format, type] of [
      ['CommonJS', 'commonjs'],
      ['ESM', 'module'],
    ])
      for (const [compiler, bin] of compilers) {
        const label = `${compiler}, ${format} consumer`;
        writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'probe', private: true, type }));
        if (!existsSync(bin)) {
          console.error(`${TAG} probe: ${bin} is missing`);
          ok = false;
          continue;
        }
        // a compile takes ~5 s; ten minutes turns a hung compiler into a failure instead of a stalled run
        const run = spawnSync(process.execPath, [bin, '-p', dir], {
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
          timeout: 600_000,
        });
        const output = `${run.stdout}${run.stderr}`;
        const naming = output
          .split('\n')
          .filter((l) => /error TS(2883|2742|4023|4025|4031|4058|4060|4078|4094)\b/.test(l));
        const other = output.split('\n').filter((l) => /error TS\d+/.test(l) && !naming.includes(l));
        const names = new Map();
        for (const line of naming) {
          const found = /(?:using name|reference to) '([^']+)'/.exec(line)?.[1] ?? line.replace(/^.*error /, '');
          names.set(found, (names.get(found) ?? 0) + 1);
        }
        console.log(
          `${TAG} probe ${label}: ${naming.length} naming errors (${names.size} types), ${other.length} other errors`,
        );
        for (const [type, count] of [...names].sort()) console.log(`  ${type} (${count})`);
        for (const line of other.slice(0, 10)) console.log(`  other: ${line}`);
        if (run.error) console.error(`${TAG} probe ${label}: ${run.error.message}`);
        if (naming.length || other.length || run.status === null || run.error) ok = false;
      }
    return ok;
  } finally {
    if (process.env.NAMEABLE_PROBE_KEEP) console.log(`${TAG} probe kept at ${dir}`);
    else rmSync(dir, { recursive: true, force: true });
  }
}

const args = process.argv.slice(2);
let ok;
if (args.includes('--self-test')) ok = selfTest() && (args.includes('--only-self-test') || checkBuilt());
else if (args.includes('--probe')) ok = probe();
else ok = checkBuilt();
process.exit(ok ? 0 : 1);

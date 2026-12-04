#!/usr/bin/env node
/**
 * verify:pack — pack the factory into a tarball, install it as a real
 * dependency in scripts/verify/fixtures/pack-test/, and run `tsc --noEmit`
 * against a smoke file that imports a representative slice of the public
 * surface.
 *
 * Catches `.d.ts` referencing internal paths that don't survive publish.
 * Runs in ~30s on a warm cache.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { REPO_ROOT } from '../lib/repoRoot.mjs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FACTORY_ROOT = resolve(__dirname, '../..');
const FIXTURE_SRC = join(FACTORY_ROOT, 'scripts/verify/fixtures/pack-test');
const PACKAGE_NAME = 'competition-factory';

function run(cmd, opts = {}) {
  // a deadline on every child: a pack or install that hangs fails the check instead of stalling it
  return execSync(cmd, { stdio: 'pipe', encoding: 'utf8', timeout: 1_200_000, killSignal: 'SIGKILL', ...opts });
}

function log(msg) {
  process.stdout.write(`[verify:pack] ${msg}\n`);
}

function fail(msg, err) {
  process.stderr.write(`[verify:pack] FAIL: ${msg}\n`);
  if (err) process.stderr.write(err.stdout || err.stderr || err.message || String(err));
  process.exit(1);
}

// 1. Build the factory so dist/ is current.
log('building factory dist…');
try {
  run('pnpm build', { cwd: FACTORY_ROOT, stdio: 'inherit' });
} catch (err) {
  fail('pnpm build failed', err);
}

// 2. Pack into a temp directory so we don't pollute the repo root.
const stage = mkdtempSync(join(tmpdir(), 'verify-pack-'));
log(`staging at ${stage}`);
let tarballPath;
try {
  const out = run(`pnpm pack --pack-destination "${stage}"`, { cwd: FACTORY_ROOT });
  // pnpm pack prints the tarball name on stdout; grab the .tgz from the stage dir for safety.
  const tarballs = readdirSync(stage).filter((f) => f.endsWith('.tgz'));
  if (tarballs.length !== 1) fail(`expected exactly one tarball, got ${tarballs.length} (${out.trim()})`);
  tarballPath = join(stage, tarballs[0]);
  // The published name: consumers install `competition-factory` (8.0.0 renamed it from `tods-competition-factory`).
  const { name, version } = JSON.parse(readFileSync(join(FACTORY_ROOT, 'package.json'), 'utf8'));
  if (name !== PACKAGE_NAME || tarballs[0] !== `${PACKAGE_NAME}-${version}.tgz`)
    fail(`expected ${PACKAGE_NAME}-${version}.tgz from a package named ${PACKAGE_NAME}, got ${tarballs[0]} (${name})`);
  log(`packed → ${tarballPath}`);
} catch (err) {
  fail('pnpm pack failed', err);
}

// 3. Copy fixture into stage, slot the tarball in, install, typecheck.
const fixture = join(stage, 'pack-test');
cpSync(FIXTURE_SRC, fixture, { recursive: true });
renameSync(tarballPath, join(fixture, 'factory-tarball.tgz'));

log('installing tarball as a real dependency…');
try {
  run('pnpm install --silent --ignore-workspace --config.confirmModulesPurge=false', { cwd: fixture });
} catch (err) {
  fail('pnpm install of packed tarball failed', err);
}

// The agent skills ship in the tarball: every skills/<name>/SKILL.md in the repository is in the installed package,
// byte for byte (scripts/copySkills.mjs copies them at build and pack time).
log('agent skills in the tarball and the installed package…');
try {
  const listing = run(`tar -tzf "${join(fixture, 'factory-tarball.tgz')}"`).split('\n');
  const skillsDir = join(REPO_ROOT, 'skills');
  const names = readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(skillsDir, entry.name, 'SKILL.md')))
    .map((entry) => entry.name);
  if (!names.length) throw new Error(`no skills/<name>/SKILL.md under ${skillsDir}`);
  for (const name of names) {
    if (!listing.includes(`package/skills/${name}/SKILL.md`))
      throw new Error(`the tarball lacks package/skills/${name}/SKILL.md`);
    const installed = join(fixture, 'node_modules', PACKAGE_NAME, 'skills', name, 'SKILL.md');
    if (!existsSync(installed)) throw new Error(`no ${installed} after install`);
    if (readFileSync(installed, 'utf8') !== readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8'))
      throw new Error(`the packed skills/${name}/SKILL.md differs from the repository's`);
  }
  const extra = listing.filter(
    (entry) => /^package\/skills\/[^/]+\/SKILL\.md$/.test(entry) && !names.includes(entry.split('/')[2]),
  );
  if (extra.length) throw new Error(`the tarball carries skills the repository does not: ${extra.join(', ')}`);
  log(`agent skills: ${names.length} packed and installed (${names.join(', ')})`);
} catch (err) {
  fail('agent skills did not ship in the tarball', err);
}

log('running tsc against smoke.ts…');
let tscOutput = '';
try {
  tscOutput = run('npx --no-install tsc -p .', { cwd: fixture });
  tscOutput += run('npx --no-install tsc -p tsconfig.async.json', { cwd: fixture });
} catch (err) {
  fail('tsc against tarball failed — dist .d.ts is referencing something that did not publish', err);
}
if (tscOutput.trim()) {
  process.stdout.write(tscOutput);
}

// 4. (Optional) actually require the dist at runtime to catch import-side regressions.
log('runtime require() smoke…');
try {
  run(
    "node -e \"const f = require('competition-factory'); if (!f.tournamentEngine || !f.syncEngine || !f.mocksEngine) { console.error('missing exports'); process.exit(1); } const schema = require('competition-factory/schema/tournament.schema.json'); if (!schema?.definitions?.MatchUpSchedule) { console.error('schema subpath did not publish, or lacks MatchUpSchedule'); process.exit(1); } const manifest = require('competition-factory/package.json'); if (!manifest?.version) { console.error('package.json subpath is not exported'); process.exit(1); }\"",
    {
      cwd: fixture,
    },
  );
} catch (err) {
  fail('require() smoke failed against tarball', err);
}

log('finishing-rounds subpath smoke (require + import)…');
// A consumer can bundle only its engine while loading governor namespaces directly from the package.
for (const [format, extension] of [
  ['cjs', 'cjs'],
  ['esm', 'mjs'],
]) {
  await build({
    stdin: { contents: "export { asyncEngine } from 'competition-factory'", resolveDir: fixture },
    outfile: join(fixture, `bareAsyncEngine.${extension}`),
    logLevel: 'error',
    platform: 'node',
    bundle: true,
    format,
  });
}
run('node governorRetirements.runtime.mjs', { cwd: fixture, env: { ...process.env, NODE_ENV: 'production' } });

run('node finishingRounds.runtime.mjs', { cwd: fixture });
run('node finishingRounds.runtime.mjs', { cwd: fixture, env: { ...process.env, NODE_ENV: 'production' } });

// The governors subpath, through the package's own `exports` map: require resolves the CJS shim,
// import resolves the ESM governors barrel. Both must carry the same governors as the root.
log('governors subpath smoke (require + import)…');
const subpathCheck = (sub, root) =>
  `if (typeof ${sub}.queryGovernor?.getParticipants !== 'function' || Object.keys(${sub}).length !== Object.keys(${root}.governors).length) { console.error('governors subpath does not match the root governors'); process.exit(1); }`;
try {
  run(
    `node -e "const sub = require('competition-factory/governors'); const root = require('competition-factory'); ${subpathCheck('sub', 'root')}"`,
    { cwd: fixture },
  );
  run(
    `node --input-type=module -e "import * as sub from 'competition-factory/governors'; import * as root from 'competition-factory'; ${subpathCheck('sub', 'root')}"`,
    { cwd: fixture },
  );
} catch (err) {
  fail('governors subpath smoke failed against tarball', err);
}

log('query footprint planner and engine guard (require + import)…');
try {
  for (const file of ['queryFootprints.runtime.cjs', 'queryFootprints.runtime.mjs']) {
    process.stdout.write(run(`node ${file}`, { cwd: fixture }));
  }
  process.stdout.write(
    run('node queryFootprints.runtime.cjs', { cwd: fixture, env: { ...process.env, NODE_ENV: 'production' } }),
  );
} catch (err) {
  fail('query footprint smoke failed against tarball', err);
}

// The score-entry-state subpath, as a consumer of the PACKED tarball meets it: its declarations under Node's own
// resolution in both formats with no DOM lib, then two score states held at once by `require` and by `import`, with no
// DOM. The CJS run also asserts that loading it loads nothing of the root bundle.
log('score-entry-state subpath smoke (types nodenext, require + import, no DOM)…');
try {
  const out = [
    run('npx --no-install tsc -p tsconfig.scoreEntryState.json', { cwd: fixture }),
    run('node scoreEntryState.runtime.cjs', { cwd: fixture }),
    run('node scoreEntryState.runtime.mjs', { cwd: fixture }),
  ].join('');
  process.stdout.write(out);
} catch (err) {
  fail('score-entry-state subpath smoke failed against tarball', err);
}

// Both package conditions, type declarations without DOM, and a browser bundle through the public exports map.
log('constants subpath smoke (types nodenext, require + import, packed browser bundle)…');
try {
  process.stdout.write(
    [
      run('npx --no-install tsc -p tsconfig.constants.json', { cwd: fixture }),
      run('node constants.runtime.cjs', { cwd: fixture }),
      run('node constants.runtime.mjs', { cwd: fixture }),
      run('node constants.runtime.cjs', { cwd: fixture, env: { ...process.env, NODE_ENV: 'production' } }),
    ].join(''),
  );
  const browser = await build({
    absWorkingDir: fixture,
    stdin: {
      contents:
        "import { matchUpStatusConstants } from 'competition-factory/constants'; console.log(matchUpStatusConstants.COMPLETED);",
      resolveDir: fixture,
    },
    bundle: true,
    write: false,
    metafile: true,
    platform: 'browser',
    format: 'esm',
    minify: true,
  });
  const inputs = Object.keys(browser.metafile.inputs).filter((p) => p !== '<stdin>');
  if (!inputs.length || inputs.some((p) => !p.replaceAll('\\', '/').includes('/dist/esm/constants/'))) {
    throw new Error(`packed constants browser graph escaped constants: ${inputs.join(', ')}`);
  }
  const bytes = browser.outputFiles[0].contents;
  log(
    `packed constants consumer: ${bytes.length} B min / ${gzipSync(bytes).length} B gzip; ${inputs.length} constants modules`,
  );
} catch (err) {
  fail('constants subpath smoke failed against tarball', err);
}

// 5. Clean stage.
if (!process.env.VERIFY_PACK_KEEP) {
  rmSync(stage, { recursive: true, force: true });
} else {
  log(`leaving stage in place (VERIFY_PACK_KEEP set): ${stage}`);
}

log('OK — published .d.ts compiles + dist requires + smoke runtime exports present');

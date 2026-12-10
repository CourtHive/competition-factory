# Factory verification suite

`pnpm verify` is the gate before every publish. It chains 29 checks (the `verify` script in `package.json`) that together cover compile, runtime, dist integrity, and security awareness. If any link in the chain fails, the suite exits non-zero and `prepublishOnly` blocks the release.

A further check, `verify:ecosystem`, runs downstream consumer tests against the in-tree factory but is **not** part of the chained `verify` script — it depends on sibling repos being checked out on disk, which isn't the case on CI runners. Run it explicitly (`pnpm verify:ecosystem`) when working locally, or use `pnpm verify:all` (= `pnpm verify && pnpm verify:ecosystem`) for the full sweep.

## What each check catches

| Step                       | Catches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Cost   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `verify:generated`         | a generated module (enum exports/constants, engine methods, method signatures) is stale; and `check:request-shapes` — a request shape reaching for bare `any` or bare `string` where a closed union exists; and `verify:any-count` — a directory gaining `any`; and `verify:constant-names` — a test using a constant's NAME as its value                                                                                                                                                                                                                                       | ~2 s   |
| `verify:types`             | type errors anywhere in `src`, test files included (`tsconfig.tests.json`); and `verify:implicit-any` — a directory gaining implicit `any`                                                                                                                                                                                                                                                                                                                                                                                                                                      | ~25 s  |
| `verify:lint`              | style + cognitive-complexity violations; zero-warnings rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | ~5 s   |
| `verify:layers`            | a runtime import into a higher layer that `baseline/layers.json` does not hold (a type-only one that `baseline/layers-types.json` does not hold), or a baseline entry the source no longer has (lower it in the same PR); a production file outside every layer; an internal import that resolves to nothing                                                                                                                                                                                                                                                                    | ~1 s   |
| `verify:exit-tenant`       | a file in `src/` reaching for `matchUpStatusCodes`, the positional array of records written before 8.0.0 that nothing writes or reads to decide. Allowlisted by FILE, with a reason each, and a stale entry fails so the list ratchets down                                                                                                                                                                                                                                                                                                                                     | ~0 s   |
| `verify:outcome-spec`      | outcome v2 deciding by a name its spec does not state: every `Route` id named in `outcome-pipeline.md` § 3, every refusal row `refusals.ts` raises a row of § 2 (outcome v2 executor plan G5); `--self-test` first                                                                                                                                                                                                                                                                                                                                                              | ~0 s   |
| `verify:coverage`          | regressions below `95/97/87/97.5` statements/functions/branches/lines                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | ~100 s |
| `verify:coverage-headroom` | a change spending more than 25 items of margin before the coverage floor; always prints headroom per metric                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | ~0 s   |
| `verify:hydrations`        | a `setMatchUpStatus` asking the draw for more than v1 did: per census arm, the total and worst draw hydrations and `getMatchUpsMap` builds, under `v1`, `v2` (each call v1 + 1 hydration, the v2 view) and `differential` (v1 + 2: the view and one post-call read; the TEAM lines arm +1 more for a dual's second view until S1) (outcome v2 executor plan G3)                                                                                                                                                                                                                 | ~3 min |
| `verify:server`            | NestJS-style server specs (`pnpm test:server` — vitest, `vitest.server.config.mts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | ~7 s   |
| `verify:audit`             | high or critical `pnpm audit` advisories in **every** lockfile (package + `documentation/`), minus entries in `audit-waivers.json`; a waiver matching no open advisory also fails                                                                                                                                                                                                                                                                                                                                                                                               | ~10 s  |
| `verify:build`             | the full prod build produces `dist/` (run after the above so a tiny lint/type fix re-runs the cheap stuff first)                                                                                                                                                                                                                                                                                                                                                                                                                                                                | ~13 s  |
| `verify:publint`           | `publint --strict --level warning` — package.json `exports` correctness, per-format type declarations, `sideEffects` / `type` hints, tarball contents match `files` field                                                                                                                                                                                                                                                                                                                                                                                                       | ~6 s   |
| `verify:runtime`           | "compiles but doesn't run" — CJS + ESM smoke against the built dist                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | ~3 s   |
| `verify:bundle-size`       | a file in `dist/` grew beyond +10 % vs baseline                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | ~1 s   |
| `verify:consumer-bundle`   | what a CONSUMER bundles, built from `dist/esm` with esbuild (minify, ESM, gzip): seven fixtures, from bare `syncEngine` to TMX's import union, may grow +10 % vs baseline and +15 % vs the last release (anchor); the narrow ones must also stay under a share of `tournamentEngine` (shake ceilings). A failure names the source areas that grew                                                                                                                                                                                                                               | ~1 s   |
| `verify:constants`         | Constants-only source, built ESM browser graph, CJS sourcemaps and self-contained declarations; seven forbidden dependency/host plants plus an erased-type positive control. `verify:pack` checks both package conditions, no-DOM types, root constants parity and packed browser bundle bytes.                                                                                                                                                                                                                                                                                 | ~1 s   |
| `verify:score-entry-state` | `competition-factory/score-entry-state` reaches only score-entry and scoring code: every module of its source graph, its built ESM (whole namespace and a minimal consumer, browser bundle, no `document`/`window`/`process`/`require(`), its CJS bundle's sources and its `.d.ts` imports, against an allow-list of areas and a named forbidden list (global state, engines, governors, the root barrel, `async_hooks`, the tools that read engine state). `--self-test` plants each forbidden import and asserts it fires                                                     | ~1 s   |
| `verify:surface`           | a public export was removed (breaking) or signature drifted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | ~1 s   |
| `verify:nameable-types`    | a public declaration reaching an interface, enum or class (or a recursive type alias) that no entry point exports, so a consumer emitting declarations cannot print what it infers (TS2883 / TS4023); then a consumer probe re-exports the inferred result and parameters of every public callable under TS 6 and 7, as a CJS and an ESM consumer, and must compile clean. `--self-test` first. See [below](#verifynameable-types)                                                                                                                                              | ~15 s  |
| `verify:deprecations`      | a `@deprecated` tag missing from, or unexpected in, the PACKED declarations: `postbuild.mjs` injects one per scheduled-for-removal route of the transition manifest and per positional guard-list name (governor namespace members and `MethodSignatures` entries), on `utilities` and on the five long-deprecated aliases; also checks each named replacement resolves, and runs an editor probe (TypeScript language service, ESM / CJS / node10) that the strike-through fires and does not leak to `tools`. `--self-test` first, plus a negative control on the packed text | ~10 s  |
| `verify:pack`              | the published `.d.ts` references an internal path that didn't get packed; runtime `require()` smoke after `npm install` of the tarball                                                                                                                                                                                                                                                                                                                                                                                                                                          | ~30 s  |

Total: ~3 minutes warm. The chain is ordered so cheap fail-fast checks run first.

`verify:ecosystem` (~60 s) sits outside the chain and is documented in [Opt-in checks](#opt-in-checks) below.

## When to run

| Situation                                       | Command                                                                                      |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Quick sanity during a session                   | `pnpm check-types && pnpm lint`                                                              |
| Before a commit that touches the public surface | `pnpm verify:types && pnpm verify:surface && pnpm verify:pack`                               |
| Before publish (anything)                       | `pnpm verify` — happens automatically via `prepublishOnly`                                   |
| Investigating a regression                      | `pnpm verify:ecosystem --only=TMX,courthive-public` (single repo at a time)                  |
| Updating a baseline after intentional changes   | `pnpm verify:surface -- --update-baseline` or `pnpm verify:bundle-size -- --update-baseline` |

## Baselines

The baselines live under `scripts/verify/baseline/`:

- **`surface.txt`** — sorted list of every public export name. Surface drift is computed by set diff against this file. Regenerate after intentional surface changes with `pnpm verify:surface -- --update-baseline`.
- **`bundle-size.json`** — `{ rawBytes, gzipBytes }` per published file. Growth-budget is +10 % per file by default; override with `--budget=N` (decimal).
- **`consumer-bundle.json`** — per consumer fixture: raw + gzip of the bundled output, its module count, and its minified bytes per source area (from the esbuild metafile). +10 % by default (`--budget=N`); the areas let a failure say what was pulled in. `verify:bundle-size` cannot see this: when a governor starts importing a generator, the published files grow by one export line, because the generator was already in them. Raising it takes a reason: `pnpm verify:consumer-bundle -- --update-baseline --reason="..."`, which must name every area that grew by 2 KB or more and is stored beside the numbers (`acknowledged`). `--seed-new --reason="..."` adds a new fixture without re-measuring the others. The shake ceilings in the script are not in any baseline, so no flag raises them.
- **`consumer-bundle-anchor.json`** — each consumer fixture's raw + gzip at the last factory release (`release`, `commit`). A fixture may not grow more than +15 % past it, raw or gzip, whatever the baseline says: `--update-baseline` never writes this file, so acknowledgements between two releases cannot add up past the anchor budget. A fixture added since the release is anchored where it starts (`seeded`, written by `--seed-new` or `--update-baseline`). See [Resetting the consumer-bundle anchor](#resetting-the-consumer-bundle-anchor).
- **`coverage-headroom.json`** — items of margin per metric before the coverage floor. A change may spend 25 by default (`--budget=N`); accept a new margin with `node scripts/verify/coverage-headroom.mjs --update-baseline`. Percentages hide how close the floor is — 95.09 % against a 95 floor was **39 statements** out of 43,284 — so this tracks the number in items.
- **`hydrations.json`** — v1's draw hydrations and `getMatchUpsMap` builds per census arm (`calls`, `total`, `worst`); may only fall. Lower it with `PIPELINE_HYDRATIONS=1 HYDRATIONS_UPDATE=1 TZ=UTC pnpm exec vitest run src/tests/mutations/exitPropagation/pipelineCost.test.ts`; a rise is written only with `HYDRATIONS_ACCEPT_RISE=1` as well.
- **`any-count.json`** — `any` per directory in non-test `src`; it may only fall (`verify:any-count`, below).
- **`public-types.json`** — per public member (engine method, `tools` / `availability` function, exported model type), its
  count of `any` and index signatures by category; it may only fall (`verify:public-types`, below).
- **`tsc-implicit-any.json`** — implicit `any` (TS7xxx) per directory in non-test `src`; may only fall (`verify:implicit-any`, below).

All of them are tracked in git so the budget travels with the code.

## Modes worth knowing

### `verify:surface` against npm

By default the baseline is the local `surface.txt`. To compare against a real published version:

```sh
node scripts/verify/surface.mjs --baseline=npm           # vs @latest
node scripts/verify/surface.mjs --baseline=npm@4.2.0     # vs a specific tag
```

This is the right mode for "did my upcoming release break a previously published surface?"

### `verify:pack` debugging

If a packaged-tarball failure isn't immediately reproducible:

```sh
VERIFY_PACK_KEEP=1 pnpm verify:pack
```

leaves the staged directory in `/tmp` so you can inspect what was actually installed + what `tsc` saw.

## Opt-in checks

### `verify:ecosystem`

Walks sibling consumer repos (TMX, courthive-components, pdf-factory, …) and runs each one's test suite against the in-tree factory build. Only meaningful when the siblings are checked out next to `factory/` on disk; on a CI runner all consumers report "missing" and the script no-ops. Kept out of the chained `verify` script for that reason.

```sh
pnpm verify:ecosystem
pnpm verify:all                                          # = verify + verify:ecosystem
node scripts/verify/ecosystem.mjs --only=TMX,courthive-public
node scripts/verify/ecosystem.mjs --skip=scoringVisualizations
node scripts/verify/ecosystem.mjs --build-factory        # rebuild dist before sweeping
```

### `verify:declarations`

The declaration-diff gate of the type-graph split.
`scripts/verify/declarations.mjs` builds the three declaration bundles rollup ships (root, `constants`,
`score-entry-state`) for the working tree and for `git merge-base HEAD origin/dev`, fingerprints every export
(its declaration plus every top-level declaration it reaches, printed canonically) and reports exports added,
removed and changed, with the declarations behind the changes.

- **Base build.** The merge base is checked out with `git worktree add --detach` into a temporary directory that
  borrows this checkout's `node_modules` by symlink (nothing is installed), built in parallel with HEAD, and
  removed afterwards, on failure and on Ctrl-C too. About 9 s for both builds on an M-series Mac.
- **Normalizations.** rollup's `$n` collision suffixes are stripped; names that still collide get a hash of their
  own text; union and intersection members are sorted; synthesized namespace aliases (`type ns_X = X`) are
  transparent; comments, and the public name of an `x as Y` export specifier, are ignored. Function overloads keep
  source order. A byte diff cannot do this job: an import-graph change with no semantic change rewrites tens of
  thousands of lines.
- **`--self-test`** runs on synthetic bundles in about 0.1 s. It pins each normalization (reorder, renumber, swapped
  collisions, alias, comments, specifier name: 0 changed) and the controls that must fire (a field made required,
  an export added and removed, an overload reorder, a reference moved between colliding names).
- **Modes.** `--mode required` (the default) exits 1 on any change; `--mode informational` always exits 0 and
  appends the report to `$GITHUB_STEP_SUMMARY`. CI runs it after `verify:surface` on every PR: required when the
  head branch starts with `type-split/`, informational otherwise.
- **Other bases.** `--base <ref>` picks another ref to take the merge base with; `--base-dts <dir>` / `--head-dts
  <dir>` compare already-built bundles instead (for example an unpacked npm tarball's `dist` before a release).
  `--out <dir> --dump <Export>` keeps the bundles and writes that export's canonical closure, base and head.

It is not in the `verify` chain: that chain is `prepublishOnly`, which runs on `master`, where a merge base
with `dev` says nothing about the release.

## CI

`.github/workflows/verify.yml` runs the `verify` chain on every PR + push to master, across the Node version matrix declared in `package.json#engines.node`. The job is skipped on release-please merge commits (CHANGELOG/version-only changes that don't need re-verification). The surface and bundle-size baselines participate in the same diff so updates are reviewable.

`.github/workflows/npm-publish.yml` installs the workspace with `pnpm install --frozen-lockfile` at the root, runs `lint` + `check-types` + `build` at tag-time, proves the tag's tree was verified (`verify:verified-release`), runs `verify:release`, then publishes with `pnpm publish --ignore-scripts`. pnpm rewrites the `workspace:` ranges in the packed manifest; `prepublishOnly` (= `pinst --disable && pnpm verify`) guards only a manual local publish.

## Adding a new check

1. Add a script at `scripts/verify/<name>.mjs`. Follow the convention: `[verify:<name>] ${msg}` for logs, exit 1 on failure with a clear "what to do" line.
2. Wire it into `package.json#scripts` as `verify:<name>` and append to the `verify` chain.
3. Document it in the table at the top of this file.
4. If it introduces a baseline file, save it under `scripts/verify/baseline/` and add a `--update-baseline` flag for intentional changes.

## `verify:nameable-types`

`scripts/verify/nameableTypes.mjs`. Needs `dist/`.

A consumer that emits declarations prints every type it infers from a factory call. TypeScript can print an
interface, an enum or a class only by a name some entry point exports; a non-recursive type alias and `typeof` a
function it expands inline. The 8.0.0 declarations reached 220 types a consumer could not name (the probe below hit 76 of them, in 469
errors), so a call as plain as `tools.entries.getEntryFeeRange(...)` could not be re-exported without writing its result
type out by hand.

- **Static check.** For the `import` and the `require` declaration sets the `exports` map names, it collects what a
  consumer can name: the top-level exports of every entry point, and, per entry point, the namespace exports below
  its own exports (TypeScript reaches `availability.Block` only from a file that imports the root). It then walks
  every declaration reachable from each entry's exports and reports each interface, enum used as a type, class, and
  unexported self-referencing alias it cannot name, with the entry points that reach it. A missing type whose name
  the same bundle already exports for another type is flagged as a collision: export it under a distinct name (the
  scoring mirrors use a `Scoring` prefix).
- **Consumer probe** (`--probe`). A throwaway project with `declaration: true` that, for every public callable of
  every entry point, exports `ret(f)` and `par(f)` (its inferred result and parameters), compiled with TypeScript 6
  and 7 under `node16` as a CommonJS and as an ES module consumer. Any error fails it, and so does a probe that
  generated nothing. `NAMEABLE_PROBE_KEEP=1` keeps the project.
- **`--package <dir>`** runs either against another built package, for example an unpacked tarball.
- **The rollup alias.** rollup-plugin-dts writes a namespace's type member as `type ns_X = X` and exports the alias;
  TypeScript cannot name `X` through it. `postbuild.mjs` points each such namespace export (and a namespace's
  classes and enums) at the declaration itself (`scripts/lib/namespaceTypeExports.mjs`).
- **Fixing a failure.** Export the type with a named `export type { … }` from the entry that reaches it:
  `src/index.ts` for the root and the `tools/*` subpaths (which re-export the root), the subpath's own entry module
  otherwise.

One consumer configuration it does not cover, because no package can fix it: TypeScript 6 with
`"module": "commonjs"` and `moduleResolution` unset (it defaults to `bundler`), with the package installed through a
symlinked store such as pnpm's, resolves the `require` declarations but generates import paths against the `import`
ones, so every inferred factory type fails with TS2883. `node16` resolution or TypeScript 7 does not.

## `check:request-shapes` — the request-shape typing guard

Part of `verify:generated`. The factory types its DOMAIN data rigorously; this asserts the same of
its REQUEST shapes — exported types named `*Args`, plus the `*Profile` sub-objects they nest — and,
for rule 1, of the first parameter of every engine method in `MethodSignatures`.

Two rules:

1. **no bare `any`** — an index signature to `any` is the deliberate open-map idiom and is exempt;
2. **no bare `string`** where a closed union already types a field of that name elsewhere under
   `src/types/`.

The union registry is **derived** from how the types already annotate each field, not hand-listed, so
a new enum is covered automatically. A field name claimed by two different closed unions is dropped
rather than arbitrated — `status` means one thing on a practice registration and another as a
publish-state key, and a union that is wrong is worse than no union.

What rule 2 does **not** cover: a field is protected only if some other declaration names it with a
closed union. `SeedingProfile.positioning` is the only site naming `positioning`, so a regression
there to `string` would take its own source of protection with it. Rule 1 still covers it against
`any`. Closing that gap would need a hand-maintained field-to-union list — the exact artifact whose
drift motivated `check:enum-exports`.

The engine-method pass resolves each signature through the type checker, because each entry wraps
`typeof sourceFn` and the keys a caller passes only exist once the compiler has expanded it. A key is
flagged when it resolves to exactly `any` or `any[]`: declared so, untyped in a destructured parameter,
or reached through a shared Args type or an alias.

**The allowlist is half the point.** `requestShapes.allow.json` enumerates every field that cannot be
typed today with a one-line reason, so the debt is countable instead of invisible. An entry matching
nothing **fails** the run, the same stale-waiver rule `verify:audit` applies to advisories. The
engine-method keys still typed `any` are listed under `methodParams` (`method.key`, each with a code
from `methodParamReasons`). That list is a ratchet: it may only shrink, since a typed key that
regresses to `any` is not on it.

`pnpm check:request-shapes:self-test` asserts that both rules, the polysemy rule and the engine-method
pass actually FIRE,
and runs immediately before the real check in `verify:generated`. A guard measured at zero that has
never been shown to fail is indistinguishable from a scan that matches nothing.

## `verify:any-count` — `any` may only go down

`scripts/verify/anyCount.mjs` counts `: any`, `: any[]`, `as any`, `<any>` and bare `any[]` per directory
(non-recursive) in non-test `src`, and fails when a directory rises above
`scripts/verify/baseline/any-count.json`, or a directory missing from it holds any at all. Comments, test
files and `Record<string, any>`-style open maps are not counted. `no-explicit-any` is off in this repo, so
this ratchet is the only thing holding the count.

- `pnpm verify:any-count --update-baseline` writes LOWER counts after you remove `any`.
- It refuses to write a rise. `--accept-rise` records one deliberately, so it shows up as a reviewed line
  in the baseline diff, never silently.
- `pnpm verify:any-count --self-test` proves it fires on a rise and stays quiet on a fall.

## `verify:public-types` — the public type surface may only get tighter

`scripts/verify/publicTypes.mjs`, run by `verify:types`. It reads what a consumer sees, through the type checker: every
member of `FactoryEngineTyped`, every function of `tools` and `availability` (one namespace level deep) and every
exported interface and type alias of `src/types`. Each loose member gets a count per category: the
`(...args: any[]) => any` `fallback`; `param:any`, `param:keys` and `param:index` for the first parameter (depth 1);
`ret:any`, `ret:keys` and `ret:index` for the result (depth 2, through arrays and unions); `type:any` and `type:index`
for a model type (depth 1). The shared result envelope's `context` (`ResultType.context`) is one declaration, so it is
counted once, on `types.ResultType`, and not again on every method that returns `ResultType & { … }`; an index or
`any` on a method's own success shape still counts on that method. It fails when a count rises above `baseline/public-types.json`, or a member absent from it
is loose at all. A fall passes; lower the baseline with `node scripts/verify/publicTypes.mjs --update-baseline`, which
refuses a rise unless `--accept-rise` is also given. `--self-test` plants a program with one looseness per category.

`verify:any-count` cannot see this: one shared shape (a result's `info: any`, an index signature on a hydrated
matchUp) reaches hundreds of methods from one line of source, and a public type loosened after a major can only be
tightened again in the next one.

## `verify:layers` — imports into a higher layer may only go down

`scripts/verify/layers.mjs` assigns every production file in `src/` a layer by the longest matching path prefix
(the table is `LAYERS` in the script): contracts 0, primitives 1,
formats 2.1, scoring 2.2, domain helpers 2.3, queries 3, mutations 4, generators 5, assemblies 6. A runtime import
(static, re-export, literal `import()`/`require()`; type-only forms excluded) into a higher layer is a violation.
Production code importing a test harness or the dev server (`src/tests/`, `src/server/`) is one too: shipped
code must not live there.

The same walk counts type-only edges into a higher layer as a second ratchet: `import type`, `export type`
(`export type *` too), a statement whose every named binding is `type`-qualified, and every `import('...')` type
node, `typeof import('...')` included. A type edge upward pulls the higher layer into every type-check program
that loads the file, which is what the type-graph split removes. It holds everywhere, not only from contracts.

`scripts/verify/baseline/layers.json` holds every violating runtime import as `from -> to` with its count, and
`scripts/verify/baseline/layers-types.json` every violating type-only one; both ratchet by the rules below.

- A key above its baseline fails, so a new violation fails even when another was removed and the total holds.
- A baseline key the source no longer has fails: run `node scripts/verify/layers.mjs --update-baseline` in the PR
  that removes it. It refuses to write a rise unless `--accept-rise` is given.
- A file outside every layer fails (give its directory a layer in `LAYERS`), and so does an internal import that
  resolves to nothing, since an edge the check cannot see is a violation it cannot count.
- `--list` prints every violation of each pass grouped by layer pair; `--self-test` plants violations (each
  type-only form among them) and asserts each fires, and that type edges down and sideways stay quiet.

## `verify:constant-names` — a test must use a constant's value, not its name

`scripts/verify/constantNames.mjs` fails on a quoted string in a `*.test.ts` that is the NAME of an
`export const NAME = '…'` in `src/constants/`, is not the value of any such constant, and is never written as a
quoted string in non-test `src`. `REMOVE_ASSIGNMENT` is `'REMOVE'`: two lucky-loser tests matched
`'REMOVE_ASSIGNMENT'`, found nothing, and passed for six months without calling the method (#5457), and the same
sweep found three topic-priority tests and a ranking test with the same mistake.

- A deliberate use (junk input, a spelling test, a scan for identifiers) goes in
  `scripts/verify/constantNames.allow.json` under the test's path, with the reason; the `*` key allows a literal
  in every test file.
- `pnpm verify:constant-names` runs `--self-test` first, which proves it fires on a name and stays quiet on a
  value, a code the source uses, a comment and an allowed entry.

## `verify:implicit-any` — a tsc count that may only go down

`scripts/verify/tscRatchet.mjs`, run by `verify:types` after `tsc --noEmit`.

- **`verify:test-types` (retired 2026-10-25)** held each test file's tsc errors from rising while test files
  were excluded from the type check (a deliberate error in `src/tests/forge/typedSignatures.test.ts` produced
  0 errors, measured 2026-10-07). It started at 873 errors in 124 files and reached 0; `check-types` and
  `verify:types` now compile `tsconfig.tests.json`, so a test-file type error fails outright.
- **`verify:implicit-any`** compiles `tsconfig.json` with `--noImplicitAny` and counts TS7xxx errors per
  directory against `baseline/tsc-implicit-any.json` (7,776 at the start). It closes the gap
  `verify:any-count` leaves: removing an explicit `x: any` by leaving `x` unannotated passes that check.

It follows `verify:any-count`'s rules: a rise, or a new key with errors, fails; `--update-baseline` writes
lower counts and refuses a rise unless `--accept-rise`; a tsc run that exits non-zero with no parsable
error fails rather than reading as clean. `node scripts/verify/tscRatchet.mjs --self-test` proves the
parsing and the rise rule.

## Resetting the consumer-bundle anchor

The anchor moves at a release and only then. After a release is published and its back-merge PR has
merged into `dev`, on a branch from `dev`:

```bash
# from packages/competition-factory; the anchor checkout sits beside the repository, outside packages/
git worktree add --detach ../../../anchor-vX.Y.Z vX.Y.Z    # the release tag
(cd ../../../anchor-vX.Y.Z && pnpm install --frozen-lockfile && pnpm build)
pnpm build
pnpm verify:consumer-bundle -- --set-anchor=../../../anchor-vX.Y.Z/packages/competition-factory
git worktree remove ../../../anchor-vX.Y.Z
```

`--set-anchor` takes the release checkout's PACKAGE directory, the one holding its `package.json` and
`dist`: `packages/competition-factory` in a release made after the workspace layout move, the checkout's
root for a tag from before it (7.46.0 and earlier), where the package sat at the repository root.

`--set-anchor` refuses a checkout whose `HEAD` is not exactly the tag `v<version>` of its own
`package.json`. It bundles every fixture from that checkout's `dist` with this branch's fixtures and
esbuild, so the anchor and the gate measure the same way; a fixture the release cannot build (it
imports something added since) is anchored on the current build and marked `seeded`. Commit
`scripts/verify/baseline/consumer-bundle-anchor.json` alone, with the tag in the subject, and open it
as its own PR. The back-merge PR body links here.

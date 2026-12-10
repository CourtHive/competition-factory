---
title: Installation
---

## Requirements

- **Node.js 24 or later** for server-side and build-time use (`engines.node` is `>=24`).
- No runtime dependencies: installing the factory adds one package.
- TypeScript declarations ship with the package; there is no `@types` package to add.

## Add to a project

```sh
pnpm add competition-factory
# - or -
yarn add competition-factory
# - or -
npm i competition-factory
```

From 8.0.0 the package is `competition-factory`; 7.51.0 was the last release published as `tods-competition-factory`,
and every 7.x version stays installable under that name. To upgrade an application from 7.x, follow
[Migration to 8.0.0](./migration-8.0.0.md).

## Include in a project

The package ships both an ES module build and a CommonJS build, and the right one is chosen from how it is loaded.

```ts
// ES modules
import { tournamentEngine, mocksEngine, tools } from 'competition-factory';
```

<!-- docs-fences:partial — CommonJS require(); the gate runs fences as ES modules, and the ESM fence above imports the same names -->

```ts
// CommonJS
const { tournamentEngine, mocksEngine, tools } = require('competition-factory');
```

Named imports are preferred over `import * as factory`: the package declares no side effects, so a bundler keeps only
what is imported.

### Entry points

| Import                                              | What it provides                                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `competition-factory`                               | Engines, governors, `tools`, fixtures, constants, enums and types                  |
| `competition-factory/constants`                     | Named constants only, without loading engines, global state or fixtures            |
| `competition-factory/governors`                     | The governors alone, for assembling a [custom engine](./engines/custom-engines.md) |
| `competition-factory/tools/<domain>`                | One domain of the stateless [tools](./tools/tools-overview.md), without an engine  |
| `competition-factory/score-entry-state`             | A headless [score-entry state engine](./scoring-engine/score-entry-state.md)       |
| `competition-factory/schema/tournament.schema.json` | The JSON Schema of a tournament record                                             |
| `competition-factory/package.json`                  | The package manifest, for tools that read the installed version                    |

The tools domains are `draws`, `entries`, `formats`, `matchUps`, `officiating`, `publishing`, `rankings`,
`sanctioning`, `scoring` and `seasons`.

For a constants-only consumer, use the dedicated subpath (ESM and CommonJS with their own declarations):

```ts
import { matchUpStatusConstants, entryStatusConstants } from 'competition-factory/constants';
```

It exports the same named constants as the root constants namespace. Existing root imports and `factoryConstants`
remain available. Policies and scoring-format fixtures are separate and are not part of this subpath.

```ts
import { scoreGovernor, drawsGovernor } from 'competition-factory/governors';
```

Only these entry points are supported. Paths inside `dist/` are not part of the package's interface.

### Type declarations

Every interface, enum and class that a public method returns or accepts is exported by name, from the root or from
the entry point that reaches it, so a project that emits declarations (`declaration: true`) can let TypeScript infer
a result and still print it in its own `.d.ts`:

```ts
import type { EntryFeeRange, ScoringMatchUp } from 'competition-factory';
```

Where a scoring-module shape shares a name with a tournament-model type, the scoring shape carries a `Scoring` prefix
(`ScoringMatchUp`, `ScoringSide`, `ScoringParticipant`); the unprefixed name is the tournament-model type. A type
reached through a namespace (`availability.Block`) is exported by that namespace too. The
`competition-factory/finishing-rounds` and `competition-factory/score-entry-state` entry points export the model
types their functions use.

TypeScript 6 has one configuration in which no package type can be printed: a CommonJS project (`"module": "commonjs"`)
that leaves `moduleResolution` unset, so it defaults to `bundler`, with the package installed through a symlinked
store such as pnpm's. TypeScript resolves the CommonJS declarations but looks for the ES module ones when it writes an
import path, and declaration emit reports TS2883 for every inferred factory type. Set `"module": "node16"` (or
`nodenext`), or emit declarations with TypeScript 7, which resolves both the same way.

## Check the installation

```ts
import { askEngine } from 'competition-factory';

askEngine.version(); // the installed version, e.g. '8.0.0'
```

## A first tournament

The [mocks engine](./testing/mocks-engine-getting-started.md) generates a complete tournament record, which an engine
then holds as its state:

```ts
import { mocksEngine, tournamentEngine } from 'competition-factory';

const { tournamentRecord } = mocksEngine.generateTournamentRecord({
  drawProfiles: [{ drawSize: 8 }],
});

tournamentEngine.setState(tournamentRecord);

const { matchUps } = tournamentEngine.allTournamentMatchUps();
console.log(matchUps.length); // 7
```

## Where next

- [Mutation Engines](./engines/mutation-engines.md): which engine to use on a client and on a server.
- [Engine Methods](./engines/engine-methods.md): how methods are called and what they return.
- [Governors](./governors/governors-overview.md): the methods, grouped by what they act on.
- [Migration to 8.0.0](./migration-8.0.0.md): what changes for an upgrade from 7.x.

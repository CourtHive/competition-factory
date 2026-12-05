# Website

This website is built using [Docusaurus](https://docusaurus.io/), a modern static website generator.

## Installation

The site's demos import `competition-factory` and `@courthive/competition-catalogue` from this repository
(`link:` dependencies), so they run the code being documented. Both resolve through their built `dist`: build them
from the repository root before starting or building the site, and again after changing their sources.

```console
pnpm install
pnpm --dir packages/competition-factory build
pnpm --dir packages/competition-catalogue build
cd documentation
pnpm install
```

## Local Development

```console
pnpm start
```

This command starts a local development server on port 3030 and opens a browser window. Most changes are reflected live without having to restart the server.

## Build

```console
pnpm build
```

This command generates static content into the `build` directory and can be served using any static contents hosting service.

## Editing the 8.0.0 migration guide

Edit the Markdown file for the affected area in `docs/_migration-8/`. The public page in
`docs/migration-8.0.0.md` lists those parts in reading order. A part can appear beside a different area on the page,
so a batch can update its own file while keeping the existing order and anchors. Write links relative to the public
page. For a governor table, put hand-written migration notes below its end marker. The table generator preserves them.
Run `node packages/competition-factory/scripts/generateMigrationByGovernor.mjs --check` from the repository root to
check the tables. Both the docs build and the migration checks assemble the same Markdown.

## Deployment

From the repository root:

```console
pnpm docs:publish
```

That is the canonical form and the one to reach for — it wraps the underlying command, so there are no environment variables to remember:

```console
cd documentation && GIT_USER=CourtHive USE_SSH=true pnpm docpub
```

Either builds the website and pushes it to the `gh-pages` branch, which is what GitHub Pages serves. Note the script is `docpub`, not `deploy`.

This README is not part of the built site, so changing it does not require a republish.

<!-- part: package -->

### Packaging

- **The package is `competition-factory`.** 7.51.0 is the final release of `tods-competition-factory`. Every published 7.x version stays installable, and 7.x is not maintained after 8.0.0.
- **Change the import specifier.** Replace `tods-competition-factory` with `competition-factory` in `package.json` and in every `import`, `require` and dynamic `import()`: `import { tournamentEngine } from 'competition-factory'`. Subpaths keep their names under the new package: `competition-factory/constants`, `/governors`, `/tools/<domain>`, `/score-entry-state`, `/finishing-rounds`, `/schema/tournament.schema.json` and `/package.json`. The rename itself changes nothing else; the other 8.0.0 changes are in this guide. [#6782](https://github.com/CourtHive/competition-factory/pull/6782/commits/ce2b2c05020c7dbc268d74970600afaa9e556187).
- **Named catalogue formats and organisation policies move to `@courthive/competition-catalogue`, as templates.** Their policy exports are renamed from `POLICY_` to `TEMPLATE_`. The factory keeps its own defaults and the provider-neutral presets. See [The resource catalogue](#the-resource-catalogue).

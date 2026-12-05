# Changelog

## 0.1.0 (2026-12-05)


### ⚠ BREAKING CHANGES

* install and import competition-factory instead of tods-competition-factory (`import { tournamentEngine } from 'competition-factory'`). Subpaths keep their names under the new package: competition-factory/constants, /governors, /tools/<domain>, /score-entry-state, /finishing-rounds, /schema/tournament.schema.json and /package.json.
* **types:** PolicyDefinitions entries are typed per policy type. A policy body that declares a member its type does not, or a widened literal (a severity, an ordering, a points authority), no longer type-checks; use `satisfies PolicyDefinitions` or the body type. Reading an undeclared member of an applied policy no longer type-checks.

### Features

* **catalogue:** add the @courthive/competition-catalogue package ([#6661](https://github.com/CourtHive/competition-factory/issues/6661)) ([2d0202c](https://github.com/CourtHive/competition-factory/commit/2d0202c4f3626a50acee68583f046fff51ec5aca))
* **catalogue:** name the catalogue's policies as templates, with provenance ([#6682](https://github.com/CourtHive/competition-factory/issues/6682)) ([c08036d](https://github.com/CourtHive/competition-factory/commit/c08036d63f67c98517f97f7a531cbf4fb5084659))
* publish the factory as competition-factory ([#6782](https://github.com/CourtHive/competition-factory/issues/6782)) ([4fef241](https://github.com/CourtHive/competition-factory/commit/4fef241215430e9e5ddaa43f57725b6b4707a675))
* **types:** type PolicyDefinitions per policy type ([#6701](https://github.com/CourtHive/competition-factory/issues/6701)) ([825ad17](https://github.com/CourtHive/competition-factory/commit/825ad1792832f8ed11d9d47e4abe9acc7efb3d24))


### Bug Fixes

* **catalogue:** rename-to-template's --exclude takes a literal path fragment ([#6914](https://github.com/CourtHive/competition-factory/issues/6914)) ([d5b6a2a](https://github.com/CourtHive/competition-factory/commit/d5b6a2a8793a81ce68e43ff1d27dd9bdadac2531))

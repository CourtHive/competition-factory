<!-- part: release -->

## Before you upgrade

### Release order

- **`@courthive/competition-catalogue` is on npm before factory 8.0.0, or with it.** 8.0.0 no longer bundles the named
  tie formats and organisation policies, so a consumer that uses them installs the catalogue in the same upgrade.
- **courthive-components 7.x does not work with factory 8.0.0.** Its peer range is factory 7.x, and a matching
  components release ships with 8.0.0. Upgrade the two together.
- **The package manifest is exported.** `require('competition-factory/package.json')` (or an import of it) resolves
  through the `exports` map, as it does for the catalogue, so a tool that reads the installed version needs no deep
  path.

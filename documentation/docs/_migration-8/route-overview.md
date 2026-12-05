<!-- part: overview -->

## Governor and engine route removals

The [engine API transition index](/docs/implementation/engine-api-transition-8) lists individual methods, their replacements and supported imports.

### Stateless functions move to tools

- Import positional helpers from `competition-factory/tools/<domain>` and pass their original arguments directly. [#6781](https://github.com/CourtHive/competition-factory/pull/6781)

### `utilities` is removed

- Replace the `utilities` import with `tools`. [#6781](https://github.com/CourtHive/competition-factory/pull/6781)

<!-- part: by-governor -->

### By governor

Each entry also applies to engines and query aliases that lose the same method.

<!-- part: routes -->

### Engine and governor routes

- On `ERR_METHOD_NOT_LOADED`, import a governor listed in `result.governors` and register it with `importMethods` before retrying. [#6792](https://github.com/CourtHive/competition-factory/pull/6792)

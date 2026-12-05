<!-- part: plain-data -->

### Records are plain data

- Convert hydrated documents to plain data before loading, borrowing or submitting them, including values supplied by custom state providers. [#6665](https://github.com/CourtHive/competition-factory/pull/6665)
- Remove `schemaWriteMode`, `getSchemaWriteMode` and `setSchemaWriteMode` calls when switching from `BRIDGE` or `LEGACY` to native writes. [#6733](https://github.com/CourtHive/competition-factory/pull/6733)
- Read and write policies on their owning element’s `appliedPolicies` attribute when consuming newly written records. [#6728](https://github.com/CourtHive/competition-factory/pull/6728)

<!-- part: ids -->

### Public methods take ids, not resolved draw state

- Pass IDs to public mutations and omit resolved state or internal flags named in `context.params` on an `INVALID_VALUES` refusal. [#6719](https://github.com/CourtHive/competition-factory/pull/6719)

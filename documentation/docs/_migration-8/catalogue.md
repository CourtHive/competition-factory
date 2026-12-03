<!-- part: reads -->

### Reads of moved catalogue entries return `undefined`

- Check computed and optional reads of `fixtures.tieFormats` and `fixtures.policies` for missing entries, including lists built with `Object.keys`. [#6668](https://github.com/CourtHive/competition-factory/pull/6668)

<!-- part: resources -->

### The resource catalogue

- Import named tie formats, `tieFormatConstants`, organisation policies, `ratingsPresets` and `INTENNSE_STANDARD` from `@courthive/competition-catalogue`. [#6663](https://github.com/CourtHive/competition-factory/pull/6663)
- Combine catalogue `policies` with factory `fixtures.policies` if a picker offers both organisation templates and factory defaults. [#6663](https://github.com/CourtHive/competition-factory/pull/6663)

### Template names

- Rename imported catalogue policies from `POLICY_` to `TEMPLATE_`, preserving stored `ratingsPolicyName` labels. [#6682](https://github.com/CourtHive/competition-factory/pull/6682)

### Named catalogue inputs

- Pass a `tieFormat` object to TEAM events, mocks profiles and `EventBuilder`, using `resolveTieFormat(name)` to copy a catalogue format. [#6663](https://github.com/CourtHive/competition-factory/pull/6663)
- Pass `tieFormat` to `generateDrawDefinition` unless `tieFormatName` selects a format already stored on that event. [#6663](https://github.com/CourtHive/competition-factory/pull/6663)
- Set `category` and `gender` on supplied collections when they previously came from `hydrateCollections`. [#6663](https://github.com/CourtHive/competition-factory/pull/6663)
- Supply the `ratingsPolicy` object in a competition format, `dynamicFormRating` policy or `generateDynamicRatings` call when a record holds only a preset name. [#6663](https://github.com/CourtHive/competition-factory/pull/6663)

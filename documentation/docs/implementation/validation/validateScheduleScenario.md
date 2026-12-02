---
title: validateScheduleScenario
---

# validateScheduleScenario

:::warning 8.0.0 engine API transition

The method is **removed from the production governors in 8.0.0**. Its former engine call returns `ERR_METHOD_REMOVED`. It has no public replacement.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Shape + light referential validation for a {@link ScheduleScenario}.
 * Placement matchUp/court existence is validated against the live schedule at
 * projection time (Phase 1); here we guarantee a well-formed, commit-ready
 * object and that every placement targets a known tournamentId (when
 * tournamentRecords are supplied).
 */
export function validateScheduleScenario({ tournamentRecords, scenario }: ValidateScheduleScenarioArgs): {
  valid: boolean;
  error?: any;
  info?: string;
};
```

## Engine effects

The retired call returns a removal error before writing tournament state or emitting notices.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor placements:** `scheduleGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory.
- **Implementation:** [`src/validators/validateScheduleScenario.ts` — `validateScheduleScenario`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/validators/validateScheduleScenario.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** none.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

The passages below preserve the existing governor documentation. **Engine examples describe 7.x availability, not an 8.x replacement.** Source contracts take precedence where an explicitly noted correction applies.

### From governors/schedule-governor.md

Shape + light referential validation for a scenario object (used internally by add/update).

The [7.x reference](https://github.com/CourtHive/competition-factory/blob/300152d875cdc87309d3398d74f953e705c78929/documentation/docs/implementation/validation/validateScheduleScenario.md) preserves the historical engine example.

---

## Related documentation

- [governors/schedule-governor.md](/docs/governors/schedule-governor)

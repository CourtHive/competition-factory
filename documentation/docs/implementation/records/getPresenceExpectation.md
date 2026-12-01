---
title: getPresenceExpectation
---

# getPresenceExpectation

:::warning 8.0.0 engine API transition

This method is **removed from `participantGovernor` and its engine routes in 8.0.0**. The implementation remains internal to Factory. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * What the policy expects of this role for this fact.
 *
 * ⚠️ Returns a POLICY VALUE, not an instruction. `required` does not mean "block" — D4d's finding is
 * that a hard block teaches pre-emptive compliance and destroys the signal. Each surface decides what
 * to do with it; the factory refuses nothing on this basis.
 *
 * `declared: false` distinguishes "the policy says notUsed" from "no policy said anything", which are
 * the two states a client's heuristic exists to tell apart.
 */
export function getPresenceExpectation(params: {
  tournamentRecord?: any;
  drawDefinition?: any;
  participant?: any;
  fact: PresenceFact;
  structure?: any;
  event?: any;
}): { expectation?: PresenceExpectation; declared: boolean; role: string };
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `participantGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory, with no public replacement.
- **Implementation:** [`src/query/participant/presencePolicy.ts` — `getPresenceExpectation`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/participant/presencePolicy.ts). Source paths and aliases are not package import paths.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Related documentation

- [migration-7.0.0.md](/docs/migration-7.0.0)

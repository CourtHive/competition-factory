---
title: validatePresenceAttribution
---

# validatePresenceAttribution

:::warning 8.0.0 engine API transition

This method is **removed from `participantGovernor` and its engine routes in 8.0.0**. The implementation remains internal to Factory. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Is this attester permitted by the policy in force?
 *
 * The U10 case is why `byCategory` exists: a federation requiring self-attestation from adults
 * routinely permits a PARENT, GUARDIAN or CHAPERONE to sign in a ten-year-old. A matching category
 * rule **replaces** the outer lists rather than merging with them, so a junior event can be stricter
 * as well as looser — some federations do go that way.
 *
 * An absent policy, an absent rule, or an absent attester is always `valid`. Silence is not a refusal,
 * and this function is consulted on every check-in at every tournament, most of which declare nothing.
 */
export function validatePresenceAttribution(params: {
  attributedTo?: Attribution;
  tournamentRecord?: any;
  drawDefinition?: any;
  participant?: any;
  fact: PresenceFact;
  category?: Category;
  structure?: any;
  event?: any;
}): AttributionValidation;
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `participantGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory, with no public replacement.
- **Implementation:** [`src/query/participant/presencePolicy.ts` — `validatePresenceAttribution`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/participant/presencePolicy.ts). Source paths and aliases are not package import paths.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Related documentation

- [migration-7.0.0.md](/docs/migration-7.0.0)

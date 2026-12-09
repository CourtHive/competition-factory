---
title: Draws Policy
---

The **Draws Policy** (`POLICY_TYPE_DRAWS`) controls draw type coercion: whether a draw too small for its requested
draw type is generated as a `SINGLE_ELIMINATION` draw instead.

**Policy Type:** `draws`

**When to Use:**

- Turning a small multi-structure request (a 3-player COMPASS, a 2-player ROUND_ROBIN_WITH_PLAYOFF) into a plain
  elimination draw
- Setting, per draw type, the draw size up to which a draw is generated as `SINGLE_ELIMINATION`
- Refusing undersized draws instead of coercing them

---

## Policy Structure

```ts
{
  draws: {
    policyName?: string;
    // true or false for every draw type, or per draw type true, false or the drawSize it applies up to
    drawTypeCoercion?: boolean | { [drawType: string]: boolean | number };
  }
}
```

**Attributes:**

- **drawTypeCoercion**: when a draw is generated as `SINGLE_ELIMINATION` instead of the requested draw type
  - `true` (the default): a drawSize of 2 of any draw type, and a multi-structure draw type (COMPASS, CURTIS_CONSOLATION,
    FEED_IN_CHAMPIONSHIP, ROUND_ROBIN_WITH_PLAYOFF and the other draw types with more than one structure) below
    drawSize 4
  - `false`: never. A multi-structure draw type below drawSize 4 is then refused with `INVALID_DRAW_SIZE`, unless
    `enforceMinimumDrawSize: false` is passed to `generateDrawDefinition`
  - a number N: every drawSize up to and including N
  - an object keyed by draw type, each value one of the above. A draw type the object does not name falls through to
    the next source in the precedence below (a passed policy to the attached one), and to the default (`true`) only
    when no source names it

`AD_HOC` draws are never coerced.

A coerced drawSize is rounded up to a power of 2, and the positions added are filled by BYEs: a COMPASS request for 3
participants becomes a `SINGLE_ELIMINATION` draw of 4 positions with one BYE.

**Precedence:** a `drawTypeCoercion` passed to `generateDrawDefinition` wins over a policy, a policy passed as
`policyDefinitions` wins over an attached one, and an event's attached policy wins over the tournament's.

---

## Default Policy

```ts
import { fixtures } from 'competition-factory';
const { POLICY_DRAWS_DEFAULT } = fixtures.policies;

// POLICY_DRAWS_DEFAULT: { draws: { drawTypeCoercion: true } }
// With no draws policy attached, coercion behaves as `true`.
```

---

## Examples

### Disable Coercion

```ts
import { policyConstants } from 'competition-factory';
const { POLICY_TYPE_DRAWS } = policyConstants;

tournamentEngine.attachPolicies({
  policyDefinitions: { [POLICY_TYPE_DRAWS]: { drawTypeCoercion: false } },
});

// ROUND_ROBIN_WITH_PLAYOFF with drawSize 3 is now refused with INVALID_DRAW_SIZE instead of
// being generated as SINGLE_ELIMINATION
```

### Coerce Up to a Draw Size

```ts
import { policyConstants, drawDefinitionConstants } from 'competition-factory';
const { POLICY_TYPE_DRAWS } = policyConstants;
const { ROUND_ROBIN_WITH_PLAYOFF } = drawDefinitionConstants;

tournamentEngine.attachPolicies({
  policyDefinitions: { [POLICY_TYPE_DRAWS]: { drawTypeCoercion: { [ROUND_ROBIN_WITH_PLAYOFF]: 5 } } },
});

// ROUND_ROBIN_WITH_PLAYOFF with drawSize 5: SINGLE_ELIMINATION with 8 positions (3 BYEs)
// ROUND_ROBIN_WITH_PLAYOFF with drawSize 6: ROUND_ROBIN_WITH_PLAYOFF as requested
```

### Per Draw Type

```ts
import { policyConstants, drawDefinitionConstants } from 'competition-factory';
const { POLICY_TYPE_DRAWS } = policyConstants;
const { COMPASS, ROUND_ROBIN } = drawDefinitionConstants;

const policyDefinitions = {
  [POLICY_TYPE_DRAWS]: {
    drawTypeCoercion: {
      [ROUND_ROBIN]: 3, // a ROUND_ROBIN of 2 or 3 is generated as SINGLE_ELIMINATION (drawSize 2 or 4)
      [COMPASS]: false, // a COMPASS below drawSize 4 is refused
    },
  },
};
```

---

## Notes

- Coercion happens at generation time and does not change existing draws.
- The coerced draw's `drawType` is `SINGLE_ELIMINATION`; nothing in the result reports that coercion happened, so
  compare it with the requested draw type when that matters.
- Until 8.0.0 a number N in the policy coerced drawSize 2 only when N was 2 or less, and a coerced draw kept a
  drawSize that was not a power of 2, so a 3-participant COMPASS or ROUND_ROBIN_WITH_PLAYOFF was refused with
  `INVALID_DRAW_SIZE`.

---

## Related Concepts

- [Draw Types](/docs/concepts/draw-types) - Understanding draw structures

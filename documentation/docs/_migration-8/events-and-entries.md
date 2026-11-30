<!-- part: entriesGovernor -->

#### entriesGovernor

| Old call                                          | Replacement                        | Notes                                                                              |
| ------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------- |
| `entriesGovernor.getEffectiveRegistrationProfile` | None                               | See [its reference](/docs/implementation/records/getEffectiveRegistrationProfile). |
| `entriesGovernor.getEntryFeeRange`                | `tools.entries.getEntryFeeRange`   | Positional arguments: call it directly, not through an engine.                     |
| `entriesGovernor.getEventEntryFees`               | None                               | See [its reference](/docs/implementation/records/getEventEntryFees).               |
| `entriesGovernor.isIndeterminateFee`              | `tools.entries.isIndeterminateFee` | Positional arguments: call it directly, not through an engine.                     |
| `entriesGovernor.resolveEntryFee`                 | `tools.entries.resolveEntryFee`    | Positional arguments: call it directly, not through an engine.                     |

<!-- end generated governor table -->

<!-- part: eventGovernor -->

#### eventGovernor

| Old call                             | Replacement | Notes                                                                   |
| ------------------------------------ | ----------- | ----------------------------------------------------------------------- |
| `eventGovernor.getEligibleEvents`    | None        | See [its reference](/docs/implementation/records/getEligibleEvents).    |
| `eventGovernor.getEventCompleteness` | None        | See [its reference](/docs/implementation/records/getEventCompleteness). |
| `eventGovernor.removeScaleValues`    | None        | See [its reference](/docs/implementation/records/removeScaleValues).    |
| `eventGovernor.validateCategory`     | None        | See [its reference](/docs/implementation/validation/validateCategory).  |

<!-- end generated governor table -->

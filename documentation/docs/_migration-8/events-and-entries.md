<!-- part: entriesGovernor -->

<!-- end generated governor table -->

#### Entry routes retired in 8.0.0

- `entriesGovernor.getEffectiveRegistrationProfile` and `queryGovernor.getEffectiveRegistrationProfile` retired. Factory still resolves event and tournament registration fields internally.
- Replace `entriesGovernor.getEntryFeeRange` or `queryGovernor.getEntryFeeRange` with `tools.entries.getEntryFeeRange(fees)`. Pass the fee array directly.
- `entriesGovernor.getEventEntryFees` and `queryGovernor.getEventEntryFees` retired without a public replacement.
- Use `tools.entries.isIndeterminateFee(resolvedFee)` in place of `entriesGovernor.isIndeterminateFee` or `queryGovernor.isIndeterminateFee`.
- Use `tools.entries.resolveEntryFee(fee)` in place of `entriesGovernor.resolveEntryFee` or `queryGovernor.resolveEntryFee`. Supply the stored fee object.

<!-- part: eventGovernor -->

<!-- end generated governor table -->

#### Event routes retired in 8.0.0

- `eventGovernor.getEligibleEvents` and `queryGovernor.getEligibleEvents` retired. The [entry eligibility guide](/docs/concepts/events/entry-eligibility) shows how to check each event with the supported `getParticipantEligibility` query.
- `eventGovernor.getEventCompleteness` and `queryGovernor.getEventCompleteness` retired without a public replacement.
- `eventGovernor.removeScaleValues` retired without a public replacement.
- `eventGovernor.validateCategory` retired without a public replacement. Factory continues to validate categories internally.

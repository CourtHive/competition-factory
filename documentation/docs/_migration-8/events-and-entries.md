<!-- part: entriesGovernor -->

<!-- end generated governor table -->

#### Entry routes retired in 8.0.0

The five entry retirements are documented in [#6775](https://github.com/CourtHive/competition-factory/pull/6775/commits/a282dfb8d135b4216a95087905a532e4cfac5298).

- `entriesGovernor.getEffectiveRegistrationProfile` and `queryGovernor.getEffectiveRegistrationProfile` retired. Factory still resolves event and tournament registration fields internally.
- Replace `entriesGovernor.getEntryFeeRange` or `queryGovernor.getEntryFeeRange` with `tools.entries.getEntryFeeRange(fees)`. Pass the fee array directly.
- `entriesGovernor.getEventEntryFees` and `queryGovernor.getEventEntryFees` retired without a public replacement.
- Use `tools.entries.isIndeterminateFee(resolvedFee)` in place of `entriesGovernor.isIndeterminateFee` or `queryGovernor.isIndeterminateFee`.
- Use `tools.entries.resolveEntryFee(fee)` in place of `entriesGovernor.resolveEntryFee` or `queryGovernor.resolveEntryFee`. Supply the stored fee object.

<!-- part: eventGovernor -->

<!-- end generated governor table -->

#### Event routes retired in 8.0.0

The four event retirements are documented in [#6775](https://github.com/CourtHive/competition-factory/pull/6775/commits/1fc0dc8cb5bacd8bdad661f9e62b21517a6e39e8).

- `eventGovernor.getEligibleEvents` and `queryGovernor.getEligibleEvents` retired. The [entry eligibility guide](/docs/concepts/events/entry-eligibility) shows how to check each event with the supported `getParticipantEligibility` query.
- `eventGovernor.getEventCompleteness` and `queryGovernor.getEventCompleteness` retired without a public replacement.
- `eventGovernor.removeScaleValues` retired without a public replacement.
- `eventGovernor.validateCategory` retired without a public replacement. Factory continues to validate categories internally.

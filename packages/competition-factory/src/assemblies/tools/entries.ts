/**
 * Entry fee helpers over fee values the caller holds: stateless and positional. Their home is `tools.entries`: the
 * `entriesGovernor` placement was removed in 8.0.0, and an engine returns `METHOD_REMOVED` for them.
 *
 * Below them, entry queries that take one params object and read no state (confirmed stateless by the
 * statelessGovernorTools test): the registration profile and entry fees that apply to an event, entry status
 * ordering, the highest entry position, and whether one category can contain another. The registration readers read
 * the event and tournamentRecord passed to them. `entriesGovernor` (and `eventGovernor` for `categoryCanContain`)
 * keeps them; their engine routes are unchanged.
 *
 * `getEligibleEvents` is not here: it is an `eventGovernor` query only. It evaluates category rules, which would
 * double the size of this subpath for every consumer of the fee helpers.
 */
export { getEntryFeeRange, isIndeterminateFee, resolveEntryFee } from '@Query/entries/resolveEntryFee';

// params-object queries, also entriesGovernor and eventGovernor
export { getEffectiveRegistrationProfile, getEventEntryFees } from '@Query/entries/getEffectiveRegistrationProfile';
export { getEntryStatusOrdinals } from '@Query/entries/getEntryStatusOrdinals';
export { categoryCanContain } from '@Helpers/categories/categoryCanContain';
export { getMaxEntryPosition } from '@Query/entries/getMaxEntryPosition';

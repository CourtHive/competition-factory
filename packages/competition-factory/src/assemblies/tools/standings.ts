/**
 * Standings helpers over values the caller holds. `validateTallyPolicy` checks a round robin tally policy against the
 * closed schema that `attachPolicies` and `validateSeason` enforce when a policy is saved, so a caller can check one
 * before saving it. It takes `{ tallyPolicy }` and returns `{ valid: true }`, or `INVALID_VALUES` with every failing
 * rule in `context.errors`.
 */
export { validateTallyPolicy } from '@Validators/validateTallyPolicy';

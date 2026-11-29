import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { MISSING_MATCHUP, ErrorType } from '@Constants/errorConditionConstants';
import type { MatchUp } from '@Types/tournamentTypes';

type CheckMatchUpIsCompleteArgs = { matchUp?: Partial<MatchUp> };

/** `true` or the winningSide when the matchUp is complete; the refusal when no matchUp is given. */
type MatchUpCompleteResult = { error: ErrorType } | boolean | number | undefined;

/**
 * Whether a matchUp has a result.
 *
 * TAKES A MATCHUP OBJECT, not a matchUpId. `paramsMiddleware` resolves `drawId` into a
 * `drawDefinition` and stops there — it does not resolve `matchUpId` into a matchUp — so an engine
 * caller writing `checkMatchUpIsComplete({ matchUpId, drawId })` supplies no matchUp at all.
 *
 * That used to answer `false`, which is a confident wrong answer to a question nobody could ask
 * correctly: a COMPLETED matchUp reported as incomplete, with no error to notice, and `false` being
 * the safe-looking branch. It refuses now.
 *
 * The matchUp does NOT need to be hydrated — `matchUpStatus` and `winningSide` are both first-class
 * on the stored record. It does need to be a real matchUp, which is what `matchUpId` establishes.
 *
 * ⚠️ THE RETURN IS DELIBERATELY NOT A CLEAN BOOLEAN. It is `true`, the `winningSide` (1 | 2), or
 * `undefined` — and the `undefined` is load-bearing: `tallyParticipantResults` distinguishes "not
 * complete" from "no answer" with `?? matchUp.matchUpType === TEAM`. Normalising to `false` would
 * silently drop incomplete TEAM matchUps from the round-robin tally.
 *
 * ⚠️ AND THE ERROR IS AN OBJECT, therefore TRUTHY. Inside a `.filter()` or `.every()` a refusal
 * would read as "complete" — fail-open in the opposite direction, and worse than the defect this
 * guard exists to close. Predicate callers must use `matchUpCompletion` below rather than guarding
 * at each site: three hand-rolled guards is how two of them end up disagreeing.
 */
export function checkMatchUpIsComplete({ matchUp }: CheckMatchUpIsCompleteArgs): MatchUpCompleteResult {
  if (typeof matchUp !== 'object' || matchUp === null || !matchUp.matchUpId) return { error: MISSING_MATCHUP };
  return (completedMatchUpStatuses as (string | undefined)[]).includes(matchUp.matchUpStatus) || matchUp.winningSide;
}

/**
 * The predicate-safe form, for iteration over an array that may hold a falsy or id-less entry.
 *
 * Returns exactly what `checkMatchUpIsComplete` returns for a real matchUp — `true`, the
 * `winningSide` (1 | 2), or `undefined` — and maps a refusal to `undefined` rather than letting a
 * truthy `{ error }` read as "complete".
 *
 * `undefined` rather than `false` is deliberate and load-bearing: `tallyParticipantResults`
 * separates "not complete" from "no answer" with `?? matchUp.matchUpType === TEAM`.
 */
export function matchUpCompletion(matchUp: Partial<MatchUp> | undefined): boolean | number | undefined {
  if (!matchUp) return undefined;
  const result = checkMatchUpIsComplete({ matchUp });
  return (result as { error?: ErrorType })?.error ? undefined : (result as boolean | number | undefined);
}

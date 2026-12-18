---
title: Ratings Policy
---

The **Ratings Policy** (`POLICY_TYPE_RATINGS`) sets how `scaleEngine.generateDynamicRatings` moves a dynamic rating on a result. Every rule it offers encodes a published rating method, and each preset names the method in its `source`.

**Policy Type:** `ratings`

The CODES schema describes a ratings policy as `#/definitions/RatingsPolicy` (`PolicyDefinitions.ratings`, and a competition policy's `dynamicFormRating.ratingsPolicy`). It is closed: each rule is one of those below, with its parameters.

## How a rating moves

Each side moves by `K × (actual − expected)` from the ratings before the result:

- **expected**: the logistic expectation, `1 / (1 + base^((opponent − rating) / spread))`, with base 10 and spread 400 in most published methods;
- **actual**: 1 for a win and 0 for a loss, unless the policy grades the win;
- **K**: one value for both sides (the update is then zero-sum), or each player's own.

## Who is rated, and in what order

- **A run carries ratings forward.** matchUps are rated in order, and each starts from the rating an earlier matchUp in the same run produced, whether or not the run writes them (`updateParticipantRatings`).
- **A pair is rated as its two players.** The side's rating is their average, and each player moves by their own K against it, so under one K both partners move by the same amount (the practice UTR publishes). The pair participant itself is not rated.
- **An individual or a team** is rated as that participant.

## Which policies rated a run

`generateDynamicRatings` returns `ratingsPolicyNames`: the `policyName` of every policy the run rated by, so a consumer can say which produced the values.

## Which policy applies

For each matchUp, the first found:

1. a `ratingsPolicy` passed to `generateDynamicRatings`;
2. a ratings policy attached to the matchUp's event, then to the tournament;
3. the `ratingsPolicy` of the matchUp's `competitionFormat` (its structure's, then its drawDefinition's, then its event's): a policy inline, such as the catalogue package's `ratingsPresets.TEMPLATE_RATINGS_ELO_538_NHL`;
4. `POLICY_RATINGS_DEFAULT`.

A policy without `expectation`, `k` and `actual` refuses the run with `INVALID_VALUES` before anything is written, wherever it comes from: passed as `ratingsPolicy`, attached, or in a `competitionFormat`. So does a preset name: the factory holds no ratings presets, so a string selects nothing. `info` names the source. For a `competitionFormat` policy, `context` carries it as `ratingsPolicy`, with the `matchUpId`.

A record that 7.x stored with a preset's full policy (and the name beside it as `ratingsPolicyName`, a label) rates as it did. A record stored with only a name is read unchanged; to rate it, attach the policy object (`modifyEvent` with the `competitionFormat`) or pass `ratingsPolicy` to `generateDynamicRatings` (see [Migration to 8.0.0](../migration-8.0.0.md#named-catalogue-inputs)).

```ts
import { ratingsPresets } from '@courthive/competition-catalogue';
tournamentEngine.modifyEvent({
  eventId,
  eventUpdates: { competitionFormat: { sport: 'OTHER', ratingsPolicy: ratingsPresets.TEMPLATE_RATINGS_ELO_538_NHL } },
});
```

## Rules

| Part                | Rule                                                                                            | Method                                                                                                                                                                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expectation`       | `{ rule: 'LOGISTIC', base, spread }`                                                            |                                                                                                                                                                                                                                                                                                      |
| `expectation`       | `{ rule: 'LINEAR', slope, cap }`                                                                | World Rugby: 0.5 + the rating gap × slope, the gap clamped to ±cap                                                                                                                                                                                                                                   |
| `expectation`       | `{ rule: 'ORDERED_PROBIT', scale, cutPoints, resultValues }`                                    | FIVB: the expected result value Σ P(i) × resultValues(i), the probabilities from the standard normal at the cut-points shifted by scale × the rating gap                                                                                                                                             |
| `k`                 | `{ rule: 'CONSTANT', value }`                                                                   | one K for both players                                                                                                                                                                                                                                                                               |
| `k`                 | `{ rule: 'MATCHES_PLAYED', numerator, offset, shape }`                                          | FiveThirtyEight's tennis K, `250 / (m + 5)^0.4`, m the player's career matches played                                                                                                                                                                                                                |
| `actual`            | `{ rule: 'WIN_LOSS' }`                                                                          | 1 / 0                                                                                                                                                                                                                                                                                                |
| `actual`            | `{ rule: 'SETS_PLAYED_SHARE' }`                                                                 | Huang 2014: a best-of-3 win in 2 sets is 1 and in 3 is 2/3; a best-of-5 win in 3, 4 and 5 sets is 1, 0.8 and 0.6; the loser takes the complement. Any other format is rated as a plain win                                                                                                           |
| `actual`            | `{ rule: 'SCORE_SHARE' }`                                                                       | the share of the points (else games, else sets) won, as UTR rates on the share of games won; a draw can be other than 0.5                                                                                                                                                                            |
| `actual`            | `{ rule: 'SET_SCORE_VALUE', values }`                                                           | FIVB: the value of the result in sets, keyed by sets won and lost (`'3-0': 2` … `'0-3': -2`), against the `ORDERED_PROBIT` expectation; a result with no value is not rated                                                                                                                          |
| `actual`            | `{ rule: 'GOAL_TABLE', table }`                                                                 | FIFA's women's ranking: the non-winner's result from a table, rows by its goals, columns by the goal difference; the winner takes 1 − it. Read in an aggregate format; any other is rated win or loss                                                                                                |
| `walkovers`         | `'RATE_AS_WIN'` (default) or `'EXCLUDE'`                                                        | Huang 2014 rates a walkover as a straight-sets win                                                                                                                                                                                                                                                   |
| `draws`             | `'RATE_AS_HALF'` (default) or `'EXCLUDE'`                                                       | a COMPLETED result with no winner: 0.5 each, as every published Elo-family method scores it                                                                                                                                                                                                          |
| `kByTier`           | `{ 'system:value': K }`                                                                         | K by the event's tier, then the tournament's (`TierClassification`); otherwise `k`                                                                                                                                                                                                                   |
| `margin`            | `{ rule: 'GOAL_DIFFERENCE_STEPS' }`                                                             | World Football Elo: K × 1 for a draw or a one-goal win, × 1.5 for two, × 1.75 for three, × (11 + N) / 8 for N ≥ 4                                                                                                                                                                                    |
| `margin`            | `{ rule: 'LOG_MOV_AUTOCORRECTED', scale, offset, intercept, autocorrelation, drawMultiplier? }` | FiveThirtyEight's NHL and NFL Elo: K × (scale · ln(margin + offset) + intercept) × autocorrelation / (winnerEloDiff × 0.001 + autocorrelation); a level result takes `drawMultiplier` (NFL: 1.525), else × 1                                                                                         |
| `margin`            | `{ rule: 'POWER_MOV_AUTOCORRECTED', offset, power, intercept, slope }`                          | FiveThirtyEight's NBA Elo: K × (margin + offset)^power / (intercept + slope × winnerEloDiff)                                                                                                                                                                                                         |
| `margin`            | `{ rule: 'WINNER_GAME_SHARE' }`                                                                 | Weighted Elo (Angelini et al. 2022): both updates × the winner's share of the games                                                                                                                                                                                                                  |
| `margin`            | `{ rule: 'THRESHOLD', above, multiplier }`                                                      | World Rugby: K × multiplier when the margin is above `above` points (× 1.5 above 15)                                                                                                                                                                                                                 |
| `overtimeResult`    | `{ rule: 'FULL_RESULT', margin? }`                                                              | a win in overtime, rated as a full win (FiveThirtyEight NHL: by one goal)                                                                                                                                                                                                                            |
| `shootoutResult`    | `{ rule: 'FULL_RESULT', margin? }` or `{ rule: 'PARTIAL', winner, loser }`                      | a win in a shootout: a full win (FiveThirtyEight NHL), or FIFA's 0.75 and 0.5                                                                                                                                                                                                                        |
| `protections`       | `['KNOCKOUT_LOSS_PROTECTION']`                                                                  | FIFA: in the knock-out rounds of a final competition a side that falls short of its expectation keeps its rating; knock-out is read from the structure's shape, not its stage: any elimination structure (a bracket, not a round robin group or an ad hoc, Swiss or ladder round), except qualifying |
| `winnerMinimumGain` | a number                                                                                        | FIVB: a winner who would lose points gains this instead, and the loser loses it (0.01)                                                                                                                                                                                                               |

**Which matchUps are rated.** Every completed matchUp, in every structure of the draw, whatever its stage: a COMPASS draw's West and North, a consolation and a play-off are rated as the main structure is. A walkover is left out only under `walkovers: 'EXCLUDE'`.

**What the margin reads.** In an aggregate format (goals or points summed across its periods), the margin is the difference between the totals, without a decider's point or a shootout's goals. A rule that rates an overtime or shootout win by a set margin uses that margin instead. Other formats have no margin, and a margin rule leaves K as it is.

**How an overtime or shootout result is known.** From the score's overtime record: `decidedIn: 'OVERTIME'`, or a shootout decider (`-F:SO`), or a result decided outside the score by `SHOOTOUT`. Without a rule for it, the result is the recorded win.

The factory holds no player's career history, so a `MATCHES_PLAYED` K reads the counts the caller passes as `matchesPlayed` (`{ [participantId]: count }`, matches played before the run; each rated matchUp adds one). Without a count for a player, the run is refused with `MISSING_VALUE` before anything is written.

## Presets

The factory holds `POLICY_RATINGS_DEFAULT` and `POLICY_RATINGS_COMPETITION_FORM` (in `fixtures.policies`). The others
are published by the catalogue package, `@courthive/competition-catalogue`, as templates, each as a `TEMPLATE_RATINGS_*`
policyDefinitions export and, as a bare ratings policy, in `ratingsPresets`.

For basketball, American football, ice hockey, football, rugby union and volleyball, with runnable examples, see [Rating Other Sports](./ratingsOtherSports.md).

| Preset                                | Method                                                                                                                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POLICY_RATINGS_DEFAULT`              | J. Huang, "Elo Ratings and the ATP", Berkeley STAT 157, 2014: K = 25 for both players (the paper's flat-K run; its K by event level needs a level to read), actual result by sets played, a walkover rated as a win |
| `TEMPLATE_RATINGS_ELO_538_TENNIS`     | FiveThirtyEight's tennis Elo as S. Kovalchik describes it ("Searching for the GOAT of tennis win prediction", 2016): K by career matches played, plain win or loss; needs `matchesPlayed`                           |
| `TEMPLATE_RATINGS_ELO_WELO_TENNIS`    | Angelini, Candila & De Angelis, "Weighted Elo rating for tennis match predictions", 2022: FiveThirtyEight's K, both updates × the winner's game share; needs `matchesPlayed`                                        |
| `TEMPLATE_RATINGS_ELO_WORLD_FOOTBALL` | World Football Elo Ratings (eloratings.net): K 30 (set the 60 / 50 / 40 / 20 match types in `kByTier`), goal-difference steps, a draw 0.5. Not encoded: the +100 home advantage. No shootout rule is published      |
| `TEMPLATE_RATINGS_FIFA_SUM`           | FIFA, "Revision of the FIFA / Coca-Cola World Ranking", 2018: spread 600, I in `kByTier` (base 10, a friendly inside the international windows), shootout 0.75 / 0.5, knock-out loss protection, no goal margin     |
| `TEMPLATE_RATINGS_ELO_538_NHL`        | FiveThirtyEight, "How Our NHL Predictions Work", 2021: K 6, log margin with its autocorrelation term, an overtime or shootout win a full win by one goal. Not encoded: home ice, playoff scaling, season reversion  |
| `POLICY_RATINGS_COMPETITION_FORM`     | The DrawMatic and Swiss competition policies' dynamic form rating: K 24 for both, spread 400, the share of the points (else games) won. The fallback for a competition policy that names no ratings policy          |

A matchUp has no home or away side, so no preset encodes home advantage.

```ts
import { scaleEngine, tournamentEngine } from 'competition-factory';
import { TEMPLATE_RATINGS_ELO_538_TENNIS } from '@courthive/competition-catalogue';

tournamentEngine.attachPolicies({ policyDefinitions: TEMPLATE_RATINGS_ELO_538_TENNIS });

const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpStatuses: ['COMPLETED'] } });
const matchUpIds = matchUps.map((matchUp) => matchUp.matchUpId);
// each player's career matches played before the run
const matchesPlayed = Object.fromEntries(
  matchUps.flatMap((matchUp) => matchUp.sides.map((side) => [side.participantId, 42])),
);
scaleEngine.generateDynamicRatings({ matchUpIds, matchesPlayed });
```

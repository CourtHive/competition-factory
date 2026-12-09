<!-- part: rankingGovernor -->

<!-- end generated governor table -->

#### rankingGovernor

- Replace `applyDerivedRankings` with `tools.rankings.deriveRankingList` and `getAwardPoints` with `tools.rankings.getAwardPoints` using the same params. [#6758](https://github.com/CourtHive/competition-factory/pull/6758)
- Move `getParticipantPoints` and `getQualityWinPoints` to `tools.rankings` with the same params object. [#6755](https://github.com/CourtHive/competition-factory/pull/6755)

##### DrawMatic ratings

- Omit `updateParticipantRatings` from `drawMatic` and `generateDrawMaticRound` even when false. [#6806](https://github.com/CourtHive/competition-factory/pull/6806)
- Save each selected `ratingChanges` batch atomically in round order with `addDynamicRatings({ modifiedScaleValues: ratingChanges, removePriorValues: true })`. [#6806](https://github.com/CourtHive/competition-factory/pull/6806)
- Store generated pairings independently with `addAdHocMatchUps`. [#6806](https://github.com/CourtHive/competition-factory/pull/6806)

##### Scale values

- Expect `resolveScaleValueNumber` and `hasScaleValueNumber` (and the seeding, flight, scaled-entry and rating paths that use them) to read an object scale value only at the passed `accessor`, else the scale's declared `accessor`: a value with no number there is unrated, where 7.x read another property (WTN `{ confidence: 80 }` was a rating of 80) or, on a scale with no declared accessor, the first numeric property. Pass `accessor` (or `scaleAttributes.accessor`) for a custom scale whose values are objects. [#7014](https://github.com/CourtHive/competition-factory/pull/7014) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)

##### Ranking points

- Expect a counting bucket with no `pointComponents` to sum `['points', 'qualityWinPoints', 'linePoints']`, so a team line award now counts toward the total and its best-of slot. Name `pointComponents` on the bucket to keep the old sum. [#6893](https://github.com/CourtHive/competition-factory/pull/6893)
- Remove the `'rating'` tiebreak criterion, which no ranking applied. `generateRankingList` refuses any criterion other than `headToHead`, `mostWins`, `highestSingleResult`, `mostCountingResults` or a `levelPoints` countback with levels, with `INVALID_VALUES`. [#6893](https://github.com/CourtHive/competition-factory/pull/6893)
- Expect a finishing position whose award resolves to an explicit `0` to earn no per-win points: `pointsPerWin` and `perWinPoints` now apply only where no award is set for the position. Leave the position out of `finishingPositionRanges` (or out of the level, draw size or flight it is keyed by) to keep per-win points there. The shipped ranking templates score the same. `tools.rankings.getAwardPoints` also returns `awardDefined`. [#6944](https://github.com/CourtHive/competition-factory/pull/6944)
- Write every position award as a number, or as text that reads as one (`'40'` is read as `40`). `getTournamentPoints`, `getEventRankingPoints`, `getTournamentPointAwards` and `applyTournamentRankingPoints` refuse a ranking policy whose `finishingPositionRanges`, `finishingRound` or `groupOrderPoints` hold an award written as any other text (`'abc'`, `''`) with `INVALID_VALUES`, and `info` names its `path`; such an award was read as a position with no award. `tools.rankings.getAwardPoints` returns the same `error` for such a `valueObj`. [#6982](https://github.com/CourtHive/competition-factory/pull/6982) (`a58738bb6`)
- Write every number of a ranking policy (`pointsPerWin`, `maxCountableMatches`, `perWinPoints`, `bonusPoints`, `tieWinPoints`, a quality-win range's `value`) as a number or as text that reads as one: `'10'` is read as `10`, where 7.x read text as no points (or, for tie-win and line values, carried the text into the award). The points queries refuse a policy holding any other text there with `INVALID_VALUES` and `info: { param, path, value }`. [#6982](https://github.com/CourtHive/competition-factory/pull/6982) (`539d89029`)
- Handle `INVALID_VALUES` from `attachPolicies` (and from `generateDrawDefinition` and `modifyDrawDefinition`, which attach the policies they are given) for a ranking-points policy holding a number written as text that names none, with the same `info: { param, path, value }` the points queries give: it is refused before anything is written, where 7.x attached a policy no points query can read. A policy already attached to a record is refused when it is read. [#6982](https://github.com/CourtHive/competition-factory/pull/6982) (`2d708452a`)

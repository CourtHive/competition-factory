<!-- part: rankingGovernor -->

<!-- end generated governor table -->

#### rankingGovernor

- Replace `applyDerivedRankings` with `tools.rankings.deriveRankingList` and `getAwardPoints` with `tools.rankings.getAwardPoints` using the same params. [#6758](https://github.com/CourtHive/competition-factory/pull/6758)
- Move `getParticipantPoints` and `getQualityWinPoints` to `tools.rankings` with the same params object. [#6755](https://github.com/CourtHive/competition-factory/pull/6755)

##### DrawMatic ratings

- Omit `updateParticipantRatings` from `drawMatic` and `generateDrawMaticRound` even when false. [#6806](https://github.com/CourtHive/competition-factory/pull/6806)
- Save each selected `ratingChanges` batch atomically in round order with `addDynamicRatings({ modifiedScaleValues: ratingChanges, removePriorValues: true })`. [#6806](https://github.com/CourtHive/competition-factory/pull/6806)
- Store generated pairings independently with `addAdHocMatchUps`. [#6806](https://github.com/CourtHive/competition-factory/pull/6806)

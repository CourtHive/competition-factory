<!-- part: behaviour -->

- Expect `getEligibleVoluntaryConsolationParticipants` under `requirePlay` (the default) to leave out a participant whose only considered matchUps are a `WALKOVER`, a `DOUBLE_WALKOVER` or a matchUp with a status in `excludedMatchUpStatuses`; 7.x returned every participant. Pass `requirePlay: false` to include them. [#6895](https://github.com/CourtHive/competition-factory/pull/6895)
- Expect `containerByesIgnoreSeeding` (`POLICY_SEEDING_BYES`) to apply to round robin groups only: an elimination draw gives its BYEs to seeds in seed order, where 7.x gave seeds none. [#6895](https://github.com/CourtHive/competition-factory/pull/6895)
- Expect a `mocksEngine` league of an odd team count with no numeric `roundsCount` to play a full round robin, `teamsCount` rounds (twice that for `DOUBLE_ROUND_ROBIN`), one more than 7.x; pass `roundsCount` to keep the 7.x count. [#6895](https://github.com/CourtHive/competition-factory/pull/6895)

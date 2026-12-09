<!-- part: matchUpGovernor -->

<!-- end generated governor table -->

#### Match-up routes retired in 8.0.0

- Move `calculateMatchUpMargin({ matchUp })`, `getMatchUpType({ matchUp })` and `participantScheduledMatchUps({ matchUps })` to `tools.matchUps`. [#6775](https://github.com/CourtHive/competition-factory/pull/6775)
- Call `tools.matchUps.validMatchUp(matchUp)` and `tools.matchUps.validMatchUps(matchUps)` with positional arguments. [#6775](https://github.com/CourtHive/competition-factory/pull/6775)
- Remove `getMatchUpRatingDelta` and `predictMatchUpCompetitiveBands` calls. [#6775](https://github.com/CourtHive/competition-factory/pull/6775)
- Replace `setMatchUpState` with `setMatchUpStatus`. [#6719](https://github.com/CourtHive/competition-factory/pull/6719)
- Expect `matchUpFilters.hasWinningSide` to filter: `true` keeps matchUps with a winningSide, `false` those without. Omit it to keep both. [#6891](https://github.com/CourtHive/competition-factory/pull/6891)
- Expect `matchUpFilters.hasParticipantsCount` to filter (at least N participants); the participants are counted in context, and an `inContext: false` call returns the stored matchUps it selects. [#6891](https://github.com/CourtHive/competition-factory/pull/6891) [#6987](https://github.com/CourtHive/competition-factory/pull/6987) (`dac749a8c`)
- Drop `matchUpStatus` from `resetScorecard` arguments. It was never read, and no status was set. A TypeScript caller that passes it in an object literal no longer type-checks. [#6920](https://github.com/CourtHive/competition-factory/pull/6920)
- Publish an event under the same `status` you pass to `competitionScheduleMatchUps({ usePublishState: true, status })`: draw, structure and round visibility are now read under that status, not always under `PUBLIC`. Expect an event published only under `PUBLIC` to be missing from a non-`PUBLIC` schedule. A call without `status` reads `PUBLIC`, as before. [#6995](https://github.com/CourtHive/competition-factory/pull/6995) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)

<!-- part: participantGovernor -->

<!-- end generated governor table -->

#### Participant routes retired in 8.0.0

- Read participant scales with `tools.rankings.getScaleValues({ participant })`. [#6775](https://github.com/CourtHive/competition-factory/pull/6775)
- Remove `getParticipantTimeItem`, `getPresenceExpectation`, `getPresenceRules`, `validateLineUp` and `validatePresenceAttribution` calls. [#6775](https://github.com/CourtHive/competition-factory/pull/6775)

#### Team assignment order

- Pass `sortOrder` to `scaledTeamAssignment` as `ASCENDING` (`'ASC'`) or `DESCENDING` (`'DESC'`) from `sortingConstants`. The value now sets the order: `ASCENDING`, or no `sortOrder`, assigns the lowest scale value first, and `DESCENDING` the highest first. Before, any `sortOrder` value, `ASCENDING` included, assigned the highest first, so a call that passed `ASCENDING` now assigns in the opposite order. Any other value is refused with `INVALID_VALUES` before anything is written. [#6990](https://github.com/CourtHive/competition-factory/pull/6990)

#### Participant matchUp opponents

- Expect `opponentParticipantInfo` on a participant's matchUp (`getParticipants({ withMatchUps: true, withOpponents: true })`) to be empty while the opponent is undecided. Before, it held one entry with an undefined `participantId`. [#6929](https://github.com/CourtHive/competition-factory/pull/6929)

#### Participant id pools

- Pass one id per created participant when you supply `uuids` to `addEventEntryPairs` (one per pair), `createTeamsFromParticipantAttributes` (one per new team) or `modifyPairAssignment` (one for the new pair), or omit `uuids` to mint. A supplied pool that runs short now refuses the call with `INSUFFICIENT_UUIDS` and writes nothing; 7.x topped it up with minted ids. [#6998](https://github.com/CourtHive/competition-factory/pull/6998) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)

<!-- part: status -->

### Status reason codes: keyed input, no positional array

- Replace `matchUpStatusCodes` in outcomes, fixtures and allow-lists with `sideStatusCodes` keyed by side number for exits or `matchUpStatusCode` for a match-wide reason. [#6664](https://github.com/CourtHive/competition-factory/pull/6664)
- Pass `clearStatusCodes: true` to clear retained reasons on an exit, and resubmit the reason when re-entering a cleared result. [#6664](https://github.com/CourtHive/competition-factory/pull/6664)
- Replace `positionalCodes` from `score-entry-state` with `keyedStatusCodes` and handle `undefined` when there is no reason. [#6664](https://github.com/CourtHive/competition-factory/pull/6664)
- Migrate reasons stored only in legacy positional arrays before a write removes the array from a touched matchUp. [#6664](https://github.com/CourtHive/competition-factory/pull/6664)
- Read the exiting side’s reason from its current side number after an upstream correction reorders the sides. [#6669](https://github.com/CourtHive/competition-factory/pull/6669)
- Keep a side’s reason only while its exit still stands, including a pending exit or one recorded beneath a BYE. [#6679](https://github.com/CourtHive/competition-factory/pull/6679)

<!-- part: exit-receipts -->

### Match-up exit receipt keys

- Read the immediate feeder from the stored receipt key and the originating matchUp from `sourceMatchUpId`. [#6737](https://github.com/CourtHive/competition-factory/pull/6737)
- Read side 1 or 2 from an in-context matchUp and preserve string feeder keys when copying stored `sideExitProvenance`. [#6739](https://github.com/CourtHive/competition-factory/pull/6739)
- Expect a receipt key `["fed", structureId, drawPosition]` for an exit recorded on a fed seat, a FEED_IN position no matchUp delivers; in-context queries resolve it to its side as they resolve feeder keys. [#6843](https://github.com/CourtHive/competition-factory/pull/6843)
- Correct the draw links or stored positions when a scoring write refuses with `ERR_INVALID_VALUES` because it cannot tie the receiving side to the feeder that sends the participant there; `force: true` does not bypass it. [#6737](https://github.com/CourtHive/competition-factory/pull/6737) [#6823](https://github.com/CourtHive/competition-factory/pull/6823)

### Migrate stored side exit receipts offline

- Dry-run `pnpm migrate:side-exit-receipts /absolute/export.jsonl` from a built checkout against tournament records wrapped in `data`. [#6738](https://github.com/CourtHive/competition-factory/pull/6738)
- Review unresolved receipts before adding `--output /absolute/new.jsonl` to write a separate migrated export. [#6738](https://github.com/CourtHive/competition-factory/pull/6738)

<!-- part: team-line-actions -->

### TEAM line action payloads

- Fill `newParticipantId`, not `participantId`, in the `REPLACE_PARTICIPANT` payload that `matchUpActions` offers for a TEAM line. [#6847](https://github.com/CourtHive/competition-factory/pull/6847)
- Expect `matchUpActions` not to offer `REMOVE_PARTICIPANT` on a TEAM line decided by a winner given without a score, unless the side has substituted; `removeTieMatchUpParticipantId` refuses it with `EXISTING_OUTCOME`. [#6862](https://github.com/CourtHive/competition-factory/pull/6862)
- Expect a `matchUpActions` policy's `enabledActions` and `disabledActions` to govern `ASSIGN`, `REMOVE_PARTICIPANT` and `REPLACE_PARTICIPANT` on a TEAM line, as they already governed `SUBSTITUTION`: a policy that disables them, or enables a list without them, no longer has them offered. `substituteWithoutScore` and `substituteAfterCompleted` are now read from an attached policy too, not only from one passed with the call. [#6888](https://github.com/CourtHive/competition-factory/pull/6888)
- Expect a TEAM dual side to lose its `lineUp` when the team's drawPosition is released from that dual, so its lines no longer name the team's players. [#6862](https://github.com/CourtHive/competition-factory/pull/6862)
- Expect a TEAM dual side to lose its `lineUp` when a cleared or changed result takes its team back out of a loser seat, on the seat's dual and on each dual the team reached from there past a BYE, and when a dual's own result is cleared, on the winner's side of the next dual. 7.x removed only the loser seat's own lineUp, and only when a line changed the result, so the lines of a dual with no team in the seat went on naming that team's players and a line result could be written against them; such a line result is now refused. [#7032](https://github.com/CourtHive/competition-factory/pull/7032) (`141c6fbcf`)
- Expect a hydrated TEAM dual side that holds no team to carry no `lineUp`, and the dual's lines to name nobody on that side, where 7.x showed a `lineUp` a departed team left stored there (a record written before #7032) and resolved the lines' players from it. Nothing is written; a side holding a team, and the draw's `lineUps` fallback, are unchanged. [#7034](https://github.com/CourtHive/competition-factory/pull/7034) (`31b6543d8`)

### TEAM line schedule conflicts

- Expect `getParticipants` to list a TEAM line scheduled on its own, with its own `scheduledDate` or `scheduledTime`, at that time only in a player's `scheduleItems`, and `scheduleAnalysis` to stop reporting conflicts for it at its dual's time. A line with neither still stands at its dual's date and time. [#6867](https://github.com/CourtHive/competition-factory/pull/6867)
- Expect `scheduleAnalysis` to read whether a walked-over or defaulted TEAM line was played from the line's own score, not its dual's, so such a line with no score is passed over as any other unplayed exit is. [#6867](https://github.com/CourtHive/competition-factory/pull/6867)
- Expect `getParticipants` to fill each schedule field a TEAM line lacks from its dual in a player's `scheduleItems`: a line with its own `scheduledTime` and no `scheduledDate` is listed on its dual's date at its own time, and judged there; a line with its own date and no time is at its dual's time; a line with no court of its own is on its dual's court. A line is never given its dual's `scoredTime`, `startTime` or `endTime`. [#6874](https://github.com/CourtHive/competition-factory/pull/6874)
- Expect a TEAM line to appear once per player in `scheduleItems`, and its result to count once in `statistics` and in ranking-profile `structureParticipation`, not twice. [#6874](https://github.com/CourtHive/competition-factory/pull/6874)
- Expect `scheduleAnalysis` to pass over a walkover or default with no score when it is scheduled before the other matchUp, as it already did when it was scheduled after. [#6874](https://github.com/CourtHive/competition-factory/pull/6874)
- Expect `getParticipants({ withScheduleItems: true })` to list each participant's scheduled matchUps in `scheduleItems` when it is asked for on its own; before, the items were filled only when another option such as `withMatchUps` or `scheduleAnalysis` was also given. [#6874](https://github.com/CourtHive/competition-factory/pull/6874)

### Competitive bands

- Expect every competitive-band path (inContext and `inContext: false` matchUps with `withCompetitiveness`, `getMatchUpCompetitiveProfile`, `getMatchUpsStats`, `getParticipantStats`, the competitiveness report) to band a matchUp by the policy attached nearest to it (structure, draw, event, then tournament), after `profileBands` or a passed policy. Labels change wherever a draw or event carries its own bands. [#6893](https://github.com/CourtHive/competition-factory/pull/6893)
- Expect a higher `pctSpread` for a match with a tiebreak set: the tiebreak game is no longer counted twice (`7-6(5) 6-1` reads 13-7, spread 54, COMPETITIVE). A set decided by a tiebreak alone still counts one game to its winner. [#6893](https://github.com/CourtHive/competition-factory/pull/6893)

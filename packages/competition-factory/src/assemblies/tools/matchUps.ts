/**
 * MatchUp shape validators over a matchUp the caller holds: stateless and positional. Their home is `tools.matchUps`:
 * the `matchUpGovernor` placement was removed in 8.0.0, and an engine returns `METHOD_REMOVED` for them.
 *
 * Below them, readers of matchUps the caller holds that take one params object and read no state (confirmed
 * stateless by the statelessGovernorTools test): analysis, margins and upsets, check-in, home
 * participant, context ids, round grouping and filtering, the matchUps to schedule, schedule locks and the court
 * grid. In 8.0.0 `matchUpGovernor` (and `scheduleGovernor` for `getMatchUpsToSchedule`, `matchUpScheduleLocked` and
 * `courtGridRows`) still exports them, and their engine routes are unchanged, except `participantScheduledMatchUps`,
 * `calculateMatchUpMargin` and `getMatchUpType`: those are here only, and an engine returns `METHOD_REMOVED` for them.
 */
export { validMatchUp, validMatchUps } from '@Validators/validMatchUp';

// params-object queries, also matchUpGovernor
export { participantScheduledMatchUps } from '@Query/matchUps/participantScheduledMatchUps';
export { getMatchUpContextIds } from '@Query/matchUp/getMatchUpContextIds';
export { getCheckedInParticipantIds } from '@Query/matchUp/getCheckedInParticipantIds';
export { getMatchUpCheckInState } from '@Query/matchUp/getMatchUpCheckInState';
export { calculateMatchUpMargin } from '@Query/matchUp/calculateMatchUpMargin';
export { getHomeParticipantId } from '@Query/matchUp/getHomeParticipantId';
export { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
export { getMatchUpUpset } from '@Query/matchUp/getMatchUpUpset';
export { analyzeMatchUp } from '@Query/matchUp/analyzeMatchUp';
export { getMatchUpType } from '@Query/matchUp/getMatchUpType';
export { getDualIssues } from '@Query/matchUp/getDualIssues';
export { filterMatchUps } from '@Query/filterMatchUps';

// params-object queries, also scheduleGovernor
export { getMatchUpsToSchedule } from '@Mutate/matchUps/schedule/scheduleMatchUps/getMatchUpsToSchedule';
export { matchUpScheduleLocked } from '@Query/matchUp/isScheduleLocked';
export { courtGridRows } from '@Helpers/scheduling/courtGridRows';

/**
 * Finish projection over matchUps the caller holds: no engine and no tournament record. It reads each matchUp's
 * `matchUpFormat`, `score` and status (and, for a team matchUp, its tieMatchUps and tieFormat), so a client that
 * receives matchUp rows from a server can project them where they are shown.
 * The same function is on the query and matchUp governors; this subpath carries only its own closure.
 */
export { projectMatchUpsFinish } from '@Query/matchUps/finishProjection/projectMatchUpsFinish';

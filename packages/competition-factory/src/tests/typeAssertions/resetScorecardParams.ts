import { tournamentEngine } from '../../index';

/**
 * `resetScorecard` takes no `matchUpStatus`: it was declared but never read, so a caller passing one was told nothing
 * and the matchUp's status was not set. Found by a documentation check. Checked by tsc.
 */
export function resetScorecardCompileChecks() {
  tournamentEngine.resetScorecard({ drawId: 'draw', matchUpId: 'matchUp', tiebreakReset: true });
  // @ts-expect-error resetScorecard does not set a matchUpStatus
  tournamentEngine.resetScorecard({ drawId: 'draw', matchUpId: 'matchUp', matchUpStatus: 'TO_BE_PLAYED' });
}

// constants and types
import type { DirectionPlan, MatchUpWrite, OutcomeView } from '../types';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

/**
 * A first result on a matchUp whose winner leaves across a link with no matchUp to arrive in yet (a qualifying
 * structure's last round, where no policy places the qualifier as the result is entered). Nobody is directed, so the write is the matchUp's
 * own result, as a final's is.
 */
export function winnerHeldAtLink(view: OutcomeView, write?: MatchUpWrite, direction?: DirectionPlan): boolean {
  const { targets, existing } = view;
  if (!write || !direction || targets.winner || !targets.winnerLink) return false;
  if (direction.winner || direction.loser || direction.produced || direction.converged || direction.decider)
    return false;
  // the progression policy seats the winner at once, at random: that placement is the old writer's
  if (view.draw.autoPlacesQualifiers) return false;
  if (targets.loserMatchUpId || view.isTeam || view.line) return false;
  return existing.matchUpStatus === TO_BE_PLAYED && !existing.winningSide;
}

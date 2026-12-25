import type { OutcomeView, PlanArgs } from '../types';
import { isDoubleExit } from '@Validators/isExit';

/** Advancement is chosen separately here. No winner was placed and no loser or BYE was sent on. */
export function unadvancedDoubleExit({ draw, existing, targets, line, isTeam }: OutcomeView) {
  return (
    !!draw.luckyBased &&
    !line &&
    !isTeam &&
    isDoubleExit(existing.matchUpStatus) &&
    !existing.winningSide &&
    !targets.winnerLink &&
    !targets.loserMatchUpId &&
    !targets.loserLink &&
    !targets.byeTarget
  );
}

// Only an undirected double exit can use the first winner's tally without withdrawing prior placements.
export function needsTallyWithdrawal({ route, view }: PlanArgs) {
  return (!!view.group || view.draw.tallied) && !(route === 'winner' && unadvancedDoubleExit(view));
}

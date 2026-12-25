import type { HydratedMatchUp } from '@Types/hydrated';
import { indexed, SINGLE_EXITS } from './planShared';
import { isDoubleExit } from '@Validators/isExit';
import type { OutcomeView } from '../types';

/**
 * Two losing players brought their exits to the same match. Clearing
 * either feeder leaves the other player and their pending exit there.
 * An exit produced by a double has no player and can independently own
 * a loser BYE. Leave that meeting, including one further on, alone.
 */
export function pairedCarriers(view: OutcomeView, match: HydratedMatchUp, sourceId?: string) {
  if (view.isTeam || view.line || !sourceId || match.matchUpId !== view.targets.loserMatchUpId) return false;
  if (match.sides?.length !== 2 || !match.sides.every((side) => side.participantId)) return false;
  const receipts = Object.values(match.sideExitProvenance ?? {});
  if (receipts.length !== 2 || !receipts.some((r) => r.sourceMatchUpId === sourceId)) return false;
  if (receipts[0].sourceMatchUpId === receipts[1].sourceMatchUpId) return false;
  for (const receipt of receipts) {
    const from = indexed(view, receipt.sourceMatchUpId);
    if (
      !from?.winningSide ||
      from.loserMatchUpId !== match.matchUpId ||
      !SINGLE_EXITS.has(from.matchUpStatus) ||
      from.matchUpStatus !== receipt.previousMatchUpStatus
    )
      return false;
    const loser = from.sides?.find((side) => side.sideNumber !== from.winningSide);
    if (!loser?.participantId || !match.sides.some((side) => side.participantId === loser.participantId)) return false;
  }
  return !view.inContextDrawMatchUps?.some(
    (next) =>
      isDoubleExit(next.matchUpStatus) &&
      Object.values(next.sideExitProvenance ?? {}).some((entry) => entry.sourceMatchUpId === match.matchUpId),
  );
}

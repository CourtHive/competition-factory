import { carriedExitStatus, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { indexed, reentersWinner, removesDirection } from './planShared';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import type { PlanArgs } from '../types';

/** A result can leave a verified arrival alone, clear an exit entered
 * here, or repeat an automatic award without changing the carrier. */
export function plansSourceReceipt({ view, request, write, route }: PlanArgs) {
  if (view.line || view.isTeam || !write) return false;
  const source = indexed(view, request.matchUpId);
  if (!source) return false;
  const entries = Object.entries(source.sideExitProvenance ?? {});
  if (entries.length !== 1) return false;
  const [side, receipt] = entries[0];
  if ((side !== '1' && side !== '2') || !view.retainedReceiptKey?.(source, Number(side))) return false;
  if (isRecordedHere(source)) return removesDirection(view, route, write);
  const status = carriedExitStatus(receipt);
  if (!status) return receipt.previousMatchUpStatus === COMPLETED && !view.existing.carriedExit;
  return (
    reentersWinner(view, route, write) &&
    write.matchUpStatus === view.existing.matchUpStatus &&
    status === write.matchUpStatus &&
    Number(side) !== write.winningSide
  );
}

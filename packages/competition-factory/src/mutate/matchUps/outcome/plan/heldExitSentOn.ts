import { indexed, onwardFrom, scoreless, sideOf } from './planShared';
import { blankScore } from '@Mutate/matchUps/outcome/plan/planShared';
import { producedAwardWriteOps } from './producedTarget';
import { isDoubleExit } from '@Validators/isExit';
import { holdsReasons } from '../reasons';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeView } from '../types';
import type { OutcomeOp } from '../ops';

const NONE: { holderId?: string; ops: OutcomeOp[] } = { ops: [] };

type Advance = Extract<OutcomeOp, { op: 'setMatchUpDrawPositions' }>;

/** the matchUp a planned BYE is placed in, where an exit stood pending on the other side: the BYE's holder */
function heldBeside(view: OutcomeView, ops: OutcomeOp[], advance: Advance): HydratedMatchUp | undefined {
  const byes = new Set(ops.flatMap((op) => (op.op === 'setMatchUpBye' ? [op.matchUpId] : [])));
  return view.inContextDrawMatchUps?.find(
    (matchUp) =>
      matchUp.winnerMatchUpId === advance.matchUpId &&
      byes.has(matchUp.matchUpId) &&
      (matchUp.matchUpStatus === WALKOVER || matchUp.matchUpStatus === DEFAULTED) &&
      !matchUp.winningSide,
  );
}

/**
 * A BYE this call places beside a pending exit sends the exit's position on, and v1's settle then sends the exit on
 * with it (`settleHeldExits`, `sendHeldExitsOn`): where a participant stands alone in the next matchUp they are awarded
 * it, under the origin the exit already carried, and go on. Planned for a double exit's produced exit, into a matchUp to be played holding that one
 * participant, no result, provenance, BYE or loser link, with a clean matchUp beyond or none. Empty where the plan
 * advances no such exit or the next matchUp is not this shape: the settle predicates then find the pass's work.
 */
export function heldExitSentOps(
  view: OutcomeView,
  planned: () => OutcomeOp[],
  requested?: MatchUpStatusUnion,
): { holderId?: string; ops: OutcomeOp[] } {
  // no other call places the BYE
  if (requested !== DOUBLE_WALKOVER && requested !== DOUBLE_DEFAULT) return NONE;
  const ops = planned();
  const advances = ops.filter((op): op is Advance => op.op === 'setMatchUpDrawPositions' && !!op.advancesThroughBye);
  const sent = advances.flatMap((advance) => {
    const holder = heldBeside(view, ops, advance);
    return holder ? [{ advance, holder }] : [];
  });
  if (!sent.length) return { ops: [] };
  if (sent.length > 1) return { ops: [] };
  const [{ advance, holder }] = sent;
  const next = indexed(view, advance.matchUpId);
  const origins = Object.values(holder.sideExitProvenance ?? {});
  if (!next || origins.length !== 1 || origins[0]?.matchUpStatus !== holder.matchUpStatus) return { ops: [] };
  // a carried single exit held there is announced by its carrier (`progressExitStatus`): v1's
  if (!isDoubleExit(origins[0].previousMatchUpStatus)) return { ops: [] };
  if (!scoreless(holder) || holdsReasons(holder)) return { ops: [] };
  const standing = (next.drawPositions ?? []).filter(Boolean) as number[];
  const arrived = advance.drawPositions.filter((position) => !standing.includes(position));
  if (standing.length !== 1 || arrived.length !== 1 || !holder.drawPositions?.includes(arrived[0])) return { ops: [] };
  const awardedSide = sideOf(next, standing[0]);
  // with both positions standing side 1 is the lower: planned only where the lone position already reads so
  if ((standing[0] < arrived[0] ? 1 : 2) !== awardedSide) return { ops: [] };
  const awarded = next.sides?.find((side) => side.sideNumber === awardedSide);
  if (!awardedSide || !awarded?.participantId || next.sides?.some((side) => side.bye)) return { ops: [] };
  if (next.matchUpStatus !== TO_BE_PLAYED || next.winningSide || next.loserMatchUpId) return { ops: [] };
  if (!scoreless(next) || holdsReasons(next) || Object.keys(next.sideExitProvenance ?? {}).length) return { ops: [] };
  const onward = next.winnerMatchUpId ? onwardFrom(view, next, standing[0]) : undefined;
  if (next.winnerMatchUpId && !onward) return { ops: [] };
  // a later write of this call into the matchUp beyond is not read here
  if (onward && ops.some((op) => 'matchUpId' in op && op.matchUpId === onward.matchUpId)) return { ops: [] };
  const key = JSON.stringify(['winner', next.structureId, holder.matchUpId]);
  const award = producedAwardWriteOps(
    next.matchUpId,
    holder.matchUpStatus as typeof WALKOVER,
    awardedSide,
    { [key]: origins[0] },
    onward,
  );
  return {
    holderId: holder.matchUpId,
    ops: award.map((op): OutcomeOp => {
      if (op.op === 'setMatchUpDrawPositions') return { ...op, announcesContext: undefined, advancesThroughBye: true };
      // v1's settle pass writes the award after the call's own results are announced in context
      // the carrier writes a blank score under either exit
      return op.op === 'setMatchUpResult'
        ? { ...op, resetsScore: true, score: blankScore(), settlesAfterAwards: true }
        : op;
    }),
  };
}

/**
 * The BYE placed beside the exit sent on keeps the exit's scored time until v1's `reconcileScoredTimes` takes it, and
 * the call's own produced DEFAULTED takes its time there too, after its origin.
 */
export function keepHeldScoredTime(ops: OutcomeOp[], holderId?: string) {
  if (!holderId) return;
  for (const [at, op] of ops.entries()) {
    if (op.op === 'setMatchUpBye' && op.matchUpId === holderId) ops[at] = { ...op, leavesScoredTime: true };
    const next = ops[at + 1];
    if (
      op.op === 'setMatchUpResult' &&
      op.matchUpStatus === DEFAULTED &&
      !op.resetsScore &&
      next?.op === 'mergeSideExitProvenance' &&
      next.matchUpId === op.matchUpId
    )
      ops[at] = { ...op, timedAtStamp: true };
  }
}

import { collapseDoubleExitStatus } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { arrivalOps, arrivalReturnOps, winnerPlacementOps } from './directionOps';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { indirectRelayReset, unwoundOps } from './unwindPath';
import { canRedirectWinner } from './dissolvedConvergence';
import { isDoubleExit } from '@Validators/isExit';
import { unwoundSeatOps } from './unwindSeats';
import { holdsReasons } from '../reasons';
import { resultOps } from './resultOps';
import {
  bareResultRequest,
  blankScore,
  CLEAR_SCORE,
  directsElsewhere,
  exitWriteIsV1s,
  indexed,
  positionsOf,
  scoreless,
  seatKey,
  sideOf,
  structureStamps,
  unwoundClean,
} from './planShared';

// constants and types
import { BYE, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { OutcomePlan, OutcomeView, PlanArgs, WinnerLoserSeat } from '../types';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from '../ops';

type Carried = typeof WALKOVER | typeof DEFAULTED;

function refresh(matchUp: HydratedMatchUp, announcesContext = true): OutcomeOp[] {
  const { matchUpId, matchUpStatus } = matchUp;
  if (!matchUpStatus) return [];
  return [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      resetsScore: true,
      score: blankScore(),
      ...(announcesContext ? { retainedExitPlanned: true } : { announcesContext: false }),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
}

/** The loser still carries an exit along the same position. Replace its receipt at each BYE
 * and at the meeting with the other exit. Never put the position into those matches twice. */
function continuingCarry(view: OutcomeView, source: HydratedMatchUp, seat: WinnerLoserSeat, status: Carried) {
  const ops: OutcomeOp[] = [];
  const { drawPosition, structureId } = seat;
  const visited = new Set<string>();
  let at = indexed(view, seat.matchUpId);
  while (at && !visited.has(at.matchUpId)) {
    if (at.structureId !== structureId || at.loserMatchUpId || at.winningSide || !scoreless(at) || holdsReasons(at))
      return undefined;
    const side = sideOf(at, drawPosition);
    if (!side || at.sides?.some((s) => s.sideNumber === side && (s.participantId || s.bye || s.qualifier)))
      return undefined;
    const old = at.sideExitProvenance?.[side];
    const key = view.retainedReceiptKey?.(at, side);
    if (
      !key ||
      !carriedExitStatus(old) ||
      old?.sourceMatchUpId !== source.matchUpId ||
      old.previousMatchUpStatus !== source.matchUpStatus
    )
      return undefined;
    ops.push(...refresh(at), {
      op: 'mergeSideExitProvenance',
      matchUpId: at.matchUpId,
      provenance: {
        [key]: { matchUpStatus: status, previousMatchUpStatus: status, sourceMatchUpId: source.matchUpId },
      },
    });
    visited.add(at.matchUpId);
    const other = at.sideExitProvenance?.[3 - side];
    if (at.matchUpStatus !== BYE) {
      const held = carriedExitStatus(other);
      const foreign = indexed(view, other?.sourceMatchUpId);
      if (
        !held ||
        !foreign ||
        foreign.matchUpStatus !== other?.previousMatchUpStatus ||
        foreign.matchUpId === source.matchUpId
      )
        return undefined;
      if (!isDoubleExit(at.matchUpStatus) || collapseDoubleExitStatus([held, status]) !== at.matchUpStatus)
        return undefined;
      return { landing: at, ops, visited };
    }
    if (other || !at.sides?.some((s) => s.sideNumber !== side && s.bye)) return undefined;
    at = indexed(view, at.winnerMatchUpId);
  }
  return undefined;
}

/** The surviving double exit still feeds an empty seat. Its stamped result and the final's
 * standing position remain. The other half of the draw releases an independent award. */
function heldExit(view: OutcomeView, landing: HydratedMatchUp, seat: WinnerLoserSeat) {
  const held = indexed(view, landing.winnerMatchUpId);
  if (!held || held.matchUpId !== seat.matchUpId || held.structureId !== landing.structureId || !seat.seat?.free)
    return undefined;
  const [receipt, ...more] = Object.values(held.sideExitProvenance ?? {});
  if (
    !receipt ||
    !carriedExitStatus(receipt) ||
    more.length ||
    receipt.sourceMatchUpId !== landing.matchUpId ||
    receipt.previousMatchUpStatus !== landing.matchUpStatus
  )
    return undefined;
  if (
    held.matchUpStatus !== carriedExitStatus(receipt) ||
    held.sides?.some((s) => s.participantId || s.bye || s.qualifier) ||
    !held.schedule?.scoredTime ||
    held.winningSide ||
    held.loserMatchUpId ||
    !scoreless(held) ||
    holdsReasons(held)
  )
    return undefined;
  const final = indexed(view, held.winnerMatchUpId);
  if (
    !final ||
    final.structureId !== held.structureId ||
    final.winnerMatchUpId ||
    final.loserMatchUpId ||
    final.winningSide ||
    final.matchUpStatus !== TO_BE_PLAYED ||
    !unwoundClean(final, new Set())
  )
    return undefined;
  if (![held, final].every((m) => positionsOf(m).length === 1 && positionsOf(m)[0] === seat.drawPosition))
    return undefined;
  return [...refresh(held), ...refresh(final, false)];
}

/** The two exits still meet after the correction. Keep that path in place and
 * withdraw only the award the new winner displaces, including its propagated BYE. */
export function replacementAfterExit(args: PlanArgs): OutcomePlan | undefined {
  const { view, write, request, drawDefinition, rebuild } = args;
  const { targets } = view;
  const status = request.matchUpStatus;
  if (
    args.route !== 'winner' ||
    !write?.winningSide ||
    !request.matchUpId ||
    !isDoubleExit(view.existing.matchUpStatus)
  )
    return undefined;
  if (!rebuild || !drawDefinition || view.isTeam || view.line || view.group || view.draw.propagatesByeOnDoubleExit)
    return undefined;
  if (
    (status !== WALKOVER && status !== DEFAULTED) ||
    !request.flags.propagateExitStatus ||
    !bareResultRequest(request) ||
    exitWriteIsV1s(request, view, write)
  )
    return undefined;
  const source = indexed(view, request.matchUpId);
  if (
    !source ||
    !source.structureId ||
    source.winningSide ||
    holdsReasons(source) ||
    targets.winnerLink ||
    targets.loserLink?.linkCondition
  )
    return undefined;
  const levels = targets.unwindLoserSeats;
  const [own, indirect, pending] = levels?.map((level) => level.loserSeat) ?? [];
  if (!canRedirectWinner(args)) return undefined;
  if (
    !own?.seat?.free ||
    !own.seat.opponentBye ||
    !indirect?.seat?.byeFromPropagation ||
    !pending ||
    levels?.slice(3).some((l) => l.loserSeat)
  )
    return undefined;
  if (
    own.structureId === source.structureId ||
    own.structureId !== indirect.structureId ||
    own.structureId !== pending.structureId ||
    own.matchUpId !== source.loserMatchUpId
  )
    return undefined;
  const award = indexed(view, source.winnerMatchUpId);
  if (!award?.winningSide || award.loserMatchUpId !== indirect.matchUpId || award.structureId !== source.structureId)
    return undefined;
  const carry = continuingCarry(view, source, own, status);
  if (!carry) return undefined;
  const standing = heldExit(view, carry.landing, pending);
  if (!standing) return undefined;
  const seatOps = unwoundSeatOps(
    view,
    indirect,
    true,
    new Set([seatKey(indirect)]),
    new Set(),
    false,
    undefined,
    true,
    true,
  );
  if (!seatOps?.some((op) => op.op === 'clearMatchUpBye' && indirectRelayReset(view, op, seatOps))) return undefined;
  const retained = new Set([...carry.visited, ...standing.flatMap((op) => ('matchUpId' in op ? [op.matchUpId] : []))]);
  if (seatOps.some((op) => 'matchUpId' in op && retained.has(op.matchUpId))) return undefined;

  // Only the winner path remains to unwind. The loser's carry and its onward exit stand,
  // and the withdrawal of the intervening BYE was certified above.
  const unwind = unwoundOps(view, request, CLEAR_SCORE, drawDefinition, true, [own, indirect, pending]);
  if (!unwind.ops.length || unwind.reannounced.length) return undefined;
  const before = [...unwind.ops, ...seatOps];
  const after = rebuild(before, 'winner');
  const direction = after?.direction;
  const loser = direction?.loser;
  if (
    !after ||
    !direction?.winner ||
    directsElsewhere(direction) ||
    !loser?.arrives ||
    loser.exit !== status ||
    !loser.participantId
  )
    return undefined;
  if (
    direction.winner.matchUpId !== award.matchUpId ||
    loser.matchUpId !== own.matchUpId ||
    after.view.targets.loserTargetDrawPosition !== own.drawPosition ||
    !after.view.targets.loserTargetSeat?.free
  )
    return undefined;
  if (targets.seededParticipantIds?.includes(loser.participantId)) return undefined;
  const arrival = arrivalOps(after.view, loser);
  return {
    shape: 'direction',
    ops: [
      ...before,
      ...resultOps(request, write, request.matchUpId),
      ...winnerPlacementOps(after.view, 'winner', write, direction.winner),
      ...arrival,
      ...arrivalReturnOps(arrival),
      ...carry.ops,
      ...standing,
      ...structureStamps([...before, ...arrival], source.structureId),
      { op: 'stampUpdatedAt', entity: 'structure', id: source.structureId },
      { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
    ],
  };
}

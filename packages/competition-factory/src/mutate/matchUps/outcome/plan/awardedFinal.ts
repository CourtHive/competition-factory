import { arrivalOps, arrivalReturnOps, winnerPlacementOps } from './directionOps';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { liveWinnerAward } from './awardedWinner';
import { isDoubleExit } from '@Validators/isExit';
import { holdsReasons } from '../reasons';
import { resultOps } from './resultOps';
import {
  bareResultRequest,
  blankScore,
  cleanByeHome,
  indexed,
  positionsOf,
  scoreless,
  structureStamps,
} from './planShared';

// constants and types
import { BYE, COMPLETED, DEAD_RUBBER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { OutcomePlan, OutcomeView, PlanArgs, WinnerLoserSeat } from '../types';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from '../ops';

const stamp = (m: HydratedMatchUp): OutcomeOp => ({ op: 'stampUpdatedAt', entity: 'matchUp', id: m.matchUpId });
const clear = (m: HydratedMatchUp): OutcomeOp => ({
  op: 'setMatchUpResult',
  matchUpId: m.matchUpId,
  matchUpStatus: TO_BE_PLAYED,
  score: blankScore(),
  resetsScore: true,
});
const withdraw = (s: WinnerLoserSeat): OutcomeOp => ({
  op: 'withdrawBye',
  drawPosition: s.drawPosition,
  structureId: s.structureId,
});
type Change = Extract<OutcomeOp, { op: 'setMatchUpDrawPositions' }>;
const position = (
  m: HydratedMatchUp,
  drawPositions: number[],
  change: Omit<Change, 'op' | 'matchUpId' | 'drawPositions'>,
): OutcomeOp[] => [{ op: 'setMatchUpDrawPositions', matchUpId: m.matchUpId, drawPositions, ...change }, stamp(m)];
const unplayed = (m: HydratedMatchUp) =>
  !m.winningSide && scoreless(m) && !holdsReasons(m) && !Object.keys(m.sideExitProvenance ?? {}).length;

/** If the awardee also won the next round by exit, only that round's independent
 * receipt survives. Its loser BYE stays in the Backdraw and its scored time stands. */
function pendingAward(view: OutcomeView, award: HydratedMatchUp, next: HydratedMatchUp): OutcomeOp[] | undefined {
  const [removedDrawPosition] = positionsOf(award);
  if (
    !next.winningSide ||
    next.structureId !== award.structureId ||
    !scoreless(next) ||
    holdsReasons(next) ||
    positionsOf(next).length !== 1 ||
    positionsOf(next)[0] !== removedDrawPosition
  )
    return undefined;
  const side = 3 - next.winningSide;
  const retained = next.sideExitProvenance?.[side];
  const arrival = next.sideExitProvenance?.[next.winningSide];
  if (arrival && (arrival.sourceMatchUpId !== award.matchUpId || arrival.matchUpStatus)) return undefined;
  const source = indexed(view, retained?.sourceMatchUpId);
  if (
    !retained ||
    !source ||
    source.winnerMatchUpId !== next.matchUpId ||
    !isDoubleExit(source.matchUpStatus) ||
    source.winningSide ||
    !scoreless(source) ||
    holdsReasons(source) ||
    source.structureId !== next.structureId ||
    source.matchUpStatus !== retained.previousMatchUpStatus ||
    carriedExitStatus(retained) !== next.matchUpStatus
  )
    return undefined;
  const key = view.retainedReceiptKey?.(next, side);
  if (!key) return undefined;
  return [
    ...position(next, [], { removedDrawPosition, withdrawsPendingAward: true }),
    { op: 'setSideExitProvenance', matchUpId: next.matchUpId, provenance: { [key]: retained } },
  ];
}

/** The loser and the withdrawn award's BYE meet after a BYE passage. At their
 * meeting point both old advances stop, including any BYE sent into the final. */
function backdraw(
  view: OutcomeView,
  own: WinnerLoserSeat,
  indirect: WinnerLoserSeat,
  final: HydratedMatchUp,
  held?: WinnerLoserSeat,
) {
  const home = indexed(view, own.matchUpId);
  const next = indexed(view, home?.winnerMatchUpId);
  const meeting = indexed(view, next?.winnerMatchUpId);
  const other = indexed(view, indirect.matchUpId);
  const last = held ? indexed(view, meeting?.winnerMatchUpId) : meeting;
  if (!home || !next || !meeting || !other || !last || last.winnerMatchUpId !== final.matchUpId) return undefined;
  for (const m of [home, next, meeting, other, last]) {
    if (
      !cleanByeHome(m) ||
      m.structureId !== own.structureId ||
      positionsOf(m).length !== 2 ||
      m.sides?.filter((s) => s.bye).length !== 2
    )
      return undefined;
  }
  const loser = own.drawPosition,
    withdrawn = indirect.drawPosition;
  if (
    !positionsOf(home).includes(loser) ||
    !positionsOf(other).includes(withdrawn) ||
    !positionsOf(meeting).includes(withdrawn)
  )
    return undefined;
  const stayed = positionsOf(next).filter((p) => !positionsOf(home).includes(p));
  if (stayed.length !== 1 || !positionsOf(meeting).some((p) => p !== withdrawn && positionsOf(next).includes(p)))
    return undefined;
  const release: OutcomeOp[] = [];
  if (held) {
    if (
      held.matchUpId !== last.matchUpId ||
      !held.seat?.byeFromPropagation ||
      other.winnerMatchUpId !== meeting.matchUpId ||
      other === next
    )
      return undefined;
    const kept = positionsOf(last).filter((p) => !positionsOf(meeting).includes(p));
    if (kept.length !== 1 || kept[0] !== held.drawPosition) return undefined;
    release.push(...position(last, kept, { withdrawnByePosition: withdrawn }));
  } else if (other !== meeting) return undefined;
  release.push({ op: 'clearMatchUpBye', matchUpId: meeting.matchUpId, drawPosition: withdrawn });
  const advance = (m: HydratedMatchUp, p: number) =>
    position(
      m,
      [p, loser].sort((a, b) => a - b),
      { placedDrawPosition: loser },
    );
  return { release, through: [...advance(next, stayed[0]), ...advance(meeting, withdrawn)] };
}

/** Both final links point at the unused Decider. Only the Main awardee stands
 * there. A played winner changes both paths and takes that assignment back. */
export function awardedFinal(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, write, direction, drawDefinition } = args;
  if (
    args.route !== 'winner' ||
    view.drawType !== DOUBLE_ELIMINATION ||
    !view.draw.propagatesByeOnDoubleExit ||
    !drawDefinition ||
    !write?.winningSide ||
    write.matchUpStatus !== COMPLETED ||
    !bareResultRequest(request) ||
    request.matchUpStatus ||
    !direction?.loser?.arrives ||
    direction.loser.exit ||
    direction.loser.converged
  )
    return undefined;
  const levels = view.targets.unwindLoserSeats ?? [];
  const source = indexed(view, request.matchUpId);
  if (!source?.structureId || levels[0]?.matchUpId !== source.matchUpId || (levels.length !== 4 && levels.length !== 5))
    return undefined;
  const live = liveWinnerAward(view, source, drawDefinition);
  if (
    !live?.indirect ||
    direction.loser.matchUpId !== live.own.matchUpId ||
    direction.winner?.matchUpId !== live.award.matchUpId
  )
    return undefined;
  const { award, own, indirect, participantId } = live;
  const intermediate = levels.length === 5 ? indexed(view, award.winnerMatchUpId) : undefined;
  if (
    levels.length === 5 &&
    (!intermediate || !levels[2].loserSeat || intermediate.loserMatchUpId !== levels[2].loserSeat.matchUpId)
  )
    return undefined;
  const final = indexed(view, (intermediate ?? award).winnerMatchUpId);
  const decider = indexed(view, final?.winnerMatchUpId);
  if (
    !final ||
    !decider?.structureId ||
    final.structureId !== source.structureId ||
    final.matchUpStatus !== BYE ||
    !unplayed(final) ||
    final.loserMatchUpId !== decider.matchUpId ||
    decider.matchUpStatus !== DEAD_RUBBER ||
    !unplayed(decider) ||
    decider.loserMatchUpId ||
    decider.winnerMatchUpId ||
    positionsOf(decider).length !== 2
  )
    return undefined;
  const bye = final.sides?.find((s) => s.bye)?.drawPosition;
  const occupant = decider.sides?.find((s) => s.participantId === participantId);
  const structure = drawDefinition.structures?.find((s) => s.structureId === decider.structureId);
  if (
    !bye ||
    !final.sides?.some((s) => s.participantId === participantId) ||
    occupant?.drawPosition !== 1 ||
    structure?.seedAssignments?.length !== 0 ||
    !('positionAssignments' in structure) ||
    structure.positionAssignments?.filter((s) => s.participantId || s.bye || s.qualifier).length !== 1
  )
    return undefined;
  const pending = intermediate ? pendingAward(view, award, intermediate) : [];
  const lower = backdraw(view, own, indirect, final, intermediate ? levels[2].loserSeat : undefined);
  const arrival = arrivalOps(view, direction.loser);
  const winner = winnerPlacementOps(view, 'winner', write, direction.winner);
  if (!pending || !lower || !arrival.length || !winner.length) return undefined;
  const ops: OutcomeOp[] = [
    ...pending,
    { op: 'clearPosition', drawPosition: occupant.drawPosition, participantId, structureId: decider.structureId },
    clear(decider),
    stamp(decider),
    withdraw(indirect),
    withdraw(own),
    ...lower.release,
    clear(award),
    { op: 'setSideExitProvenance', matchUpId: award.matchUpId },
    stamp(award),
    ...resultOps(request, write, source.matchUpId),
    ...winner,
    ...arrival,
    ...lower.through,
    ...arrivalReturnOps(arrival),
    ...position(final, [], { removedDrawPosition: bye, clearsPendingExit: true }),
  ];
  return {
    shape: 'direction',
    ops: [
      ...ops,
      ...structureStamps(ops, source.structureId, drawDefinition),
      { op: 'stampUpdatedAt', entity: 'structure', id: source.structureId },
      { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
    ],
  };
}

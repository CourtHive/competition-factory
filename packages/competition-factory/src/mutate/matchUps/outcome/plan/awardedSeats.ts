import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { cleanByeHome, indexed, positionsOf, scoreless } from './planShared';
import { isDoubleExit } from '@Validators/isExit';
import { unwoundSeatOps } from './unwindSeats';
import { unwindWalk } from '../unwindWalk';
import { holdsReasons } from '../reasons';

// constants and types
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { OutcomeView, WinnerLoserSeat } from '../types';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { LiveAward } from './awardedWinner';
import type { OutcomeOp } from '../ops';

type Seats = Map<number, OutcomeOp[]>;

const withdraw = (seat: WinnerLoserSeat): OutcomeOp => ({
  op: 'withdrawBye',
  structureId: seat.structureId,
  drawPosition: seat.drawPosition,
});

/** Both loser links supplied BYEs to one passage. Its first match stays a BYE.
 * Reopen the second and bring the independent exit back from the final. */
function pairedPassage(
  view: OutcomeView,
  own: WinnerLoserSeat,
  indirect: WinnerLoserSeat,
  home: HydratedMatchUp,
): Seats | undefined {
  const next = indexed(view, home.winnerMatchUpId);
  if (!own.seat?.opponentBye || !cleanByeHome(home) || !cleanByeHome(next) || next.matchUpId !== indirect.matchUpId)
    return undefined;
  if ([home, next].some((m) => m.sides?.filter((s) => s.bye).length !== 2)) return undefined;
  const pair = positionsOf(next);
  if (!pair.includes(own.drawPosition) || !pair.includes(indirect.drawPosition) || !indirect.seat?.opponentBye)
    return undefined;
  const held = indexed(view, next.winnerMatchUpId);
  const final = indexed(view, held?.winnerMatchUpId);
  if (!held || !final || held.matchUpStatus !== BYE || final.winnerMatchUpId || !final.schedule?.scoredTime)
    return undefined;
  if (
    [held, final].some(
      (m) => m.loserMatchUpId || m.structureId !== own.structureId || m.winningSide || !scoreless(m) || holdsReasons(m),
    )
  )
    return undefined;
  if (positionsOf(held).length !== 1 || positionsOf(held)[0] !== indirect.drawPosition || positionsOf(final).length)
    return undefined;
  const receipts = Object.entries(held.sideExitProvenance ?? {});
  const [side, exit] = receipts.find(([, p]) => isDoubleExit(p.previousMatchUpStatus)) ?? [];
  const status = carriedExitStatus(exit);
  const origin = indexed(view, exit?.sourceMatchUpId);
  if (!side || !exit || !status || !origin || origin.matchUpStatus !== exit.previousMatchUpStatus) return undefined;
  const bye = held.sideExitProvenance?.[3 - Number(side)];
  if (bye && (bye.sourceMatchUpId !== next.matchUpId || bye.matchUpStatus !== BYE)) return undefined;
  const producer = indexed(view, origin.winnerMatchUpId);
  if (
    !producer ||
    origin.structureId !== own.structureId ||
    origin.winningSide ||
    !scoreless(origin) ||
    holdsReasons(origin)
  )
    return undefined;
  if (producer !== held) {
    if (producer.matchUpStatus !== BYE || producer.winnerMatchUpId !== held.matchUpId || producer.winningSide)
      return undefined;
    const [prior, ...others] = Object.values(producer.sideExitProvenance ?? {});
    if (!prior || others.length || prior.sourceMatchUpId !== origin.matchUpId || carriedExitStatus(prior) !== status)
      return undefined;
  }
  const [copy, ...more] = Object.values(final.sideExitProvenance ?? {});
  const key = view.retainedReceiptKey?.(held, Number(side));
  if (
    !key ||
    more.length ||
    !copy ||
    copy.sourceMatchUpId !== origin.matchUpId ||
    carriedExitStatus(copy) !== status ||
    final.matchUpStatus !== status
  )
    return undefined;
  return new Map<number, OutcomeOp[]>([
    [0, [withdraw(own), { op: 'clearMatchUpBye', matchUpId: next.matchUpId, drawPosition: own.drawPosition }]],
    [
      1,
      [
        withdraw(indirect),
        { op: 'stampUpdatedAt', entity: 'matchUp', id: next.matchUpId },
        {
          op: 'setMatchUpDrawPositions',
          matchUpId: held.matchUpId,
          drawPositions: [],
          releasedDrawPosition: indirect.drawPosition,
        },
        {
          op: 'setMatchUpResult',
          matchUpId: held.matchUpId,
          matchUpStatus: status,
          retainedExitPlanned: true,
          announcedAs: 'assignMatchUpDrawPosition',
        },
        { op: 'setSideExitProvenance', matchUpId: held.matchUpId, provenance: { [key]: exit } },
        { op: 'stampUpdatedAt', entity: 'matchUp', id: held.matchUpId },
        {
          op: 'setMatchUpResult',
          matchUpId: final.matchUpId,
          matchUpStatus: TO_BE_PLAYED,
          announcedAs: 'reconcileScoredTimes',
        },
        { op: 'setSideExitProvenance', matchUpId: final.matchUpId },
        { op: 'stampUpdatedAt', entity: 'matchUp', id: final.matchUpId },
      ],
    ],
  ]);
}

/** A Backdraw finalist advanced into the same Main final the awardee reached.
 * The two draw positions can differ, so find that finalist by identity. */
function linkedRelease(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  own: WinnerLoserSeat,
  indirect: WinnerLoserSeat,
  awardee: string,
): Seats | undefined {
  const { inContextDrawMatchUps, targets } = view;
  if (view.drawType !== DOUBLE_ELIMINATION || !inContextDrawMatchUps) return undefined;
  const back = inContextDrawMatchUps.find(
    (m) =>
      m.structureId === own.structureId && indexed(view, m.winnerMatchUpId)?.structureId === targets.source.structureId,
  );
  const final = indexed(view, back?.winnerMatchUpId);
  if (
    !back ||
    !final ||
    final.matchUpStatus !== TO_BE_PLAYED ||
    !targets.unwindLoserSeats?.some((l) => l.matchUpId === final.matchUpId)
  )
    return undefined;
  const passenger = back.sides?.find((s) => s.participantId);
  if (passenger && (back.matchUpId !== indirect.matchUpId || !cleanByeHome(back))) return undefined;
  if (!passenger && (back.matchUpStatus !== TO_BE_PLAYED || positionsOf(final).length)) return undefined;
  const segments = unwindWalk({
    inContextDrawMatchUps,
    drawDefinition,
    propagatesBye: true,
    seats: [indirect, own],
    reopens: back.matchUpId,
  });
  if (!segments) return undefined;
  const [upper, lower] = segments;
  if (passenger) {
    const writes = segments.flat();
    const backPosition = passenger.drawPosition;
    const finalist = final.sides?.find((s) => s.participantId === awardee);
    if (!backPosition || !finalist || passenger.participantId === awardee) return undefined;
    const position = final.sides?.find((s) => s.participantId === passenger.participantId)?.drawPosition;
    if (
      !position ||
      positionsOf(final).length !== 2 ||
      !writes.some((o) => o.op === 'clearMatchUpBye' && o.matchUpId === back.matchUpId)
    )
      return undefined;
    if (
      !writes.some(
        (o) =>
          o.op === 'setMatchUpDrawPositions' &&
          o.matchUpId === back.matchUpId &&
          !o.drawPositions.includes(backPosition),
      )
    )
      return undefined;
    lower.push({
      op: 'setMatchUpDrawPositions',
      matchUpId: final.matchUpId,
      drawPositions: positionsOf(final).filter((p) => p !== position),
      releasedDrawPosition: position,
    });
  }
  return new Map([
    [0, lower],
    [1, upper],
  ]);
}

export function awardedSeats(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  { own, indirect, participantId }: LiveAward,
  withdrawn: Set<string>,
): Seats | undefined {
  const home = indexed(view, own.matchUpId);
  if (!home || home.matchUpStatus !== BYE || home.loserMatchUpId) return undefined;
  if (indirect && indirect.structureId !== own.structureId) return undefined;
  if (Object.keys(home.sideExitProvenance ?? {}).length) {
    if (indirect?.seat?.opponentBye) return undefined;
    const ops = unwoundSeatOps(view, own, 'returningCarrier', withdrawn);
    if (ops?.some((o) => o.op === 'setMatchUpDrawPositions' && o.releasedDrawPosition)) return new Map([[0, ops]]);
    return undefined;
  }
  if (!indirect) return undefined;
  return (
    pairedPassage(view, own, indirect, home) ??
    (participantId ? linkedRelease(view, drawDefinition, own, indirect, participantId) : undefined)
  );
}

/** The new loser replaces the returning carrier. Use the positions left by
 * each withdrawal, since the view still includes the carrier all the way to the landing. */
export function returnedCarrierAdvance(
  view: OutcomeView,
  program: OutcomeOp[],
  next: HydratedMatchUp,
  drawPosition: number,
): OutcomeOp[] | undefined {
  const release = program.find((o) => o.op === 'setMatchUpDrawPositions' && o.releasedDrawPosition);
  if (release?.op !== 'setMatchUpDrawPositions' || indexed(view, release.matchUpId)?.winningSide) return undefined;
  const ops: OutcomeOp[] = [];
  let at: HydratedMatchUp | undefined = next;
  for (let i = 0; at && i < program.length; i++) {
    const { matchUpId, winnerMatchUpId } = at;
    const step = program.find((o) => o.op === 'setMatchUpDrawPositions' && o.matchUpId === matchUpId);
    if (step?.op !== 'setMatchUpDrawPositions') return undefined;
    const drawPositions = [...step.drawPositions, drawPosition].sort((a, b) => a - b);
    ops.push(
      { op: 'setMatchUpDrawPositions', matchUpId, drawPositions, placedDrawPosition: drawPosition },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    );
    if (step.releasedDrawPosition) return ops;
    // Only a standing BYE passes the arrival on. A reopened award may release its
    // former winner farther down the draw, but that seat is not the carrier's.
    if (at.matchUpStatus !== BYE) return undefined;
    at = indexed(view, winnerMatchUpId);
  }
  return undefined;
}

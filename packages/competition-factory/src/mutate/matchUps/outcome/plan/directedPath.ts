import { indexed, positionsOf, scoreless, sideDrawPosition, sideOf, unwoundClean } from './planShared';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { isDoubleExit } from '@Validators/isExit';
import { holdsReasons } from '../reasons';

// constants and types
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import type { SideExitProvenance } from '@Types/tournamentTypes';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { OutcomeView } from '../types';
import type { OutcomeOp } from '../ops';

/**
 * A result taken back whose winner went on past the next matchUp, through a BYE there or by the award of an exit waiting
 * there. v1 takes their position out of every later round that holds it (`removeSubsequentRoundsParticipant`): a matchUp
 * a BYE holds stays a BYE, one to be played stays so, and an awarded exit waits again with its own provenance alone.
 */
type Level = {
  matchUp: HydratedMatchUp;
  /** an awarded exit's provenance, which waits again once the awardee has gone */
  waiting?: SideExitProvenance;
  /** the waiting exit is a participant's, who stands opposite */
  carrier?: boolean;
};

export type DirectedPath = { drawPosition: number; levels: Level[] };

const NONE: Set<string> = new Set();

/**
 * Every later matchUp the stored result's winner holds a place in, with what each is left as. Undefined where the next
 * matchUp alone holds them and is to be played (the plain removal's), or where any of them holds anything else: a
 * result, codes, a third party's provenance, or a place across a link.
 */
export function directedPath(view: OutcomeView, sourceMatchUpId?: string): DirectedPath | undefined {
  const { targets, existing } = view;
  const drawPosition = sideDrawPosition(view, existing.winningSide as 1 | 2);
  const { structureId } = targets.source;
  if (!drawPosition || !sourceMatchUpId) return undefined;
  const levels: Level[] = [];
  let feederId = sourceMatchUpId;
  let matchUp = indexed(view, targets.winnerMatchUpId);
  while (matchUp && positionsOf(matchUp).includes(drawPosition)) {
    const level =
      matchUp.structureId === structureId ? directedLevel(view, matchUp, drawPosition, feederId) : undefined;
    if (!level) return undefined;
    levels.push(level);
    feederId = matchUp.matchUpId;
    matchUp = indexed(view, matchUp.winnerMatchUpId);
  }
  // across a link they stand under another position, which this walk does not follow
  if (matchUp && matchUp.structureId !== structureId && !unwoundClean(matchUp, NONE)) return undefined;
  const plain = levels.length === 1 && !levels[0].waiting && levels[0].matchUp.matchUpStatus !== BYE;
  return levels.length && !plain ? { drawPosition, levels } : undefined;
}

function directedLevel(
  view: OutcomeView,
  matchUp: HydratedMatchUp,
  drawPosition: number,
  feederId: string,
): Level | undefined {
  if (!scoreless(matchUp) || holdsReasons(matchUp)) return undefined;
  if (matchUp.winningSide) return awardedLevel(view, matchUp, drawPosition, feederId);
  if (Object.keys(matchUp.sideExitProvenance ?? {}).length) return undefined;
  if (matchUp.matchUpStatus !== BYE) return unwoundClean(matchUp, NONE) ? { matchUp } : undefined;
  return matchUp.sides?.some((side) => side.bye && side.drawPosition !== drawPosition) ? { matchUp } : undefined;
}

/** the exit that waited in the matchUp, which awarded the position when it arrived from `feederId` */
function awardedLevel(
  view: OutcomeView,
  matchUp: HydratedMatchUp,
  drawPosition: number,
  feederId: string,
): Level | undefined {
  const winningSide = matchUp.winningSide as 1 | 2;
  const opposite = matchUp.sides?.find((side) => side.sideNumber === 3 - winningSide);
  const { [winningSide]: arrival, [(3 - winningSide) as 1 | 2]: exit } = matchUp.sideExitProvenance ?? {};
  if (sideOf(matchUp, drawPosition) !== winningSide || opposite?.bye) return undefined;
  if (!exit || carriedExitStatus(exit) !== matchUp.matchUpStatus) return undefined;
  // the arrival's own record names the feeder that sent them, and no exit they carried in
  if (arrival && (arrival.sourceMatchUpId !== feederId || (arrival.matchUpStatus && arrival.matchUpStatus !== BYE)))
    return undefined;
  if (matchUp.loserMatchUpId && !sendsNobodyWaiting(view, matchUp, opposite, exit)) return undefined;
  const key = view.retainedReceiptKey?.(matchUp, 3 - winningSide);
  return key ? { matchUp, waiting: { [key]: exit }, carrier: !!opposite?.participantId } : undefined;
}

/**
 * Whether the exit, waiting again, still sends nobody over the matchUp's loser link, so that the BYE there stands: a
 * double exit that feeds the matchUp directly. One relayed there sends nothing until it is awarded, and a participant
 * who carried theirs goes on only once it is: what the award sent is then withdrawn with it
 * (`withdrawByeSeats`, `withdrawPendingCarrier`), v1's.
 */
function sendsNobodyWaiting(
  view: OutcomeView,
  matchUp: HydratedMatchUp,
  opposite: HydratedSide | undefined,
  exit: SideExitProvenance[number],
): boolean {
  const origin = indexed(view, exit?.sourceMatchUpId);
  return (
    !opposite?.participantId && origin?.winnerMatchUpId === matchUp.matchUpId && isDoubleExit(origin.matchUpStatus)
  );
}

/** the position taken out of each matchUp on its path, nearest first */
export function directedPathOps({ drawPosition, levels }: DirectedPath): OutcomeOp[] {
  return levels.flatMap(({ matchUp, waiting }): OutcomeOp[] => [
    {
      op: 'setMatchUpDrawPositions',
      matchUpId: matchUp.matchUpId,
      drawPositions: positionsOf(matchUp).filter((position) => position !== drawPosition),
      removedDrawPosition: drawPosition,
      ...(waiting ? { withdrawsPendingAward: true as const } : {}),
    },
    ...(waiting ? [{ op: 'setSideExitProvenance' as const, matchUpId: matchUp.matchUpId, provenance: waiting }] : []),
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUp.matchUpId },
  ]);
}

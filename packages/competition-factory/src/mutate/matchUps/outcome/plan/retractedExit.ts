import { indexed, positionsOf, scoreless, seatKey, sideOf } from './planShared';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { isDoubleExit, isExit } from '@Validators/isExit';
import { holdsReasons } from '../reasons';

// constants and types
import { LOSER, WINNER } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { OutcomeView, WinnerLoserSeat } from '../types';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { ProducedTarget } from './producedTarget';
import type { Rederived } from './unwindSeats';

/**
 * Retraction can follow either branch through several structures. The walk uses stored
 * edges as its stopping condition, so a partial map can make a semifinal look like a final.
 * Require the round feeds and the facts that distinguish a pending carry from an open seat.
 */
export function completeRetractionDraw(draw?: DrawDefinition): boolean {
  if (!draw?.structures?.length || (draw.structures.length > 1 && !draw.links?.length)) return false;
  return draw.structures.every((structure) => {
    const matches = matchUpsOf(structure);
    if (!matches?.length) return false;
    const last = matches.reduce((round, match) => Math.max(round, match.roundNumber ?? 0), 0);
    const outgoing = draw.links?.filter((link) => link.source?.structureId === structure.structureId) ?? [];
    return matches.every((match) => {
      const { roundNumber, matchUpStatus, winnerMatchUpId, loserMatchUpId } = match;
      if (!roundNumber || !matchUpStatus || (roundNumber < last && !winnerMatchUpId)) return false;
      if (isExit(matchUpStatus) && !match.winningSide && !Object.keys(match.sideExitProvenance ?? {}).length)
        return false;
      return outgoing.every((link) => {
        if (link.source.roundNumber !== roundNumber) return true;
        if (link.linkType === LOSER) return !!loserMatchUpId;
        return link.linkType !== WINNER || !!winnerMatchUpId;
      });
    });
  });
}

/** The winner and loser links meet in the Decider. The loser seat's own withdrawal opens it. */
export function deciderLosesBye(view: OutcomeView, source: HydratedMatchUp, target?: HydratedMatchUp): boolean {
  if (!target || source.structureId === target.structureId || target.matchUpId !== source.loserMatchUpId) return false;
  if (target.winnerMatchUpId || target.loserMatchUpId || target.matchUpStatus !== BYE || target.winningSide)
    return false;
  if (!scoreless(target) || holdsReasons(target) || Object.keys(target.sideExitProvenance ?? {}).length) return false;
  const seat = view.targets.unwindLoserSeats?.find((level) => level.matchUpId === source.matchUpId)?.loserSeat;
  return (
    !!seat?.seat?.byeFromPropagation &&
    seat.matchUpId === target.matchUpId &&
    target.sides?.filter((side) => side.bye).length === 1
  );
}

/** An occupant already stood opposite the exit when it was produced. Only the producer has a receipt. */
export function awardedToOccupant(
  source: HydratedMatchUp,
  { entry, awardedSide, fedSide, matchUpStatus }: ProducedTarget,
): boolean {
  if (entry.winningSide !== awardedSide || positionsOf(entry).length !== 1 || entry.loserMatchUpId) return false;
  if (!scoreless(entry) || holdsReasons(entry) || Object.keys(entry.sideExitProvenance ?? {}).length !== 1)
    return false;
  const origin = entry.sideExitProvenance?.[fedSide];
  return (
    origin?.sourceMatchUpId === source.matchUpId &&
    carriedExitStatus(origin) === matchUpStatus &&
    !!entry.sides?.some((side) => side.sideNumber === awardedSide && side.participantId && side.drawPosition)
  );
}

/** The loser link of a double exit also carries an exit when propagation of BYEs is off.
 * Keep the other carry only when no deeper withdrawal can reach this same structure.
 */
export function retainedLoserExit(
  view: OutcomeView,
  start: HydratedMatchUp,
  seat: WinnerLoserSeat,
  sourceId?: string,
): Rederived | undefined {
  if (!sourceId || !isDoubleExit(start.matchUpStatus) || start.winningSide || !scoreless(start) || holdsReasons(start))
    return undefined;
  if (view.targets.unwindLoserSeats?.slice(1).some((level) => level.loserSeat?.structureId === start.structureId))
    return undefined;
  const side = sideOf(start, seat.drawPosition);
  if (!side || start.sides?.some((s) => s.bye || s.qualifier || (s.sideNumber === side && s.participantId)))
    return undefined;
  const own = start.sideExitProvenance?.[side];
  if (own?.sourceMatchUpId !== sourceId || !carriedExitStatus(own)) return undefined;
  const opposite = 3 - side;
  const kept = start.sideExitProvenance?.[opposite];
  const status = carriedExitStatus(kept);
  const key = view.retainedReceiptKey?.(start, opposite);
  if (!key || !status || !kept?.sourceMatchUpId || kept.sourceMatchUpId === sourceId) return undefined;
  const foreign = indexed(view, kept.sourceMatchUpId);
  if (!foreign || foreign.loserMatchUpId !== start.matchUpId || foreign.matchUpStatus !== kept.previousMatchUpStatus)
    return undefined;
  return { matchUpStatus: status, provenance: { [key]: kept } };
}

/** A dissolved loser convergence can have produced an exit down either link. Only the awardee's arrival can accompany it. */
export function producedByLoserExit(matchUp: HydratedMatchUp, sourceId: string): boolean {
  if (matchUp.matchUpStatus === BYE || holdsReasons(matchUp) || !scoreless(matchUp)) return false;
  const entries = Object.values(matchUp.sideExitProvenance ?? {});
  return (
    entries.some((e) => e.sourceMatchUpId === sourceId && carriedExitStatus(e) === matchUp.matchUpStatus) &&
    entries.every((e) => e.sourceMatchUpId === sourceId || !e.matchUpStatus)
  );
}

/** A feed position with only its own BYE stands as the walk passes through it. */
export function standingFeedBye(matchUp: HydratedMatchUp, withdrawn: Set<string>): boolean {
  if (matchUp.matchUpStatus !== BYE || matchUp.winningSide || matchUp.loserMatchUpId || !matchUp.feedRound)
    return false;
  if (!scoreless(matchUp) || holdsReasons(matchUp) || Object.keys(matchUp.sideExitProvenance ?? {}).length)
    return false;
  return (
    positionsOf(matchUp).length === 1 &&
    !!matchUp.sides?.some(
      (side) =>
        side.bye && !withdrawn.has(seatKey({ structureId: matchUp.structureId, drawPosition: side.drawPosition })),
    )
  );
}

import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { indexed, positionsOf, scoreless, seatKey, sideOf } from './planShared';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { getNextRoundMatchUp } from '@Query/matchUps/getNextRoundMatchUp';
import { buildTargetIndex } from '@Query/matchUp/targetIndex';
import { isDoubleExit, isExit } from '@Validators/isExit';
import { loserSeatOf, unwindLoserSeats } from '../view';
import { holdsReasons } from '../reasons';

// constants and types
import type { DrawDefinition, DrawLink, MatchUp, Structure } from '@Types/tournamentTypes';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { LOSER, WINNER } from '@Constants/drawDefinitionConstants';
import type { OutcomeView, WinnerLoserSeat } from '../types';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { ProducedTarget } from './producedTarget';
import type { Rederived } from './unwindSeats';

type MissingFeed = { gap?: HydratedMatchUp; lostFeed?: string };

function readRetractionFeeds(match: MatchUp, outgoing: DrawLink[], missing: MissingFeed): boolean {
  const { roundNumber, matchUpStatus, winnerMatchUpId, loserMatchUpId } = match;
  if (!matchUpStatus) return false;
  if (isExit(matchUpStatus) && !match.winningSide && !Object.keys(match.sideExitProvenance ?? {}).length) return false;
  for (const link of outgoing) {
    if (link.source.roundNumber !== roundNumber) continue;
    if (link.linkType === LOSER && !loserMatchUpId) {
      if (missing.gap || missing.lostFeed || !match.roundPosition) return false;
      missing.lostFeed = match.matchUpId;
    }
    if (link.linkType === WINNER && !winnerMatchUpId) return false;
  }
  return true;
}

/** A missing local winner feed is recoverable only at the end of the known path. */
function retractionGap(
  view: OutcomeView,
  source: HydratedMatchUp,
  structures: Structure[],
  links?: DrawLink[],
): MissingFeed | undefined {
  const missing: MissingFeed = {};
  const lastLevel = view.targets.unwindLoserSeats?.at(-1)?.matchUpId;
  for (const structure of structures) {
    const matches = matchUpsOf(structure);
    if (!matches?.length) return undefined;
    const last = matches.reduce((round, match) => Math.max(round, match.roundNumber ?? 0), 0);
    const outgoing = links?.filter((link) => link.source?.structureId === structure.structureId) ?? [];
    for (const match of matches) {
      if (!match.roundNumber || !readRetractionFeeds(match, outgoing, missing)) return undefined;
      if (match.roundNumber < last && !match.winnerMatchUpId) {
        // A pending match has sent nobody on. Its own outgoing edge
        // is unnecessary when taking back a player or award it holds.
        if (match.matchUpStatus === TO_BE_PLAYED && !match.winningSide && missing.lostFeed) continue;
        if (
          missing.gap ||
          missing.lostFeed ||
          match.matchUpId !== lastLevel ||
          structure.structureId !== source.structureId ||
          match.matchUpId === source.matchUpId
        )
          return undefined;
        const gap = indexed(view, match.matchUpId);
        if (!gap?.roundNumber || !gap.roundPosition) return undefined;
        missing.gap = gap;
      }
    }
  }
  return missing;
}

type Retraction = { view: OutcomeView; inferredBye?: WinnerLoserSeat };

/**
 * The clear programs can follow either branch through several structures. A missing
 * winner ID need not mean a final, and a missing loser ID can hide a propagated BYE.
 * Infer at most one feed in the plan. Never publish an edge repair.
 */
export function retractionView(
  view: OutcomeView,
  source: HydratedMatchUp,
  drawDefinition?: DrawDefinition,
): Retraction | undefined {
  const index = view.inContextDrawMatchUps;
  if (!index || !drawDefinition?.structures?.length) return undefined;
  const { structures, links } = drawDefinition;
  if (structures.length > 1 && !links?.length) return undefined;
  const missing = retractionGap(view, source, structures, links);
  if (!missing) return undefined;
  const { gap, lostFeed } = missing;
  if (lostFeed) return propagatedFeedView(view, drawDefinition, lostFeed);
  if (!gap) return { view };
  if (!view.draw.storesEdges) return undefined;
  const structureMatchUps = index.filter((match) => match.structureId === source.structureId && !match.matchUpTieId);
  const { matchUp: next } = getNextRoundMatchUp({ structureMatchUps, matchUp: gap });
  if (!next?.matchUpId || !next.roundPosition) return undefined;
  const ambiguous = structureMatchUps.some(
    (match) => match !== next && match.roundNumber === next.roundNumber && match.roundPosition === next.roundPosition,
  );
  if (ambiguous) return undefined;
  const gapId = gap.matchUpId;
  const inContextDrawMatchUps = index.map((m) =>
    m.matchUpId === gapId ? { ...m, winnerMatchUpId: next.matchUpId } : m,
  );
  const draw = { drawDefinition, inContextDrawMatchUps, targetIndex: buildTargetIndex(inContextDrawMatchUps) };
  const seats = unwindLoserSeats(draw, { matchUpStatus: TO_BE_PLAYED }, source);
  return { view: { ...view, inContextDrawMatchUps, targets: { ...view.targets, unwindLoserSeats: seats } } };
}

/**
 * Read the seat from the round link, without inventing a stored edge. The award check
 * still needs the original feeder and its stored IDs. Only the path itself or its
 * immediate loser branch may withdraw this BYE.
 */
function propagatedFeedView(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  matchUpId: string,
): Retraction | undefined {
  const { inContextDrawMatchUps, targets } = view;
  const levels = targets.unwindLoserSeats;
  if (!view.draw.storesEdges || !levels || !inContextDrawMatchUps) return undefined;
  const affected = levels.filter((level) => level.matchUpId === matchUpId || level.loserSeat?.matchUpId === matchUpId);
  if (affected.length !== 1) return undefined;

  const seat = loserSeatOf({ drawDefinition, inContextDrawMatchUps }, matchUpId);
  if (!seat?.seat?.byeFromPropagation || !seat.seat.bye || seat.matchUpStatus !== BYE) return undefined;
  const structure = drawDefinition.structures?.find((s) => s.structureId === seat.structureId);
  const assignments = positionAssignmentsOf(structure)?.filter((a) => a.drawPosition === seat.drawPosition);
  if (assignments?.length !== 1 || assignments[0].qualifier || assignments[0].participantId) return undefined;

  const [level] = affected;
  const loserSeat = level.matchUpId === matchUpId ? seat : level.loserSeat && { ...level.loserSeat, beyond: seat };
  if (!loserSeat) return undefined;
  const unwindLoserSeats = levels.map((entry) => (entry === level ? { ...entry, loserSeat } : entry));
  return { view: { ...view, targets: { ...targets, unwindLoserSeats } }, inferredBye: seat };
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

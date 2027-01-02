import { buildSideExitProvenance, buildCarriedExitProvenance } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { findOwedCarry } from '@Mutate/matchUps/matchUpStatus/owedCarry';
import { getHeldExit, isHolderBesideBye, strandsItsExit } from '@Mutate/drawDefinitions/positionGovernor/heldExitWork';
import { callStatusReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { recordedExitReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { carriedExitStatus, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { directLoserSeat, keyDirectLoserReceipt } from '@Query/matchUps/exitReceiptSides';
import { linkedArrivalSeat, linkedDepartureSeat, linkedSeatOps } from './linkedWinner';
import { producedExitStatus } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { getDrawPositionWinCount } from '@Query/matchUp/getDrawPositionWinCount';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import {
  directedPath,
  displacedLoss,
  removeClaims,
  supersededLoss,
  unopposedAward,
  withdrawnClaims,
} from './withdrawal';
import { tiebreakPointsWarnings } from '@Scoring/analysis/validateScore';
import { winnerFeedWidth } from '@Helpers/drawTopology/winnerFeedWidth';
import { withPendingCarry, type CarrySource } from './pendingCarry';
import { teamLevelMatchUps } from '@Acquire/teamLevelMatchUps';
import { projectedByeCrossing } from './projectedByeCrossing';
import { notesReason, scheduleReason } from './schedulePlan';
import { earnedByePeer, plannedWinnerReceipt } from './producedTarget';
import { carriedByeReplay } from './carriedByeSeat';
import { arrivedLineUpOps } from './teamPlan';
import { scheduleArrivals } from './scheduleArrivals';
import { isDoubleExit } from '@Validators/isExit';
import { doubleExitKeepsFirstMatchBye, firstMatchBye, reservedFirstMatchBye } from './firstMatchBye';
import { unusedDecider } from '../pendingFinal';
import { arrivalSeed } from './seededArrival';
import { withFirstWin } from './withFirstWin';
import { planDirection } from '../direction';
import {
  awaitsPlacement,
  claimEdges,
  crossStructurePosition,
  earnedPosition,
  claimAssignment,
  exitOriginRelays,
  otherLossStands,
  closedLoss,
  holdsPosition,
  receive,
  winnerClaimEdge,
  type Claim,
  type ClaimDraw,
  type Feed,
  type Receiver,
} from './placementClaims';
import {
  APPLY_VALUES,
  DOUBLE_EXIT,
  SINGLE_EXITS,
  DIRECTED_STATUSES,
  bareResultRequest,
  exitWriteIsV1s,
  submittedExitReason,
  cleanByeHome,
  sideDrawPosition,
  indexed,
  positionsOf,
  changesWinner,
  linkedWinnerPosition,
  deciderSeats,
  onwardAward,
  pendingProducedArrival,
  waitingExitArrival,
  reentersWinner,
  removesDirection,
  producedLoserArrival,
  storedLoserId,
  unstatusedTarget,
  type Onward,
  teamWaits,
  openSource,
} from './planShared';

// constants and types
import type { MatchUpStatusUnion, SideExitProvenance } from '@Types/tournamentTypes';
import { DOUBLES, SINGLES, TEAM } from '@Constants/matchUpTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { WorkingView } from '../overlay';
import type { OutcomeOp } from '../ops';
import type {
  ExitReasonArgs,
  LandingView,
  OutcomeFlags,
  PlanArgs,
  DirectionPlan,
  MatchUpWrite,
  OutcomeView,
  Route,
} from '../types';
import {
  BYE,
  ABANDONED,
  CANCELLED,
  INCOMPLETE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  IN_PROGRESS,
  TO_BE_PLAYED,
  DEAD_RUBBER,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  PLAYOFF,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  FEED_IN_CHAMPIONSHIP_TO_R16,
  DOUBLE_ELIMINATION,
  COMPASS,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  OLYMPIC,
  FIRST_MATCHUP,
  WINNER,
  DRAW,
  QUALIFYING,
  LOSER,
  FEED_IN_CHAMPIONSHIP,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
  SINGLE_ELIMINATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN,
} from '@Constants/drawDefinitionConstants';

/**
 * The builders of the plain shapes: the winner's placement, a swap's relabel, a cleared result's removal, and
 * the plain loser arrival.
 */

/**
 * The winner's position joining the next matchUp, which v1 stores ascending. For a changed winner the old winner's
 * position comes out as the new one goes in, and the matchUp's score with it (v1's `removeSubsequentRoundsParticipant`).
 */
export function winnerPlacementOps(
  view: OutcomeView,
  route: Route | undefined,
  write: MatchUpWrite,
  winner: { matchUpId: string } | undefined,
  admitsWaiting = false,
): OutcomeOp[] {
  const target = view.targets.winner;
  const position = write.winningSide ? view.targets.sideDrawPositions[write.winningSide as 1 | 2] : undefined;
  if (!winner || !position || !target) return [];
  if (target.structureId !== view.targets.source.structureId) return linkedWinnerOps(view, route, write, winner);
  const award = route === 'winner' ? pendingProducedArrival(view, write, admitsWaiting) : undefined;
  if (award) return pendingProducedArrivalOps(view, write, award);
  const waiting = route === 'winner' && admitsWaiting ? waitingExitArrival(view, write) : undefined;
  if (waiting?.side) return waitingExitArrivalOps(waiting);
  const opens = route === 'winner' && (!!waiting || unstatusedTarget(target));
  const replaced = changesWinner(view, route, write)
    ? view.targets.sideDrawPositions[view.existing.winningSide as 1 | 2]
    : undefined;
  const kept = target.drawPositions.filter((candidate) => candidate !== replaced);
  const drawPositions = [...new Set([...kept, position])].sort((a, b) => a - b);
  return [
    {
      op: 'setMatchUpDrawPositions',
      matchUpId: winner.matchUpId,
      drawPositions,
      ...(replaced ? { removedDrawPosition: replaced, placedDrawPosition: position } : {}),
      ...(waiting && { placementOrigin: waiting.placementOrigin }),
      ...(opens && !replaced ? { opensToBePlayed: true as const } : {}),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: winner.matchUpId },
  ];
}

/** BATCH 1 (A1): the winner's own position in the structure across the link joins the matchUp there */
function linkedWinnerOps(
  view: OutcomeView,
  route: Route | undefined,
  write: MatchUpWrite,
  winner: { matchUpId: string },
): OutcomeOp[] {
  if (route !== 'winner') return [];
  const seat = linkedArrivalSeat(view, write);
  if (seat) return linkedSeatOps(seat, false);
  const position = linkedWinnerPosition(view, write);
  if (!position || !view.targets.winner) return [];
  const drawPositions = [...new Set([...view.targets.winner.drawPositions, position])].sort((a, b) => a - b);
  return [
    { op: 'setMatchUpDrawPositions', matchUpId: winner.matchUpId, drawPositions },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: winner.matchUpId },
  ];
}

/**
 * A swap's relabel in later rounds of its structure, each matchUp stamped: written before the result, as v1 announces
 * the path (`exchangePathPositions`) and then the score
 */
export function swapOps(view: OutcomeView, route: Route | undefined): OutcomeOp[] {
  const swap = view.targets.swap;
  const structureId = view.targets.source.structureId;
  if (route !== 'swap' || !swap || !structureId) return [];
  return [
    ...swap.pathMatchUpIds.flatMap((matchUpId): OutcomeOp[] => [
      { op: 'exchangeDrawPositions', matchUpId, structureId, positionA: swap.positionA, positionB: swap.positionB },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    ]),
    ...(swap.relabels ?? []).map((relabel): OutcomeOp => ({ op: 'relabelPosition', ...relabel })),
  ];
}

// An origin records how this position arrived. A new source label
// refreshes the origin, never a carried exit from a different result.
export function refreshedArrivalOps(args: ExitReasonArgs): OutcomeOp[] | undefined {
  if (args.route !== APPLY_VALUES && args.route !== 'swap') return [];
  return refreshWinnerReceipts(args);
}

export function refreshWinnerReceipts(args: ExitReasonArgs): OutcomeOp[] | undefined {
  const { view, request, write, route, drawDefinition } = args;
  if (!write?.matchUpStatus || !request.matchUpId) return [];
  if (!SINGLE_EXITS.has(write.matchUpStatus) && !SINGLE_EXITS.has(view.existing.matchUpStatus)) return [];
  const arrivals = (view.inContextDrawMatchUps ?? []).filter((matchUp) =>
    Object.values(matchUp.sideExitProvenance ?? {}).some(
      (entry) =>
        entry?.sourceMatchUpId === request.matchUpId &&
        !carriedExitStatus(entry) &&
        !!entry.previousMatchUpStatus &&
        entry.previousMatchUpStatus !== write.matchUpStatus,
    ),
  );
  if (!arrivals.length) return [];
  const structureId = view.targets.source.structureId;
  const structure = drawDefinition?.structures?.find((candidate) => candidate.structureId === structureId);
  if (
    (view.isTeam && !view.repeatedCarry?.corrected && view.existing.matchUpStatus !== COMPLETED) ||
    view.line ||
    !structure ||
    structuresOf(structure)?.length ||
    arrivals.some((matchUp) => matchUp.structureId !== structureId || matchUp.matchUpStatus === BYE)
  )
    return undefined;
  const arrivalIds = new Set(arrivals.map((matchUp) => matchUp.matchUpId));
  const stored = (matchUpsOf(structure) ?? []).filter((matchUp) => arrivalIds.has(matchUp.matchUpId));
  if (stored.length !== arrivals.length) return undefined;
  const ops: OutcomeOp[] = [];
  for (const matchUp of stored) {
    const provenance: SideExitProvenance = {};
    for (const [key, entry] of Object.entries(matchUp.sideExitProvenance ?? {})) {
      if (
        entry?.sourceMatchUpId === request.matchUpId &&
        !carriedExitStatus(entry) &&
        entry.previousMatchUpStatus &&
        entry.previousMatchUpStatus !== write.matchUpStatus
      )
        provenance[key] = { ...entry, previousMatchUpStatus: write.matchUpStatus };
    }
    if (
      !Object.keys(provenance).length ||
      matchUp.matchUpStatus === BYE ||
      Object.values(matchUp.sideExitProvenance ?? {}).some(
        (entry) =>
          entry.sourceMatchUpId === request.matchUpId &&
          !carriedExitStatus(entry) &&
          entry.previousMatchUpStatus !== view.existing.matchUpStatus,
      )
    )
      return undefined;
    ops.push(
      {
        op: 'mergeSideExitProvenance',
        matchUpId: matchUp.matchUpId,
        provenance,
        announcedAs: route === 'swap' ? 'refreshArrivalsFrom' : 'refreshArrivals',
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUp.matchUpId },
      { op: 'stampUpdatedAt', entity: 'structure', id: structure.structureId },
    );
  }
  return ops;
}

/** the direction whose placements are written: none for a re-entered winner, who stands where the first entry put them */
export function placedDirection(
  view: OutcomeView,
  route: Route | undefined,
  write: MatchUpWrite,
  direction?: DirectionPlan,
): DirectionPlan | undefined {
  return reentersWinner(view, route, write) || route === 'swap' || route === APPLY_VALUES ? undefined : direction;
}

/**
 * A cleared result's winner taken back out of the next matchUp, whose positions v1's writer then normalises, and its
 * loser out of the seat a link placed them on. Not a changed winner's: its winner's position is replaced in the one write
 * that places the new winner (`winnerPlacementOps`), and its loser is taken back first (`replacedLoserOps`).
 */
/**
 * A changed winner's old loser, taken back out of the seat the link placed them on before anything else is written: v1
 * removes the old direction (`removeDirectedParticipants`) before it writes the new result and directs it, so the old
 * loser's matchUp is announced first and the result and the new placements after it
 */
export function replacedLoserOps(
  view: OutcomeView,
  route: Route | undefined,
  write: MatchUpWrite,
  carry?: CarrySource,
): OutcomeOp[] {
  return changesWinner(view, route, write) ? withPendingCarry(view, carry, () => removedLoserOps(view)) : [];
}

export function removedOps(
  view: OutcomeView,
  route: Route | undefined,
  write: MatchUpWrite,
  carry?: CarrySource,
): OutcomeOp[] {
  if (changesWinner(view, route, write) || !removesDirection(view, route, write)) return [];
  // A cleared final (no winner matchUp) takes back its loser's fed seat alone (C17, decision 5 of the refactor status):
  // `removalOps` emits no winner leg for it. The guard that returned nothing here until then left the fed seat
  // occupied, which is what the settle check abstained on.
  return withPendingCarry(view, carry, () => removalOps(view, carry?.matchUpId));
}

/**
 * the removal of the stored result's direction, whatever the route: the winner's position out of the next
 * matchUp, if there is one, then the loser's seat. The two reasons in front of it (`removalReason` on a cleared result,
 * `resultRemovalReason` on a result turned double exit) stay apart; this is only what they both take back. A final's
 * loser leg alone is emitted on both routes (the cleared route since C17).
 */
export function removalOps(view: OutcomeView, sourceMatchUpId?: string): OutcomeOp[] {
  const { targets, existing } = view;
  const seat = targets.winnerLink && linkedDepartureSeat(view);
  if (seat) return [...linkedSeatOps(seat, true), ...removedLoserOps(view)];
  const path = directedPath(view, sourceMatchUpId);
  if (path) return [...path.ops, ...removedLoserOps(view)];
  const position = targets.sideDrawPositions[existing.winningSide as 1 | 2];
  const winner: OutcomeOp[] =
    position && targets.winner && targets.winnerMatchUpId
      ? [
          {
            op: 'setMatchUpDrawPositions',
            matchUpId: targets.winnerMatchUpId,
            drawPositions: targets.winner.drawPositions.filter((candidate) => candidate !== position),
            removedDrawPosition: position,
          },
          { op: 'stampUpdatedAt', entity: 'matchUp', id: targets.winnerMatchUpId },
        ]
      : [];
  return [...winner, ...removedLoserOps(view)];
}

/** the loser's seat across the link emptied: v1's `removeDirectedLoser` */
export function removedLoserOps(view: OutcomeView): OutcomeOp[] {
  const { loserMatchUpId, loserStructureId, loserTargetDrawPosition, loserTargetSeat } = view.targets;
  const participantId = storedLoserId(view);
  if (!loserMatchUpId || !loserStructureId || !loserTargetDrawPosition || !participantId) return [];
  // kept out of a FIRST_MATCHUP feed, they hold no seat there, and the BYE reserved in their place stands
  if (loserTargetSeat?.participantId !== participantId) return [];
  return [{ op: 'clearPosition', structureId: loserStructureId, drawPosition: loserTargetDrawPosition, participantId }];
}

/** a plain loser arrival: the loser on the seat the link feeds */
export function arrivalOps(view: OutcomeView, loser?: DirectionPlan['loser']): OutcomeOp[] {
  const { loserStructureId, loserTargetDrawPosition } = view.targets;
  const seed = loser?.arrives && arrivalSeed(view, loser);
  return loser?.arrives && loserStructureId && loserTargetDrawPosition
    ? [
        {
          op: 'assignPosition',
          announcesAssignments: false,
          structureId: loserStructureId,
          drawPosition: loserTargetDrawPosition,
          participantId: loser.participantId,
          ...(seed && { seed }),
        },
      ]
    : [];
}

/** The structure assignment is announced only after the participant's nested arrivals have returned. */
export const arrivalReturnOps = (arrival: OutcomeOp[]): OutcomeOp[] =>
  arrival.flatMap((op) =>
    op.op === 'assignPosition'
      ? [
          {
            op: 'announcePositionAssignments',
            structureId: op.structureId,
            ...(op.seed && { announcesSeed: true as const }),
          },
        ]
      : [],
  );

/** C19: applyPositionToMatchUp's award, source origin, placement and advanceIntoWinnerMatchUp. */
function pendingProducedArrivalOps(
  view: OutcomeView,
  write: MatchUpWrite,
  pending: NonNullable<ReturnType<typeof pendingProducedArrival>>,
): OutcomeOp[] {
  const { entry, drawPosition, onward } = pending;
  if ('throughBye' in pending) {
    const receipt = pairedWinnerReceipt(view, pending.throughBye, entry, pending.side);
    return [
      {
        op: 'setMatchUpDrawPositions',
        matchUpId: entry.matchUpId,
        drawPositions: [...positionsOf(entry), drawPosition].sort((a, b) => a - b),
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: entry.matchUpId },
      ...onwardOps(onward, receipt),
    ];
  }
  const { matchUpStatus, side, sourceMatchUpId } = pending;
  const built = buildSideExitProvenance({
    sourceMatchUpStatus: write.matchUpStatus,
    sourceMatchUpId,
    sourceSideNumber: side,
  });
  const provenance = plannedWinnerReceipt(view, built, entry, indexed(view, sourceMatchUpId), side);
  // At an open source the second award has two winner edges even
  // when no loser crossed the link. Other calls keep the dual's own receipts.
  const unusedTeamLink =
    view.teamsAsPlayers &&
    view.targets.loserMatchUpId &&
    (write.winningSide === 1 || write.winningSide === 2) &&
    view.targets.sideParticipantIds[write.winningSide] &&
    !view.targets.sideParticipantIds[write.winningSide === 1 ? 2 : 1];
  const final =
    onward?.award &&
    (!onward.beyond || pending.earned) &&
    (openSource(view) || (!view.isTeam && !unusedTeamLink)) &&
    indexed(view, onward.matchUpId);
  const arrival = final && onward?.award ? pairedWinnerReceipt(view, final, entry, onward.award.side) : undefined;
  return [
    {
      op: 'setMatchUpResult',
      matchUpId: entry.matchUpId,
      matchUpStatus,
      winningSide: side,
      announcedAs: 'assignMatchUpDrawPosition',
    },
    ...(provenance ? [{ op: 'mergeSideExitProvenance' as const, matchUpId: entry.matchUpId, provenance }] : []),
    { op: 'setMatchUpDrawPositions', matchUpId: entry.matchUpId, drawPositions: [drawPosition] },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: entry.matchUpId },
    ...onwardOps(onward, arrival),
  ];
}

/**
 * An awarded position sent on (`Onward`): where the next matchUp holds another pending exit it is awarded that too,
 * announced as the assignment; the position joins the matchUp, and goes on into the matchUp beyond where there is one
 */
function onwardOps(onward?: Onward, arrival?: SideExitProvenance): OutcomeOp[] {
  if (!onward) return [];
  const { matchUpId, drawPositions, award, beyond } = onward;
  return [
    ...(award
      ? [
          {
            op: 'setMatchUpResult' as const,
            matchUpId,
            matchUpStatus: award.matchUpStatus,
            winningSide: award.side,
            announcedAs: 'assignMatchUpDrawPosition' as const,
            awardsStandingExit: true as const,
          },
        ]
      : []),
    ...(arrival ? [{ op: 'mergeSideExitProvenance' as const, matchUpId, provenance: arrival }] : []),
    { op: 'setMatchUpDrawPositions', matchUpId, drawPositions },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    ...(beyond
      ? ([
          { op: 'setMatchUpDrawPositions', matchUpId: beyond.matchUpId, drawPositions: beyond.drawPositions },
          { op: 'stampUpdatedAt', entity: 'matchUp', id: beyond.matchUpId },
        ] as OutcomeOp[])
      : []),
  ];
}

/** `waitingExitArrival`'s award, announced as the assignment, and the position sent on */
function waitingExitArrivalOps({
  entry,
  matchUpStatus,
  side,
  drawPositions,
  onward,
}: NonNullable<ReturnType<typeof waitingExitArrival>>): OutcomeOp[] {
  return [
    {
      op: 'setMatchUpResult',
      matchUpId: entry.matchUpId,
      matchUpStatus,
      winningSide: side,
      announcedAs: 'assignMatchUpDrawPosition',
      awardsStandingExit: true,
    },
    { op: 'setMatchUpDrawPositions', matchUpId: entry.matchUpId, drawPositions },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: entry.matchUpId },
    ...(onward
      ? ([
          { op: 'setMatchUpDrawPositions', matchUpId: onward.matchUpId, drawPositions: onward.drawPositions },
          { op: 'stampUpdatedAt', entity: 'matchUp', id: onward.matchUpId },
        ] as OutcomeOp[])
      : []),
  ];
}

/**
 * `waitingLoser`'s crossing: the loser assigned the seat. The matchUp they land in is left as it was, so it is neither
 * stamped nor announced.
 */
export function waitingLoserOps(
  view: OutcomeView,
  route: Route | undefined,
  write: MatchUpWrite,
  winner?: DirectionPlan['winner'],
  admitsWaiting = false,
): OutcomeOp[] {
  const target = view.targets.winner;
  if (!winner || !target || route !== 'winner' || !admitsWaiting) return [];
  if (target.structureId !== view.targets.source.structureId || pendingProducedArrival(view, write, true)) return [];
  const loser = waitingExitArrival(view, write)?.loser;
  if (!loser) return [];
  const { structureId, drawPosition, participantId } = loser;
  return [{ op: 'assignPosition', structureId, drawPosition, participantId }];
}

/** C29: `producedLoserArrival`'s award, announced as the assignment, and the position sent on (C19's ops, the loser's) */
export function producedLoserArrivalOps(view: OutcomeView, loser?: DirectionPlan['loser']): OutcomeOp[] {
  const award = producedLoserArrival(view, loser);
  if (!award) return [];
  const { entry, matchUpStatus, side, drawPosition, onward, standing } = award;
  return [
    {
      op: 'setMatchUpResult',
      matchUpId: entry.matchUpId,
      matchUpStatus,
      winningSide: side,
      announcedAs: 'assignMatchUpDrawPosition',
      awardsStandingExit: true,
    },
    { op: 'setMatchUpDrawPositions', matchUpId: entry.matchUpId, drawPositions: standing ?? [drawPosition] },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: entry.matchUpId },
    ...onwardOps(onward),
  ];
}

/** BATCH 1 (A2): the final's winner and loser assigned their Decider seats (`deciderSeats`) */
function deciderArrivalOps(view: OutcomeView, write: MatchUpWrite, direction?: DirectionPlan): OutcomeOp[] {
  const seats = deciderSeats(view, write, direction);
  if (!seats || !direction?.loser) return [];
  const { structureId, drawPosition, participantId } = seats.winner;
  const assign = (position: number, id: string): OutcomeOp => ({
    op: 'assignPosition',
    announcesAssignments: false,
    structureId,
    drawPosition: position,
    participantId: id,
  });
  return [assign(drawPosition, participantId), assign(seats.loserDrawPosition, direction.loser.participantId)];
}

/**
 * BATCH 1 (A2): a Decider that is not needed is written a DEAD_RUBBER by v1's settle pass (`reconcileDecider`), after
 * everything the call directs. One that is needed stands to be played, as the arrivals found it.
 */
export function deciderSettleOps(
  view: OutcomeView,
  route: Route | undefined,
  write: MatchUpWrite,
  direction?: DirectionPlan,
): OutcomeOp[] {
  // A changed final exchanges the two seats in place. The losing
  // finalist's prior losses decide whether a new match is needed.
  const swap = route === 'swap' && !view.isTeam && !view.line && view.targets.swap?.relabels;
  if (!swap && route !== 'winner') return [];
  const decider = swap ? direction?.decider : deciderSeats(view, write, direction)?.decider;
  if (!decider || decider.matchUpStatus === view.targets.winner?.matchUpStatus) return [];
  const { matchUpId, matchUpStatus } = decider;
  return [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      // v1 clears through the `toBePlayed` fixture (`removeScore`): its own keys, in its order, and its objects
      resetsScore: true,
      removesWinningSide: true,
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
}

// A fresh Decider has no score to reset. Even when its status stays
// TO_BE_PLAYED it receives both players and can hold legacy result keys.
function freshDeciderOps(view: OutcomeView, write: MatchUpWrite, direction: DirectionPlan) {
  const settle = deciderSettleOps(view, 'winner', write, direction);
  for (const op of settle) if (op.op === 'setMatchUpResult') delete op.resetsScore;
  const seats = deciderArrivalOps(view, write, direction);
  const first = seats[0];
  if (!settle.length && first?.op === 'assignPosition') first.matchUpId = direction.decider?.matchUpId;
  return [...seats, ...settle];
}

/** the loser's plain arrival (`arrivalOps`), or a final's two arrivals in its Decider (`deciderArrivalOps`) */
export function linkedArrivalOps(
  view: OutcomeView,
  route: Route | undefined,
  write: MatchUpWrite,
  direction: DirectionPlan | undefined,
  loser: DirectionPlan['loser'],
): OutcomeOp[] {
  const decider = route === 'winner' ? deciderArrivalOps(view, write, direction) : [];
  return decider.length ? decider : arrivalOps(view, loser);
}

/** BATCH 1 (A1): a winner placed across a winner link stamps the structure they land in, as v1 announces it */
export function linkedWinnerStamp(view: OutcomeView, placed: OutcomeOp[]): OutcomeOp[] {
  const id = view.targets.winner?.structureId;
  return placed.length && id && id !== view.targets.source.structureId
    ? [{ op: 'stampUpdatedAt', entity: 'structure', id }]
    : [];
}

type Projection = {
  before?: OutcomeView;
  /** the draw as it stood, where this call enters the same winner again and the result was taken back first */
  corrected?: OutcomeView;
  draw: ClaimDraw;
  view: OutcomeView;
  source: Feed;
  visited: Set<string>;
  arrivals: Map<string, Receiver>;
  assignments: Map<string, Set<number>>;
  withdrawals: OutcomeOp[];
  project: PlanArgs['project'];
  ops: OutcomeOp[];
};

const winnerDraws = new Set<string | undefined>([
  DOUBLE_ELIMINATION,
  COMPASS,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  OLYMPIC,
  FEED_IN_CHAMPIONSHIP,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
  SINGLE_ELIMINATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN,
]);

// These draws admit a completed placement through a standing award.
// The two shortened feed-in draws also route convergences here.
const awardDraws = new Set<string | undefined>([PLAYOFF, FEED_IN_CHAMPIONSHIP_TO_QF, FEED_IN_CHAMPIONSHIP_TO_R16]);

function placementRequest({ view, request }: PlanArgs) {
  // A format submitted with a double exit belongs to the source alone.
  if (
    !view.isTeam &&
    !view.line &&
    isDoubleExit(request.matchUpStatus) &&
    !request.statusReasons?.input.submitted &&
    request.matchUpFormat
  )
    return { ...request, matchUpFormat: undefined };
  return request;
}

/** Nothing decided yet. A dual's score is the tally of its lines, and stands while they are played. */
function undecided(view: OutcomeView) {
  const { matchUpStatus, scoreHasValue } = view.existing;
  if (view.isTeam) return matchUpStatus === TO_BE_PLAYED || matchUpStatus === IN_PROGRESS;
  return matchUpStatus === TO_BE_PLAYED && !scoreHasValue;
}

// A scoreless unfinished match can wait downstream for this first
// result. The arrival still has to resolve each affected seat.
function waitsForFirstResult(view: OutcomeView) {
  const { targets } = view;
  if (view.isTeam || !undecided(view) || targets.loserTargetSeat?.bye) return false;
  const pending = new Set([targets.winnerMatchUpId, targets.loserMatchUpId]);
  for (const id of pending) {
    const match = indexed(view, id);
    if (!match) continue;
    if (match.matchUpStatus === INCOMPLETE || match.matchUpStatus === CANCELLED || match.matchUpStatus === ABANDONED)
      return !match.winningSide && !checkScoreHasValue({ score: match.score });
    if (
      !match.winningSide &&
      match.sideExitProvenance &&
      !isRecordedHere(match) &&
      (targets.loserTargetSeat?.opponentBye || targets.loserTargetSeat?.free) &&
      match.matchUpId === targets.winnerMatchUpId &&
      (match.matchUpStatus === WALKOVER || match.matchUpStatus === DEFAULTED)
    )
      return true;
    if (!match.winningSide || match.sideExitProvenance) {
      pending.add(match.winnerMatchUpId);
      pending.add(match.loserMatchUpId);
    }
  }
  return false;
}

function freshWinner(args: PlanArgs) {
  const { view, request, write, route, direction } = args;
  const { existing, targets } = view;
  const placement =
    awardDraws.has(view.drawType) &&
    (write?.matchUpStatus === COMPLETED || (!!direction?.loser?.converged && view.drawType !== PLAYOFF));
  if (
    route !== 'winner' ||
    !(
      placement ||
      winnerDraws.has(view.drawType) ||
      (!view.isTeam && view.draw.storesEdges && !targets.luckyPreFeed)
    ) ||
    !DIRECTED_STATUSES.has(write?.matchUpStatus)
  )
    return false;
  if (!write || exitWriteIsV1s(request, write)) return false;
  if (view.line || view.group || view.isDeciderMatchUp || view.draw.tallied) return false;
  // a team that waits further on with a line decided has not played on: this winner is the opponent it waits for
  if (view.activeDownstream && !teamWaits(indexed(view, targets.winnerMatchUpId)) && !waitsForFirstResult(view))
    return false;
  const unfinished =
    !view.isTeam &&
    (existing.matchUpStatus === CANCELLED ||
      existing.matchUpStatus === ABANDONED ||
      existing.matchUpStatus === INCOMPLETE);
  if (
    (!undecided(view) &&
      !unfinished &&
      !(existing.matchUpStatus === TO_BE_PLAYED && write.matchUpStatus === WALKOVER) &&
      !(
        !view.isTeam &&
        existing.matchUpStatus === TO_BE_PLAYED &&
        write.matchUpStatus === DEFAULTED &&
        !!write.sets?.length
      )) ||
    existing.winningSide ||
    existing.hasSideExitProvenance ||
    existing.carriedExit
  )
    return false;
  if (targets.carryLevels?.bounded) return false;
  if (
    targets.winnerLink &&
    !direction?.decider &&
    (view.isTeam || !isRecordedHere(indexed(view, targets.winnerMatchUpId)))
  )
    return false;
  // Only the source gets the requested format, notes and times. A
  // replacement can enter here directly on the reopened draw.
  const input = placementRequest(args);
  if (view.isTeam) {
    if (input.matchUpFormat && input.matchUpFormat !== existing.matchUpFormat) return false;
    if (tiebreakPointsWarnings(request.score?.sets, existing.matchUpFormat).length) return false;
  } else if (scheduleReason(args) || notesReason(request)) return false;
  return (
    bareResultRequest({
      ...input,
      score: undefined,
      matchUpFormat: undefined,
      carries: view.isTeam ? input.carries : undefined,
    }) && !request.flags.propagatingExit
  );
}

// Closing a rematch leaves both finalists seated. An entered result
// belongs to that match alone when neither player has a further link.
export function seatedDecider({ view, request, write, drawDefinition, route }: ExitReasonArgs) {
  const { targets, existing, inContextDrawMatchUps } = view;
  if (
    !view.isDeciderMatchUp ||
    (route !== 'winner' && route !== DOUBLE_EXIT) ||
    existing.matchUpStatus !== DEAD_RUBBER ||
    view.isTeam ||
    view.line ||
    existing.hasSideExitProvenance ||
    existing.winningSide ||
    existing.scoreHasValue ||
    targets.winnerMatchUpId ||
    targets.loserMatchUpId ||
    targets.winnerLink ||
    targets.loserLink ||
    !write ||
    write.matchUpStatus !== request.matchUpStatus ||
    !drawDefinition ||
    !inContextDrawMatchUps
  )
    return false;
  const source = indexed(view, request.matchUpId);
  if (!source) return false;
  const draw = { drawDefinition, inContextDrawMatchUps };
  const first = player(draw, view, source, 1);
  const second = player(draw, view, source, 2);
  return !!first && !!second && first.participantId !== second.participantId;
}

function player(draw: ClaimDraw, view: OutcomeView, source: HydratedMatchUp, side: 1 | 2) {
  const position = sideDrawPosition(view, side);
  const participantId = view.targets.sideParticipantIds[side];
  if (!position || !participantId || !holdsPosition(source, participantId, position)) return undefined;
  if (claimAssignment(draw, source, position)?.participantId !== participantId) return undefined;
  return { position, participantId };
}

function loserClaim(status: MatchUpStatusUnion, participantId: string, flags: OutcomeFlags): Claim {
  if (!flags.propagateExitStatus || status === COMPLETED || (status === RETIRED && !flags.propagateRetirementAsExit))
    return { kind: 'entrant', participantId };
  return { kind: 'exit', status: status === DEFAULTED ? DEFAULTED : WALKOVER, participantId };
}

// Both entrants have won a counted match. The next loser seat is a BYE
// even before the match is played. A pending award directs it itself.
function reserveFirstMatch(view: OutcomeView, match: HydratedMatchUp, side: 1 | 2, feeds: Feed[]) {
  const seat = view.targets.reservations?.[side];
  if (!seat || seat.kind === 'none') return true;
  if (seat.kind === 'abstain' || match.winningSide) return false;
  const target = indexed(view, seat.matchUpId);
  if (!target || target.structureId !== seat.structureId || target.matchUpId !== match.loserMatchUpId) return false;
  if (match.matchUpStatus !== WALKOVER && match.matchUpStatus !== DEFAULTED) {
    feeds.push({
      feeder: match,
      match: target,
      linked: true,
      position: seat.drawPosition,
      claim: { kind: 'bye' },
      previous: BYE,
    });
  }
  return true;
}

/** The seat's assignment, looked up only where the match does not already show the seat without a BYE. */
const closedSeat = (draw: ClaimDraw, match: HydratedMatchUp, position: number) =>
  match.sides?.some((side) => side.drawPosition === position && !side.bye)
    ? undefined
    : claimAssignment(draw, match, position);

// A first-match feed owns the reserved seat. Other links take the
// available place beside a structural BYE, if there is one.
function linkedSeat(view: OutcomeView, draw: ClaimDraw, dest: HydratedMatchUp, position: number) {
  if (view.isTeam || (view.targets.loserLink?.linkCondition === FIRST_MATCHUP && dest.roundNumber === 2))
    return position;
  const offered = closedSeat(draw, dest, position);
  if (!offered?.bye || offered.byeFromPropagation || offered.participantId) return position;
  const other = dest.drawPositions?.find((p) => p && p !== position);
  if (!other) return;
  const opposite = claimAssignment(draw, dest, other);
  if (!opposite || opposite.participantId || opposite.qualifier || (opposite.bye && !opposite.byeFromPropagation))
    return;
  return other;
}

/** Compute both directions before preparing a single write. The view has already counted scored wins. */
function firstFeeds(args: PlanArgs, draw: ClaimDraw): Feed[] | undefined {
  const { view, request, direction, write } = args;
  const side = request.winningSide;
  const status = write?.matchUpStatus;
  const source = indexed(view, request.matchUpId);
  if (
    !source ||
    (source.matchUpType !== SINGLES && source.matchUpType !== DOUBLES && !view.isTeam) ||
    !status ||
    (side !== 1 && side !== 2) ||
    write.winningSide !== side
  )
    return undefined;
  const winner = player(draw, view, source, side);
  const loser = player(draw, view, source, side === 1 ? 2 : 1);
  if (!winner || !loser || winner.participantId === loser.participantId) return undefined;
  const edges = winnerClaimEdge(draw, source)?.targetMatchUps;
  const match = edges?.winnerMatchUp;
  if (
    !edges ||
    !match ||
    match.matchUpId !== direction?.winner?.matchUpId ||
    direction.winner.participantId !== winner.participantId
  )
    return undefined;
  const crossed = match.structureId !== source.structureId;
  if (crossed && (view.isTeam || !view.targets.winnerLink || !feedsDecider(match) || !isRecordedHere(match))) return;
  const held = crossed ? crossStructurePosition(draw, source, match, winner.participantId) : winner.position;
  if (!held) return;
  const feeds: Feed[] = [
    {
      feeder: source,
      match,
      position: held,
      claim: { kind: 'entrant', participantId: winner.participantId },
      previous: status,
    },
  ];
  if (!reserveFirstMatch(view, match, side, feeds)) return undefined;
  const dest = edges.loserMatchUp;
  const entrant = direction.loser;
  if (!dest && !entrant && !view.targets.loserMatchUpId && !source.loserMatchUpId) return feeds;
  const position = edges.loserTargetDrawPosition;
  if (
    !dest ||
    dest.matchUpId !== entrant?.matchUpId ||
    dest.matchUpId !== source.loserMatchUpId ||
    dest.structureId === source.structureId ||
    !position ||
    position !== view.targets.loserTargetDrawPosition ||
    entrant.carriedPast ||
    entrant.withdrawn ||
    entrant.retainedCarry ||
    entrant.participantId !== loser.participantId
  )
    return undefined;
  if (!entrant.arrives && !entrant.bye) return undefined;
  const seat = linkedSeat(view, draw, dest, position);
  if (!seat) return feeds;
  if (seat !== position && !entrant.arrives) return;
  const claim: Claim = entrant.arrives ? loserClaim(status, loser.participantId, request.flags) : { kind: 'bye' };
  if ((entrant.converged || (!view.isTeam && dest.matchUpStatus === BYE)) && claim.kind === 'exit')
    claim.reason = submittedExitReason(request, write);
  const feed: Feed = { feeder: source, match: dest, linked: true, position: seat, claim, previous: status };
  if (
    !view.isTeam &&
    entrant.converged &&
    carriesLoser(claim) &&
    !dest.sideExitProvenance &&
    (dest.matchUpStatus === WALKOVER || dest.matchUpStatus === DEFAULTED)
  ) {
    feed.awardWithdrawal = awardWithdrawal(args, dest, entrant.converged);
    if (!feed.awardWithdrawal) return;
  }
  feeds.push(feed);
  return feeds;
}

// The vacant side has not advanced, but the player who lost here can
// already have travelled down the loser link, even through a BYE.
function awardWithdrawal(args: PlanArgs, match: HydratedMatchUp, matchUpStatus: MatchUpStatusUnion) {
  if (!match.loserMatchUpId) return [];
  const { matchUpId } = match;
  const current = args.landing?.([], matchUpId, matchUpStatus);
  if (!current || current.view.activeDownstream) return;
  const request = { flags: args.request.flags, matchUpId, matchUpStatus };
  return withdrawnClaims({ view: current.view, request, drawDefinition: current.working.drawDefinition }, 'loser-only');
}

function projectAssignment(projection: Projection, feed: Feed): boolean {
  const { draw, view, assignments, ops } = projection;
  const { match, claim, position } = feed;
  if (!feed.linked) return true;
  if (!position) return false;
  const { structureId } = match;
  const seat = claimAssignment(draw, match, position);
  if (
    seat
      ? seat.participantId || seat.qualifier || seat.bye || seat.disableLinks
      : view.isTeam || !match.drawPositions?.includes(position)
  )
    return false;
  const placed = assignments.get(structureId) ?? new Set<number>();
  if (placed.has(position)) return false;
  placed.add(position);
  assignments.set(structureId, placed);
  if (claim.kind === 'bye') {
    ops.push({
      op: 'assignBye',
      structureId,
      drawPosition: position,
      byeFromPropagation: true,
      announcesAssignments: false,
    });
  } else if ('participantId' in claim && claim.participantId) {
    const { participantId } = claim;
    const seats = getPositionAssignments({ drawDefinition: draw.drawDefinition, structureId }).positionAssignments;
    if (
      view.targets.seededParticipantIds?.includes(participantId) ||
      seats.some((s) => s.participantId === participantId)
    )
      return false;
    ops.push({ op: 'assignPosition', structureId, drawPosition: position, participantId, announcesAssignments: false });
  }
  return true;
}

// A carried exit can reach the final before or after the opposite
// double exit. Its player returns on their own position in this structure.
function returningLoser({ before }: Projection, feed: Feed) {
  if (!feed.originId || !feedsDecider(feed.match)) return false;
  if (before?.repeatedCarry || (before?.drawType === DOUBLE_ELIMINATION && isDoubleExit(before.existing.matchUpStatus)))
    return true;
  return feed.claim.kind === 'exit' && !!feed.claim.participantId && feed.feeder.structureId !== feed.match.structureId;
}

function receipt(projection: Projection, { feed, positions, side }: Pick<Receiver, 'feed' | 'positions' | 'side'>) {
  const { draw, project, ops } = projection;
  let { view } = projection;
  const { feeder, match, claim, previous, linked, position } = feed;
  const origin =
    claim.kind === 'exit'
      ? buildCarriedExitProvenance({
          exitingSideNumber: side,
          matchUpStatus: claim.status,
          previousMatchUpStatus: previous,
          sourceMatchUpId: feed.originId ?? feeder.matchUpId,
        })
      : buildSideExitProvenance({
          sourceSideNumber: side,
          sourceMatchUpStatus: previous,
          sourceMatchUpId: feed.originId ?? feeder.matchUpId,
        });
  if (linked) {
    const edge = claimEdges(draw, feeder).targetLinks?.loserTargetLink;
    const seat = directLoserSeat(feeder, match, edge, position, true);
    return keyDirectLoserReceipt(origin, seat, match.matchUpId, side);
  }
  // In a rematch both positions came from the same Main match. The
  // receiver needs both sides to identify the winner of that match.
  if (position && returningLoser(projection, feed) && positions.length === 2) {
    const sides = positions.map((drawPosition, i) => ({ drawPosition, sideNumber: i + 1 }));
    return plannedWinnerReceipt(view, origin, { ...match, drawPositions: positions, sides }, feeder, side);
  }
  const receiver = position
    ? { ...match, drawPositions: positions, sides: [{ drawPosition: position, sideNumber: side }] }
    : match;
  // A previous BYE may have acquired this position
  // during this call. Bind the winner key against the feeder that delivered it.
  if (position && !indexed(view, feeder.matchUpId)?.drawPositions?.includes(position)) {
    const working = project?.(ops);
    if (!working) return undefined;
    view = { ...view, inContextDrawMatchUps: working.inContextDrawMatchUps };
  }
  if (
    !position &&
    receiver.drawPositions?.length &&
    ops.some((op) => op.op === 'setMatchUpDrawPositions' && op.matchUpId === receiver.matchUpId)
  ) {
    const projected = project?.(ops);
    if (projected) view = { ...view, ...projected };
  }
  return plannedWinnerReceipt(view, origin, receiver, feeder, side);
}

// A newly produced exit records both decided origins. The original donor stays in the
// receipt when a BYE passes it on. Only the immediate feeder supplies the edge key.
function addPairedReceipt(
  { view, draw, source, ops, project }: Projection,
  { feed, side, peer }: Receiver,
  origin: SideExitProvenance,
) {
  if (feed.awardWithdrawal && carriesLoser(feed.claim) && peer.kind === 'exit') {
    // This loss was entered here. Its seat came from the other feeder,
    // which need not be first in the index. Keep both individual labels.
    const { matchUpId } = feed.match;
    const others = draw.inContextDrawMatchUps.filter((m) => m.matchUpId !== feed.feeder.matchUpId);
    const key = recordedExitReceiptKey(others, matchUpId, 3 - side);
    if (!key || Object.hasOwn(origin, key)) return false;
    origin[key] = { sourceMatchUpId: matchUpId, matchUpStatus: peer.status, previousMatchUpStatus: peer.status };
    return true;
  }
  if (
    feed.claim.kind !== 'exit' ||
    feed.claim.participantId ||
    feed.linked ||
    (feed.originId && peer.kind !== 'position')
  )
    return true;
  if (peer.kind !== 'entrant' && peer.kind !== 'bye' && peer.kind !== 'position') return true;
  const pair = draw.inContextDrawMatchUps.filter(
    (m) => m.winnerMatchUpId === feed.match.matchUpId && m.matchUpId !== feed.feeder.matchUpId,
  );
  if (!pair.length && feed.match.hasFedDrawPosition) return true;
  const [other] = pair;
  if (pair.length !== 1 || !other?.matchUpStatus) return false;
  // The other path can make a BYE and deliver a player through it
  // in this very projection. That is an arrival, not a standing BYE
  // to record on the winning side.
  if (
    other.matchUpStatus === BYE &&
    peer.kind === 'entrant' &&
    ops.some((op) => op.op === 'setMatchUpBye' && op.matchUpId === other.matchUpId)
  )
    return true;
  // The other path may come from this same call, before the
  // source's result is written into the projection.
  const status = other.matchUpId === source.feeder.matchUpId ? source.previous : other.matchUpStatus;
  // When the other path just won by an automatic award, its position
  // and status both come from this projection.
  const arrived =
    ops.some(
      (op) => (op.op === 'setMatchUpResult' || op.op === 'setMatchUpDrawPositions') && op.matchUpId === other.matchUpId,
    ) && project?.(ops);
  const current = arrived ? { ...view, ...arrived } : view;
  const placed = arrived && indexed(current, other.matchUpId);
  const keyed = pairedWinnerReceipt(
    current,
    feed.match,
    placed || other,
    3 - side,
    placed ? placed.matchUpStatus : status,
  );
  if (!keyed) return false;
  Object.assign(origin, keyed);
  return true;
}

export function pairedWinnerReceipt(
  view: OutcomeView,
  match: HydratedMatchUp,
  other: HydratedMatchUp,
  opposite: number,
  status = other.matchUpStatus,
) {
  const paired = buildSideExitProvenance({
    sourceSideNumber: opposite,
    sourceMatchUpStatus: status,
    sourceMatchUpId: other.matchUpId,
  });
  const keyed = plannedWinnerReceipt(view, paired, match, other, opposite);
  return keyed && !Object.hasOwn(keyed, opposite) ? keyed : undefined;
}

/** A directly submitted exit has an origin even when the opposite double
 * exit left a reserved position. An ordinary placement into two positions
 * does not itself decide a side. */
function owesWinnerOrigin({ source, before, corrected, view }: Projection, { feed, positions, peer, side }: Receiver) {
  const direct = feed.feeder.matchUpId === source.feeder.matchUpId;
  if (positions.length === 1) {
    // A standing BYE delivers the winning position without a winningSide
    // of its own. Pair it just as when the double exit arrives last.
    if (
      !view.isTeam &&
      feed.previous === BYE &&
      !feed.originId &&
      peer.kind === 'exit' &&
      !peer.participantId &&
      isDoubleExit(feed.match.sideExitProvenance?.[3 - side]?.previousMatchUpStatus) &&
      indexed(before ?? view, feed.feeder.matchUpId)?.matchUpStatus === BYE
    )
      return true;
    const standing = before ?? corrected;
    if (direct || feed.awarded || !standing) return direct || feed.awarded;
    // A BYE passes a position, but no longer supplies a winner's result.
    if (feed.previous === BYE && indexed(standing, feed.feeder.matchUpId)?.matchUpStatus !== BYE) return false;
    // A repeated award still names the same arriving feeder. Preserve its
    // receipt even on a second automatic win against an empty exit.
    const prior = indexed(standing, feed.match.matchUpId);
    return Object.values(prior?.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId === feed.feeder.matchUpId);
  }
  return (
    direct && (feed.previous === WALKOVER || feed.previous === DEFAULTED) && peer.kind === 'exit' && !peer.participantId
  );
}

// A score produced by the old reset has no sets or points. Leave all other score shapes alone.
export function emptyScore(match?: Pick<HydratedMatchUp, 'score'>) {
  const score = match?.score;
  return (
    !!score &&
    Object.entries(score).every(
      ([key, value]) => (key === 'scoreStringSide1' || key === 'scoreStringSide2') && value === '',
    )
  );
}

/** Resolving a linked reservation can award an exit here or at the winner seat
 * beyond a new BYE or automatic award. Discard its blank only on the award itself. */
function resolvesReservation({ source }: Projection, { feeder, linked }: Feed) {
  return feeder.matchUpId !== source.feeder.matchUpId && (linked || feeder.matchUpStatus === TO_BE_PLAYED);
}

function closesDecider(feed: Feed) {
  const { claim } = feed;
  // A double exit in the final leaves neither a winner nor a loser
  // for the conditional rematch. Keep the link receipt for withdrawal.
  return (
    feed.linked &&
    feedsDecider(feed.feeder) &&
    isDoubleExit(feed.previous) &&
    claim.kind === 'exit' &&
    !claim.participantId
  );
}

// Replacing an earlier open reservation can also introduce a new
// position. A release alone may only narrow the positions still held.
function departedSeat(released: number | undefined, added: boolean) {
  if (!released) return {};
  return added ? { removedDrawPosition: released } : { releasedDrawPosition: released };
}

function reopenedResult({ reopens, feed: { match } }: Receiver, status: MatchUpStatusUnion) {
  if (!reopens || (status !== TO_BE_PLAYED && !match.matchUpStatusCode)) return;
  return { clearsResult: true as const, statusReasons: callStatusReasons(match.matchUpId, { clear: true }, match) };
}

function renewedDoubleExit({ feed, result }: Receiver) {
  return (
    feed.originId &&
    feed.feeder.matchUpStatus === BYE &&
    isDoubleExit(result.status) &&
    feed.match.matchUpStatus === result.status &&
    !feed.match.tieMatchUps &&
    !feed.match.collectionId
  );
}

function resultWrites(projection: Projection, receiver: Receiver) {
  const { feed, positions, result } = receiver;
  const { match, claim, position } = feed;
  const { matchUpId } = match;
  const { ops } = projection;
  const closed = closesDecider(feed);
  if (closed && (receiver.peer.kind !== 'open' || result.winner || match.sideExitProvenance)) return false;
  const status = closed ? DEAD_RUBBER : result.status;
  const changed = status !== match.matchUpStatus;
  const awardedSide = !changed && result.winner !== match.winningSide ? result.winner : undefined;
  const needsReceipt = claim.kind === 'exit' || (awardedSide && !feed.linked && owesWinnerOrigin(projection, receiver));
  const origin = needsReceipt ? receipt(projection, receiver) : undefined;
  if (origin && !addPairedReceipt(projection, receiver, origin)) return false;
  if (needsReceipt && (!origin || Object.hasOwn(origin, receiver.side))) return false;
  const added = !!position && !match.drawPositions?.includes(position);
  if (added || awardedSide || feed.released) {
    ops.push({
      op: 'setMatchUpDrawPositions',
      matchUpId,
      drawPositions: positions,
      ...(position && { placedDrawPosition: position }),
      ...departedSeat(feed.released, added),
      ...(awardedSide && { awardedSide }),
      ...(awardedSide && origin && { placementOrigin: origin }),
      ...(awardedSide && resolvesReservation(projection, feed) && emptyScore(match) && { clearsScore: true }),
    });
  }
  if (feed.linked && claim.kind === 'entrant' && feedsDecider(feed.feeder) && result.status === TO_BE_PLAYED) {
    ops.push(
      {
        op: 'setMatchUpResult',
        matchUpId,
        matchUpStatus: DEAD_RUBBER,
        ...(emptyScore(match) && { initializesScore: true }),
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    );
  }
  if (changed && result.status === BYE) ops.push({ op: 'setMatchUpBye', matchUpId });
  else if (changed || renewedDoubleExit(receiver))
    ops.push({
      op: 'setMatchUpResult',
      matchUpId,
      ...(!changed && { retainedExitPlanned: true }),
      // A fresh exit has no points to reset. Resetting would create an empty score.
      matchUpStatus: status,
      ...(closed && emptyScore(match) && { initializesScore: true }),
      ...reopenedResult(receiver, status),
      carriedReason: receiver.carriedReason,
      ...(result.winner ? { winningSide: result.winner } : { removesWinningSide: true }),
    });
  if (origin && !awardedSide) ops.push({ op: 'mergeSideExitProvenance', matchUpId, provenance: origin });
  if (changed || added || awardedSide || origin) ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId });
  return true;
}

function onwardPosition({ feed, positions, result }: Receiver) {
  if (result.onward?.kind === 'exit' && !result.onward.participantId) return undefined;
  if (result.onward === feed.claim) return feed.position;
  return positions.find((p) => p !== feed.position);
}

function earnedLoser(draw: ClaimDraw, receiver: Receiver, claim: Claim, condition?: string): Claim | undefined {
  if (!condition || claim.kind === 'bye') return claim;
  if (condition !== FIRST_MATCHUP || !('participantId' in claim) || !claim.participantId) return undefined;
  const { match } = receiver.feed;
  const drawPosition = receiver.positions.find((p) => p !== onwardPosition(receiver));
  if (!drawPosition) return undefined;
  const sourceMatchUps = teamLevelMatchUps(
    draw.inContextDrawMatchUps.filter((m) => m.structureId === match.structureId),
  );
  return getDrawPositionWinCount({ sourceMatchUps, drawPosition }) ? { kind: 'bye' } : claim;
}

// Withdrawing a carry can remove the open position a BYE had sent
// ahead. If a second BYE takes it, the pair sends that position again.
function reservedBye(next: HydratedMatchUp, position: number, before?: OutcomeView) {
  if (next.drawPositions?.includes(position)) return true;
  return (
    before?.existing.winningSide &&
    before.drawType !== DOUBLE_ELIMINATION &&
    indexed(before, next.matchUpId)?.drawPositions?.includes(position)
  );
}

/** Follow a reservation only when its position is known. A second BYE can
 * close a reserved position already present downstream. A BYE facing an
 * unfilled slot sends that slot on without declaring a winner. */
function reservation(receiver: Receiver, next: HydratedMatchUp, before?: OutcomeView): Feed | undefined {
  const { feed, result, peer, positions } = receiver;
  const { match: feeder, claim, position } = feed;
  const open = (p: number): Feed => ({
    feeder,
    match: next,
    previous: result.status,
    position: p,
    claim: { kind: 'open' },
  });
  if (result.onward) return undefined;
  if (result.status === BYE) {
    if (claim.kind === 'bye' && peer.kind === 'bye' && position && reservedBye(next, position, before))
      return { feeder, match: next, previous: BYE, position, claim };
    const reserved = claim.kind === 'open' ? position : positions.find((p) => p !== position);
    if (reserved && (peer.kind === 'open' || claim.kind === 'open')) return open(reserved);
  }
  if (
    claim.kind === 'exit' &&
    !claim.participantId &&
    !feed.linked &&
    // A newly produced exit can reserve the open seat. A relay through a BYE
    // carries only its own claim, not a reservation from the opposite feeder.
    (feeder.hasFedDrawPosition || !feed.originId) &&
    peer.kind === 'open' &&
    positions.length === 1 &&
    positions[0] !== position
  )
    return open(positions[0]);
  return undefined;
}

// A BYE advances the opposite empty seat too when it is structural:
// a first-round position or one brought here only by earlier BYEs.
function structuralSeat(draw: ClaimDraw, { feed, positions }: Receiver, individual: boolean) {
  const { match } = feed;
  const position = positions.find((p) => p !== feed.position);
  if (!position) return;
  // A BYE carried within the structure can meet a pending exit in a
  // fully drawn round. Its empty opposite position goes on with it.
  if (!feed.linked) {
    const seat = claimAssignment(draw, match, position);
    return individual &&
      !match.hasFedDrawPosition &&
      match.drawPositions?.length === 2 &&
      seat &&
      !seat.participantId &&
      !seat.qualifier &&
      !seat.bye
      ? position
      : undefined;
  }
  const advanced = draw.inContextDrawMatchUps.some(
    (m) =>
      m.structureId === match.structureId &&
      (m.roundNumber ?? 0) < (match.roundNumber ?? 0) &&
      m.drawPositions?.includes(position) &&
      m.matchUpStatus !== BYE,
  );
  return advanced ? undefined : position;
}

// Once an empty exit meets another exit, neither reserved position
// advances. Follow that exact reservation across later BYEs. An occupied
// position would instead require withdrawing a participant.
function closedReservation(draw: ClaimDraw, { feed, result }: Receiver) {
  if (feed.released) return feed.released;
  if (result.status !== DOUBLE_DEFAULT && result.status !== DOUBLE_WALKOVER) return undefined;
  if (feed.claim.kind !== 'exit' || !feed.position) return undefined;
  // The loser can take the previously empty seat here, but the two
  // exits cannot send that reservation on to the next round.
  const seat = claimAssignment(draw, feed.match, feed.position);
  return seat && !seat.bye && !seat.qualifier && !seat.participantId ? feed.position : undefined;
}

function forwardClaim(
  { draw, view }: Projection,
  receiver: Receiver,
  winnerMatchUp: HydratedMatchUp,
  position?: number,
): Feed {
  const { feed, result } = receiver;
  const feeder = feed.match;
  const relay = result.status === BYE && result.onward!.kind === 'exit';
  // Through a BYE an empty structural loser seat is still reserved.
  // A fed position must already be present on this winner edge.
  if (
    relay &&
    result.onward === feed.claim &&
    !position &&
    feed.position &&
    (winnerMatchUp.drawPositions?.includes(feed.position) ||
      ((feed.linked || feed.originId) && !feeder.hasFedDrawPosition))
  )
    position = feed.position;
  const original =
    relay && result.onward === receiver.peer ? feeder.sideExitProvenance?.[3 - receiver.side] : undefined;
  if (original && !position) position = structuralSeat(draw, receiver, !view.isTeam);
  // An unfilled feed position can reserve a place beyond a pending exit.
  // When that exact slot becomes a BYE only the exit goes on.
  // The next round may already hold the only open position beside the exit.
  // Once a BYE fills it, the exit travels on without that position.
  const reserved =
    !view.isTeam &&
    !view.line &&
    !feed.linked &&
    !feeder.hasFedDrawPosition &&
    feeder.structureId === winnerMatchUp.structureId &&
    feeder.winnerMatchUpId === winnerMatchUp.matchUpId &&
    feeder.drawPositions?.length === 1 &&
    feed.position &&
    feeder.drawPositions.includes(feed.position) &&
    !feeder.sides?.some((s) => s.participantId || s.qualifier);
  const released =
    original &&
    feed.claim.kind === 'bye' &&
    ((feed.linked && feeder.hasFedDrawPosition) || reserved) &&
    !position &&
    feed.position &&
    winnerMatchUp.drawPositions?.includes(feed.position)
      ? feed.position
      : undefined;
  // A seat released on this path can have the same number as an unrelated player across a link.
  const closed = feeder.structureId === winnerMatchUp.structureId && closedReservation(draw, receiver);
  let earnedOpponent: number | undefined;
  if (relay && !position && !feed.linked && !feed.originId && isDoubleExit(feed.previous))
    earnedOpponent = earnedByePeer(view, feeder, winnerMatchUp)?.position;
  else if ((openSource(view) || !view.isTeam) && isDoubleExit(result.status))
    earnedOpponent = unnamedOpponent(draw, view, feeder, winnerMatchUp);
  return {
    feeder,
    released: released ?? (closed && winnerMatchUp.drawPositions?.includes(closed) ? closed : undefined),
    match: winnerMatchUp,
    earnedOpponent,
    previous: original?.previousMatchUpStatus ?? (relay ? feed.previous : result.status),
    ...(relay && { originId: original?.sourceMatchUpId ?? feed.originId ?? feed.feeder.matchUpId }),
    position,
    // An incoming exit awards the waiting entrant. An incoming entrant
    // beats a standing participant, but only passes an empty exit.
    awarded:
      (feed.claim.kind === 'exit' || (receiver.peer.kind === 'exit' && !!receiver.peer.participantId)) &&
      (result.onward?.kind === 'entrant' || result.onward?.kind === 'position') &&
      !!result.winner &&
      result.winner !== feeder.winningSide &&
      (result.status === WALKOVER || result.status === DEFAULTED),
    claim: result.onward!,
  };
}

// A BYE relays a pending exit to a new round. The open side can
// still bring a second exit. No loser seat is due from that round yet.
function pendingRelay({ feed, result }: Receiver) {
  return feed.originId && !result.winner && (result.status === WALKOVER || result.status === DEFAULTED);
}

function feedsDecider(match: HydratedMatchUp) {
  return !!match.winnerMatchUpId && match.winnerMatchUpId === match.loserMatchUpId;
}

type Edges = NonNullable<ReturnType<typeof winnerClaimEdge>>;

// With no loser, the champion alone occupies the first Decider seat.
// Only a policy BYE holds its place. Reclaim a provisional seat
// when the Backdraw actually supplies the lone champion.
function loneFinalist({ feed, result }: Receiver, edges: Edges, propagates?: boolean): Feed[] | undefined {
  const { winnerMatchUp: match, loserTargetDrawPosition: seat } = edges.targetMatchUps;
  if (
    !edges.targetLinks.winnerTargetLink ||
    !edges.targetLinks.loserTargetLink ||
    !match ||
    !seat ||
    match.winningSide ||
    (match.matchUpStatus !== TO_BE_PLAYED && match.matchUpStatus !== BYE) ||
    result.loser?.kind !== 'bye' ||
    result.onward?.kind !== 'entrant'
  )
    return undefined;
  const other = match.drawPositions?.find((p) => p && p !== seat);
  if (!other || match.drawPositions?.length !== 2 || !match.drawPositions.includes(seat)) return undefined;
  const common = { feeder: feed.match, match, previous: result.status, linked: true };
  const position = match.matchUpStatus === BYE && propagates ? other : Math.min(seat, other);
  return [{ ...common, position, claim: result.onward }];
}

// A position belongs to its structure. A Backdraw winner returns by
// identity to the Main draw. A produced exit crosses with no position.
function winnerFeeds(projection: Projection, receiver: Receiver, edges: Edges, double: boolean): Feed[] | undefined {
  const { draw, before } = projection;
  const { winnerMatchUp: target } = edges.targetMatchUps;
  const {
    feed: { match: feeder },
    result: { onward },
  } = receiver;
  if (!target || feedsDecider(feeder)) return [];
  const crossed = target.structureId !== feeder.structureId;
  if (crossed && feedsDecider(target) && edges.targetLinks.winnerTargetLink) {
    const crossing = projectedByeCrossing(projection, receiver);
    if (crossing) return [crossing];
  }
  // With a direct exit already waiting, a reopened seat can pass through
  // it just as it would if the exit arrived second.
  const { feed, peer, positions } = receiver;
  if (
    !crossed &&
    !projection.view.isTeam &&
    !onward &&
    feed.claim.kind === 'open' &&
    feed.position &&
    peer.kind === 'exit' &&
    !peer.participantId &&
    positions.length === 1 &&
    !target.drawPositions?.includes(feed.position) &&
    Object.values(feeder.sideExitProvenance ?? {}).some(
      (entry) => indexed(projection.view, entry.sourceMatchUpId)?.winnerMatchUpId === feeder.matchUpId,
    )
  )
    return [{ feeder, match: target, previous: receiver.result.status, position: feed.position, claim: feed.claim }];
  const reserved = reservation(receiver, target, before);
  if (reserved) {
    if (!crossed) return [reserved];
    return edges.targetLinks.winnerTargetLink && feedsDecider(target) ? [] : undefined;
  }
  if (!onward) return [];
  let position = onwardPosition(receiver);
  if (crossed) {
    if (!edges.targetLinks.winnerTargetLink) return undefined;
    if (onward.kind === 'exit' && feedsDecider(target)) return [forwardClaim(projection, receiver, target)];
    if (onward.kind !== 'entrant') return undefined;
    position = crossStructurePosition(draw, feeder, target, onward.participantId, {
      allowEarned:
        double &&
        (openSource(projection.view) || (!projection.view.isTeam && !projection.view.participants.requireForScoring)),
    });
    if (!position) return undefined;
  }
  // The same entrant who passed a BYE now wins the award.
  if (double && onward.kind === 'entrant' && holdsPosition(target, onward.participantId, position)) return [];
  return [forwardClaim(projection, receiver, target, position)];
}

// A double exit sends a receipt but no player. When the terminal
// match already has a player beside a BYE, both assignments stay.
function sendLoss(projection: Projection, loss: Feed, feeds: Feed[]) {
  const { match, position, claim } = loss;
  const { view } = projection;
  const occupant = match.sides?.find((s) => s.drawPosition === position);
  if (
    claim.kind !== 'exit' ||
    claim.participantId ||
    match.matchUpStatus !== BYE ||
    view.isTeam ||
    view.line ||
    match.winnerMatchUpId ||
    match.loserMatchUpId ||
    !match.sides?.some((s) => s.bye) ||
    !occupant?.participantId
  ) {
    feeds.push(loss);
    return true;
  }
  const side = occupant.sideNumber;
  if ((side !== 1 && side !== 2) || match.sideExitProvenance) return false;
  const provenance = receipt(projection, { feed: loss, side, positions: positionsOf(match) });
  if (!provenance || Object.hasOwn(provenance, side)) return false;
  projection.ops.push({ op: 'mergeSideExitProvenance', matchUpId: match.matchUpId, provenance });
  return true;
}

function outgoing(projection: Projection, receiver: Receiver, double: boolean): Feed[] | undefined {
  const { draw } = projection;
  const { feed, result } = receiver;
  const feeder = feed.match;
  if (!result.onward && !result.loser) return [];
  // A new receipt arriving through a BYE can renew one half of an
  // automatic double exit. Its two onward claims remain in place.
  if (renewedDoubleExit(receiver)) return [];
  const edges = winnerClaimEdge(draw, feeder);
  if (!edges) return undefined;
  const { loserMatchUp, loserTargetDrawPosition } = edges.targetMatchUps;
  if (loserMatchUp?.matchUpId !== feeder.loserMatchUpId && !(!loserMatchUp && closedLoss(draw, feeder)))
    return undefined;
  if (feedsDecider(feeder) && result.onward?.kind === 'entrant')
    return loneFinalist(receiver, edges, projection.view.draw.propagatesByeOnDoubleExit);
  const feeds = winnerFeeds(projection, receiver, edges, double);
  if (!feeds) return undefined;
  if (!result.loser || pendingRelay(receiver) || (result.status === BYE && feeder.matchUpStatus === BYE)) return feeds;
  if (loserMatchUp) {
    // A loss already placed by an award to the vacant side stays
    // where it was sent when the winner takes that side.
    if (
      feed.awardWithdrawal &&
      result.winner &&
      result.winner === feeder.winningSide &&
      receiver.peer.kind === 'exit' &&
      receiver.peer.participantId &&
      holdsPosition(loserMatchUp, receiver.peer.participantId, loserTargetDrawPosition)
    )
      return feeds;
    // Only a feed arm converts the exit to a BYE here. The final's
    // two links lead to a conditional rematch governed by the policy.
    const loser: Claim =
      isDoubleExit(result.status) && loserMatchUp.hasFedDrawPosition && !feedsDecider(feeder)
        ? { kind: 'bye' }
        : result.loser;
    const claim = earnedLoser(draw, receiver, loser, edges.targetLinks.loserTargetLink?.linkCondition);
    if (!claim || !loserTargetDrawPosition) return undefined;
    const loss: Feed = {
      feeder,
      match: loserMatchUp,
      previous: result.status,
      position: loserTargetDrawPosition,
      linked: true,
      claim,
    };
    if (!sendLoss(projection, loss, feeds)) return;
  }
  return feeds;
}

// An open position can already have passed a BYE into the linked
// match. Filling that position does not change the earlier BYE.
function passedOpenPosition(draw: ClaimDraw, match: HydratedMatchUp, position: number, visited: Set<string>) {
  if (match.matchUpStatus !== BYE || match.winningSide || match.sideExitProvenance || match.tieMatchUps) return false;
  const next = winnerClaimEdge(draw, match)?.targetMatchUps.winnerMatchUp;
  return (
    !!next &&
    next.structureId === match.structureId &&
    visited.has(next.matchUpId) &&
    next.drawPositions?.includes(position) &&
    match.sides?.some((s) => s.bye && s.drawPosition !== position)
  );
}

function certifiedAssignments({ assignments, draw, visited }: Projection) {
  return draw.inContextDrawMatchUps.every(
    (m) =>
      // the lines of a dual repeat its positions
      !!m.matchUpTieId ||
      visited.has(m.matchUpId) ||
      !m.drawPositions?.some(
        (p) => p && assignments.get(m.structureId)?.has(p) && !passedOpenPosition(draw, m, p, visited),
      ),
  );
}

// A local winner target is required only for a fixed progression. Other rounds
// may hold their winners until placement, even when reached by a loser crossing.
function intactFeeds(
  meeting: string | undefined,
  { drawDefinition, inContextDrawMatchUps }: ClaimDraw,
  first: Feed,
  visited: Set<string>,
  storesEdges: boolean,
  holdsOddRound: boolean,
) {
  const { links } = drawDefinition;
  // Check reachability on the same index that placed the arrivals. Receipts
  // and played results must still be checked on the stored matches.
  const inferred = storesEdges ? undefined : new Map(inContextDrawMatchUps.map((match) => [match.matchUpId, match]));
  // A voluntary consolation shell with no matches supplies no claim.
  const structures = drawDefinition.structures?.filter((structure) => matchUpsOf(structure)?.length);
  if (!structures?.length) return false;
  // Independent brackets can share a draw. Without links every stored
  // target must belong to the same bracket as its feeder.
  const separate = structures.length > 1 && !links?.length;
  return structures.every((structure) => {
    const matches = matchUpsOf(structure);
    if (!matches?.length) return false;
    const local = separate && new Set(matches.map((m) => m.matchUpId));
    const touched = matches.some((m) => visited.has(m.matchUpId));
    const sizes = new Map<number, number>();
    for (const { roundNumber } of matches) {
      if (roundNumber) sizes.set(roundNumber, (sizes.get(roundNumber) ?? 0) + 1);
    }
    const outgoing = links?.filter((link) => link.source.structureId === structure.structureId);
    return matches.every((m) => {
      if (!m.roundNumber || hasPositionalReceipts(m)) return false;
      if (!m.matchUpStatus)
        return holdsOddRound && !visited.has(m.matchUpId) && !m.winningSide && !m.sideExitProvenance;
      // An unplayed match away from the path supplies no winner.
      // Its missing pointer is neither followed nor filled in by this plan.
      const targets = inferred?.get(m.matchUpId) ?? m;
      if (local && (targets.loserMatchUpId || (targets.winnerMatchUpId && !local.has(targets.winnerMatchUpId))))
        return false;
      // In a round held for later selection, neither outgoing place is due yet.
      if (
        holdsOddRound &&
        (sizes.get(m.roundNumber) ?? 0) % 2 === 1 &&
        !targets.winnerMatchUpId &&
        !targets.loserMatchUpId
      )
        return true;
      if (
        !targets.winnerMatchUpId &&
        (visited.has(m.matchUpId) || m.matchUpStatus !== TO_BE_PLAYED) &&
        winnerFeedWidth(sizes.get(m.roundNumber) ?? 0, sizes.get(m.roundNumber + 1) ?? 0)
      )
        return false;
      if (m.matchUpId !== first.match.matchUpId && m.matchUpId !== meeting && pendingWithoutOrigin(m)) return false;
      // An undecided match away from both paths sends no loser. Missing
      // pointers there are left alone. A traversed link still has to agree.
      // An independent qualifying final draws a place in a round. It has
      // no individual winner target for the current path to follow.
      const placement =
        !touched && first.feeder.matchUpType === SINGLES && structure.stage === QUALIFYING && m.finishingRound === 1;
      const owesLoser = m.matchUpStatus !== TO_BE_PLAYED || visited.has(m.matchUpId);
      return !outgoing?.some(
        (link) =>
          link.source.roundNumber === m.roundNumber &&
          ((link.linkType === LOSER && owesLoser && !targets.loserMatchUpId) ||
            (link.linkType === WINNER && !targets.winnerMatchUpId && !(placement && link.target.feedProfile === DRAW))),
      );
    });
  });
}

function pendingWithoutOrigin(m: Pick<HydratedMatchUp, 'matchUpStatus' | 'winningSide' | 'sideExitProvenance'>) {
  return (
    (m.matchUpStatus === WALKOVER || m.matchUpStatus === DEFAULTED) &&
    !m.winningSide &&
    !Object.keys(m.sideExitProvenance ?? {}).length
  );
}

function carriesLoser(claim: Claim): claim is Extract<Claim, { kind: 'exit' }> & { participantId: string } {
  return claim.kind === 'exit' && !!claim.participantId;
}

// Every BYE passage and every landing of the same carrier costs one
// propagation pass. Preserve the public settle-bound refusal.
function withinCarryLimit(feed: Feed, next: Feed[]) {
  if (!carriesLoser(feed.claim)) return true;
  const passes = (feed.passes ?? 0) + 1;
  if (passes > SETTLE_PASS_LIMITS.exitLevels) return false;
  for (const step of next) {
    if (carriesLoser(step.claim) && step.claim.participantId === feed.claim.participantId) step.passes = passes;
  }
  return true;
}

// An unfilled qualifying position holds the award without sending a player
// to the following round. An empty position alone cannot hold an award.
function heldQualifier(args: PlanArgs, draw: ClaimDraw) {
  const { request, view, write } = args;
  const side = request.winningSide;
  if (
    view.drawType !== SINGLE_ELIMINATION ||
    (side !== 1 && side !== 2) ||
    (write?.matchUpStatus !== WALKOVER && write?.matchUpStatus !== DEFAULTED) ||
    write.winningSide !== side ||
    request.score ||
    !awaitsPlacement(view, args.direction, 'qualifier') ||
    view.targets.sideParticipantIds[side]
  )
    return false;
  const source = indexed(view, request.matchUpId);
  const position = sideDrawPosition(view, side);
  if (
    !source ||
    source.matchUpType !== SINGLES ||
    !position ||
    !source.drawPositions?.includes(position) ||
    !player(draw, view, source, side === 1 ? 2 : 1)
  )
    return false;
  const seat = claimAssignment(draw, source, position);
  return !!seat?.qualifier && !seat.participantId && !seat.bye;
}

/** Both outgoing paths contribute claims to the same overlay. */
export function planWinnerArrivals(args: PlanArgs, before?: OutcomeView): OutcomeOp[] | undefined {
  const { view, drawDefinition } = args;
  const { inContextDrawMatchUps } = view;
  if (!drawDefinition || !inContextDrawMatchUps || !freshWinner(args)) return undefined;
  const draw = { drawDefinition, inContextDrawMatchUps };
  // For a played final the loser goes to the other seat, even when
  // propagation is on. The loss count, not a carry, decides whether to play.
  if (args.direction?.decider) {
    if (!args.write || view.drawType !== DOUBLE_ELIMINATION || !deciderSeats(view, args.write, args.direction))
      return undefined;
    return freshDeciderOps(view, args.write, args.direction);
  }
  if (heldQualifier(args, draw)) return [];
  const pending = firstFeeds(args, draw);
  if (!pending) return undefined;
  const first = !before && !view.isTeam && view.drawType === DOUBLE_ELIMINATION;
  return projectArrivals(
    first ? withFirstWin(args) : args,
    draw,
    pending,
    args.request.flags.propagateExitStatus,
    before,
  );
}

// Force hides numeric keys. An empty pending award can still be
// proved by the opposite winner edge. Project its qualified receipt
// before resolving the two exits together.
function forcedWinnerReceipt(args: PlanArgs, match: HydratedMatchUp, feeder: HydratedMatchUp): OutcomeOp | undefined {
  if (
    !args.force ||
    args.view.isTeam ||
    match.sideExitProvenance ||
    match.winningSide ||
    positionsOf(match).length ||
    match.structureId !== feeder.structureId
  )
    return;
  const pair = args.view.inContextDrawMatchUps?.filter(
    (m) => m.structureId === match.structureId && m.winnerMatchUpId === match.matchUpId,
  );
  const other = pair?.find((m) => m.matchUpId !== feeder.matchUpId);
  if (
    pair?.length !== 2 ||
    !other?.roundPosition ||
    !feeder.roundPosition ||
    !isDoubleExit(other.matchUpStatus) ||
    producedExitStatus(other.matchUpStatus) !== match.matchUpStatus
  )
    return;
  const side = other.roundPosition < feeder.roundPosition ? 1 : 2;
  const provenance = pairedWinnerReceipt(args.view, match, other, side);
  if (provenance) return { op: 'mergeSideExitProvenance', matchUpId: match.matchUpId, provenance };
  return undefined;
}

function fixedDoubleFeeds({ isTeam, draw, targets }: OutcomeView) {
  if (isTeam || !draw.storesEdges || draw.luckyBased) return false;
  // When both linked matches are BYEs, neither has a standing exit that can switch sides on arrival.
  if (targets.winner?.matchUpStatus === BYE && targets.loserMatchUpStatus === BYE) return true;
  return !targets.winnerLink && !!(targets.loserLink ?? targets.winnerMatchUpId);
}

export function priorExitArrivals(args: Pick<PlanArgs, 'view' | 'project'>, ops: OutcomeOp[]) {
  // A BYE placed between the two results can leave an earlier exit
  // waiting. Read its winner link after both new claims have arrived.
  const { view } = args;
  const working = args.project?.(ops);
  if (!working) return;
  for (const matchUp of working.inContextDrawMatchUps) {
    if (!matchUp.sideExitProvenance || (matchUp.matchUpStatus !== BYE && !isHolderBesideBye({ ...working, matchUp })))
      continue;
    const held = getHeldExit({ ...working, matchUp });
    if (!held) continue;
    const { holder, origin } = held;
    const previous = origin.previousMatchUpStatus;
    if (previous !== DOUBLE_DEFAULT && previous !== DOUBLE_WALKOVER) return;
    const match = working.inContextDrawMatchUps.find((m) => m.matchUpId === holder.winnerMatchUpId);
    const openSide = holder.sides?.find((s) => !s.bye);
    const position = openSide?.drawPosition;
    const bye = holder.sides?.find((s) => s.bye)?.drawPosition;
    if (!match) return;
    if (match.structureId !== holder.structureId) {
      if (
        match.matchUpStatus !== BYE ||
        !match.structureId ||
        !origin.sourceMatchUpId ||
        !holder.structureId ||
        match.winningSide ||
        match.sideExitProvenance ||
        !match.sides?.some((s) => s.bye)
      )
        return;
      const key = feederReceiptKey('winner', holder.structureId, holder.matchUpId);
      return [
        { op: 'setSideExitProvenance', matchUpId: match.matchUpId, provenance: { [key]: origin } },
        { op: 'stampUpdatedAt', entity: 'matchUp', id: match.matchUpId },
      ] as OutcomeOp[];
    }
    const prefix: OutcomeOp[] =
      holder.matchUpStatus === BYE
        ? []
        : [
            { op: 'setMatchUpBye', matchUpId: holder.matchUpId },
            { op: 'stampUpdatedAt', entity: 'matchUp', id: holder.matchUpId },
          ];
    const released = bye && match.drawPositions?.includes(bye) ? bye : undefined;
    const reopening =
      released && match.matchUpStatus === BYE && !match.sides?.some((s) => s.bye && s.drawPosition !== released);
    // The other feeder may have seated the opponent in this very call.
    // Resolve the edge key on the same draw that supplied the two sides.
    const arrived = { ...view, ...working };
    const tail = projectArrivals(
      { view: arrived, project: (more) => args.project?.([...ops, ...prefix, ...more]) },
      working,
      [
        {
          feeder: holder,
          match: reopening ? { ...match, matchUpStatus: TO_BE_PLAYED } : match,
          position,
          released,
          previous,
          originId: origin.sourceMatchUpId,
          claim: {
            kind: 'exit',
            status: previous === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER,
            participantId: openSide?.participantId,
          },
        },
      ],
    );
    return tail && [...prefix, ...tail];
  }
  if (view.isTeam || view.line) return;
  return remainingExitArrival(args, ops, working) ?? strandedDoubleExit(args, ops, working);
}

export function strandedDoubleExit(
  args: Pick<PlanArgs, 'view' | 'project'>,
  ops: OutcomeOp[] = [],
  working = args.project?.(ops),
) {
  const { view } = args;
  if (!working || view.teamsAsPlayers) return;
  // Replacing a player with a BYE can bring two carried exits together
  // without sending the result to the next match. Both receipts must
  // still stand. Follow the same winner link as on their first arrival.
  for (const feeder of working.inContextDrawMatchUps) {
    const previous = feeder.matchUpStatus;
    if (previous !== DOUBLE_DEFAULT && previous !== DOUBLE_WALKOVER) continue;
    if (view.isTeam) {
      if (feeder.matchUpType !== TEAM) continue;
    } else if (feeder.matchUpType !== SINGLES && feeder.matchUpType !== DOUBLES) continue;
    if (indexed(view, feeder.matchUpId)?.matchUpStatus !== previous || !strandsItsExit({ ...working, matchUp: feeder }))
      continue;
    const match = working.inContextDrawMatchUps.find((m) => m.matchUpId === feeder.winnerMatchUpId);
    if (
      !match ||
      match.matchUpStatus !== TO_BE_PLAYED ||
      match.structureId !== feeder.structureId ||
      match.sideExitProvenance
    )
      continue;
    const status = previous === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER;
    return projectArrivals(
      { view: { ...view, ...working }, project: (more) => args.project?.([...ops, ...more]) },
      working,
      [{ feeder, match, previous, claim: { kind: 'exit', status } }],
    );
  }
  return undefined;
}

function standingReceiptPlan(
  working: WorkingView,
  feeder: HydratedMatchUp,
  match: HydratedMatchUp,
  mark: SideExitProvenance[string],
  participantId: string,
) {
  if (match.sideExitProvenance)
    return Object.values(match.sideExitProvenance).some((entry) => entry.sourceMatchUpId === mark.sourceMatchUpId)
      ? 'arrive'
      : undefined;

  // A position swap can leave the receipt only on the BYEs. The first
  // BYE owes the carry. Follow its player through every winner link.
  const owed = findOwedCarry(working);
  if (!owed || owed.carrierId !== participantId || owed.sourceMatchUpId !== mark.sourceMatchUpId) return undefined;
  const donor = working.inContextDrawMatchUps.find((m) => m.matchUpId === owed.sourceMatchUpId);
  const landing = working.inContextDrawMatchUps.find((m) => m.matchUpId === owed.byeMatchUp.matchUpId);
  if (!donor || !landing || donor.loserMatchUpId !== landing.matchUpId) return undefined;
  // A swap can relabel a later receipt as WALKOVER. Replay the
  // retirement from its source through every BYE, including that one.
  if (donor.matchUpStatus === RETIRED && owed.matchUpStatus === WALKOVER && mark.previousMatchUpStatus === WALKOVER)
    return 'replay';
  const origin = { donor, landing, mark, targetPosition: undefined };
  const last = exitOriginRelays(working, origin, match, participantId)?.at(-1);
  return last?.match.matchUpId === feeder.matchUpId ? 'arrive' : undefined;
}

export function remainingExitArrival(
  args: Pick<PlanArgs, 'view' | 'project'>,
  ops: OutcomeOp[],
  working = args.project?.(ops),
) {
  if (!working) return;
  const { view } = args;
  // Removing one exit from a BYE leaves the other player's exit
  // standing one round on, even where only its receipt was retained.
  for (const feeder of working.inContextDrawMatchUps) {
    if (feeder.matchUpStatus !== BYE || !feeder.sideExitProvenance || !feeder.winnerMatchUpId) continue;
    const match = working.inContextDrawMatchUps.find((m) => m.matchUpId === feeder.winnerMatchUpId);
    if (
      !match ||
      match.matchUpStatus !== TO_BE_PLAYED ||
      match.structureId !== feeder.structureId ||
      match.winningSide ||
      checkScoreHasValue({ score: match.score })
    )
      continue;
    const entries = Object.entries(feeder.sideExitProvenance);
    if (entries.length !== 1) continue;
    const [[side, mark]] = entries;
    const carrier = feeder.sides?.find((s) => s.sideNumber === Number(side));
    if (!carrier?.participantId || !holdsPosition(match, carrier.participantId, carrier.drawPosition)) continue;
    // Keep the team's own plan when the swap dropped the receipt.
    // The player-only plan cannot preserve the line-ups in that case.
    if (view.isTeam && match.sideExitProvenance) continue;
    if (view.teamsAsPlayers && !match.sideExitProvenance) continue;
    const receipt = standingReceiptPlan(working, feeder, match, mark, carrier.participantId);
    if (!receipt) continue;
    if (receipt === 'replay') return view.isTeam ? undefined : carriedByeReplay(view, working);
    const status = carriedExitStatus(mark);
    if ((status !== WALKOVER && status !== DEFAULTED) || !mark.previousMatchUpStatus) continue;
    const project = (more: OutcomeOp[]) => args.project?.([...ops, ...more]);
    const arrival = projectArrivals({ view, project }, working, [
      {
        match,
        feeder,
        position: carrier.drawPosition,
        previous: mark.previousMatchUpStatus,
        originId: mark.sourceMatchUpId,
        claim: { kind: 'exit', status, participantId: carrier.participantId },
      },
    ]);
    if (!view.isTeam || !arrival || !match.loserMatchUpId) return arrival;
    // The held exit can now send its team down the loser link. Include
    // that team's line-up only where this arrival newly seats it.
    const lineUps = arrivedLineUpOps({ view: { ...view, ...working }, project }, working.drawDefinition, arrival);
    const carried = lineUps?.filter(
      (op) =>
        op.op === 'setSideLineUp' &&
        op.matchUpId === match.loserMatchUpId &&
        'participantId' in op &&
        op.participantId === carrier.participantId,
    );
    return carried && [...arrival, ...carried];
  }
  return undefined;
}

function retainsFirstMatchBye({ corrected, view }: PlanArgs) {
  if (reservedFirstMatchBye(view)) return true;
  return (
    corrected &&
    firstMatchBye(corrected) &&
    doubleExitKeepsFirstMatchBye(corrected) &&
    view.targets.loserTargetSeat?.bye
  );
}

function acceptsDoubleExit(view: OutcomeView, loser: HydratedMatchUp) {
  // A double exit supplies no player for a seat closed independently.
  return (
    view.isTeam ||
    (!view.draw.propagatesByeOnDoubleExit &&
      !loser.hasFedDrawPosition &&
      !view.targets.loserTargetSeat?.opponentBye &&
      !loser.sideExitProvenance &&
      !loser.sides?.some((s) => s.participantId)) ||
    !view.targets.loserTargetSeat?.bye ||
    view.targets.loserTargetSeat.byeFromPropagation
  );
}

function bothPlayers(draw: ClaimDraw, view: OutcomeView, feeder: HydratedMatchUp) {
  return player(draw, view, feeder, 1) && player(draw, view, feeder, 2);
}

function unnamedOpponent(draw: ClaimDraw, view: OutcomeView, feeder: HydratedMatchUp, target?: HydratedMatchUp) {
  if (
    view.participants.requireForScoring ||
    !target ||
    target.structureId !== feeder.structureId ||
    target.matchUpStatus !== TO_BE_PLAYED
  )
    return undefined;
  const other = target.sides?.find((side) => side.drawPosition && !side.participantId && !side.bye && !side.qualifier);
  const position = other?.drawPosition;
  return position && earnedPosition(draw, target, position) ? position : undefined;
}

// An abandoned feeder has sent neither a player nor an exit. The
// double exit waits alone until the other match has a winner.
function waitsForAbandonedFeeder(
  draw: ClaimDraw,
  view: OutcomeView,
  source: HydratedMatchUp,
  target?: HydratedMatchUp,
) {
  if (
    !openSource(view) ||
    target?.matchUpStatus !== TO_BE_PLAYED ||
    target.structureId !== source.structureId ||
    positionsOf(target).length ||
    target.sideExitProvenance
  )
    return false;
  const peers = draw.inContextDrawMatchUps.filter(
    (m) => m.winnerMatchUpId === target.matchUpId && m.matchUpId !== source.matchUpId,
  );
  const [other] = peers;
  return (
    peers.length === 1 &&
    other?.matchUpStatus === ABANDONED &&
    !other.winningSide &&
    winnerClaimEdge(draw, other)?.targetMatchUps.winnerMatchUp?.matchUpId === target.matchUpId
  );
}

// The other winner is already here. This exit awards that position a
// walkover, then the double exit waiting at the next winner link awards it another.
function secondAwardWaiting(draw: ClaimDraw, view: OutcomeView, match?: HydratedMatchUp) {
  if (
    (!openSource(view) && (view.isTeam || view.teamsAsPlayers)) ||
    view.participants.requireForScoring ||
    match?.matchUpStatus !== TO_BE_PLAYED
  )
    return false;
  const position = match.sides?.find((side) => side.participantId)?.drawPosition;
  if (!position || positionsOf(match).length !== 1 || !earnedPosition(draw, match, position)) return false;
  const next = onwardAward(view, match, position);
  return !!next?.award && !next.beyond;
}

function doubleExitOpponent(args: PlanArgs, draw: ClaimDraw, feeder: HydratedMatchUp, target?: HydratedMatchUp) {
  const { view } = args;
  const { existing } = view;
  const earnedOpponent = unnamedOpponent(draw, view, feeder, target);
  // If two double exits meet, the resulting exit reaches the next round.
  const landing = args.direction?.converged && target;
  const beyond =
    landing &&
    (openSource(view) || !view.isTeam) &&
    unnamedOpponent(draw, view, landing, indexed(view, landing.winnerMatchUpId));
  // A scoreless start can become this first exit too. Leave a fully
  // seated source on its existing path.
  const seated = bothPlayers(draw, view, feeder);
  const waiting = !seated && waitsForAbandonedFeeder(draw, view, feeder, target);
  if (!undecided(view) && !(waiting && existing.matchUpStatus === IN_PROGRESS && !existing.scoreHasValue))
    return undefined;
  if (!(earnedOpponent || beyond || seated || waiting || secondAwardWaiting(draw, view, target))) return undefined;
  return { earnedOpponent };
}

export function planDoubleExitArrivals(args: PlanArgs): OutcomeOp[] | undefined {
  const { view, request, drawDefinition, write } = args;
  const { existing, inContextDrawMatchUps } = view;
  const status = write?.matchUpStatus;
  if (
    !drawDefinition ||
    !inContextDrawMatchUps ||
    !(
      fixedDoubleFeeds(view) ||
      winnerDraws.has(view.drawType) ||
      (args.direction?.converged && awardDraws.has(view.drawType) && view.drawType !== PLAYOFF)
    ) ||
    view.line ||
    view.group ||
    view.activeDownstream ||
    view.draw.tallied ||
    existing.winningSide ||
    existing.hasSideExitProvenance ||
    existing.carriedExit ||
    request.winningSide ||
    // A clear is applied by the source result. It sends no codes across the link.
    !bareResultRequest(
      request.statusReasons?.input.clear && !request.statusReasons.input.submitted && args.direction?.converged
        ? { ...request, statusReasons: undefined }
        : placementRequest(args),
    ) ||
    request.matchUpStatus !== status ||
    (status !== DOUBLE_DEFAULT && status !== DOUBLE_WALKOVER)
  )
    return undefined;
  const draw = { drawDefinition, inContextDrawMatchUps };
  const feeder = indexed(view, request.matchUpId);
  // Both members of a pair share one draw position and one exit.
  if (!feeder || (feeder.matchUpType !== SINGLES && feeder.matchUpType !== DOUBLES && !view.isTeam)) return undefined;
  const edges = winnerClaimEdge(draw, feeder)?.targetMatchUps;
  if (!edges || edges.loserMatchUp?.matchUpId !== feeder.loserMatchUpId) return undefined;
  const opponent = doubleExitOpponent(args, draw, feeder, edges.winnerMatchUp);
  if (!opponent) return undefined;
  const { earnedOpponent } = opponent;
  const pending: Feed[] = [];
  const claim: Claim = { kind: 'exit', status: status === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER };
  // With no winner a double exit sends just its loser claim to a Decider.
  if (edges.winnerMatchUp && !feedsDecider(feeder)) {
    if (edges.winnerMatchUp.structureId !== feeder.structureId && view.drawType !== DOUBLE_ELIMINATION)
      return undefined;
    pending.push({ feeder, match: edges.winnerMatchUp, claim, previous: status, earnedOpponent });
  }
  if (
    edges.loserMatchUp &&
    !retainsFirstMatchBye(args) &&
    acceptsDoubleExit(view, edges.loserMatchUp) &&
    (view.isTeam || !otherLossStands(draw, feeder, edges.loserMatchUp, edges.loserTargetDrawPosition))
  ) {
    if (!edges.loserTargetDrawPosition) return undefined;
    pending.push({
      feeder,
      match: edges.loserMatchUp,
      linked: true,
      position: edges.loserTargetDrawPosition,
      claim:
        view.draw.propagatesByeOnDoubleExit ||
        (!feedsDecider(feeder) && edges.loserMatchUp.hasFedDrawPosition && edges.loserMatchUp.matchUpStatus !== BYE)
          ? { kind: 'bye' }
          : claim,
      previous: status,
    });
  }
  // When both paths meet pending exits, subscribers see the carried exit
  // on the loser link before the winner path's consequences.
  if (args.direction?.converged && !view.draw.propagatesByeOnDoubleExit && edges.loserMatchUp?.sideExitProvenance)
    pending.reverse();
  const winner = edges.winnerMatchUp;
  const receipt = winner && args.direction?.converged && forcedWinnerReceipt(args, winner, feeder);
  if (receipt) {
    const working = args.project?.([receipt]);
    if (!working) return;
    const projected = {
      ...args.view,
      drawDefinition: working.drawDefinition,
      inContextDrawMatchUps: working.inContextDrawMatchUps,
    };
    const arrivals = planDoubleExitArrivals({
      ...args,
      view: projected,
      drawDefinition: working.drawDefinition,
      project: (tail) => args.project?.([receipt, ...tail]),
      force: false,
    });
    return arrivals && [receipt, ...arrivals];
  }
  return pending.length ? projectArrivals(args, draw, pending, args.request.flags.propagateExitStatus) : undefined;
}

/** A produced exit can replace the provisional BYE on its own loser
 * link. Only the opposite position can have passed that BYE. If it
 * carried an exit, retract that exact copy before combining both claims. */
function releaseLinkedBye(
  { draw, view }: Projection,
  match: HydratedMatchUp,
  drawPosition: number,
): OutcomeOp[] | undefined {
  const seat = claimAssignment(draw, match, drawPosition);
  if (
    !seat?.bye ||
    seat.disableLinks ||
    seat.participantId ||
    seat.qualifier ||
    (seat.byeFromPropagation ? match.hasFedDrawPosition : view.isTeam || view.line) ||
    seat.declinedParticipantId ||
    seat.declinedMatchUpId ||
    (match.matchUpStatus !== BYE && !(match.hasFedDrawPosition && match.sideExitProvenance)) ||
    match.winningSide ||
    checkScoreHasValue({ score: match.score })
  )
    return undefined;
  const ops: OutcomeOp[] = [
    { op: 'withdrawBye', structureId: match.structureId, drawPosition, announcesAssignments: false },
  ];
  if (match.matchUpStatus !== BYE) {
    const next = winnerClaimEdge(draw, match)?.targetMatchUps.winnerMatchUp;
    if (
      next?.matchUpStatus === BYE &&
      !next.winningSide &&
      next.drawPositions?.includes(drawPosition) &&
      !next.sideExitProvenance
    )
      ops.push(
        { op: 'clearMatchUpBye', matchUpId: next.matchUpId, drawPosition },
        { op: 'stampUpdatedAt', entity: 'matchUp', id: next.matchUpId },
      );
    return ops;
  }
  return clearReservation(draw, match, drawPosition, ops, view) ? ops : undefined;
}

// Withdraw only what the BYE sent to the final. A player who
// received an automatic win and an exit can each have passed it.
function splitReservation(
  view: OutcomeView | undefined,
  next: HydratedMatchUp,
  mark: SideExitProvenance[string] | undefined,
  other: number | undefined,
  ops: OutcomeOp[],
) {
  if (!other && !mark) return true;
  if (other && !next.drawPositions?.includes(other)) return !mark;
  if (!view || view.isTeam || view.line || checkScoreHasValue({ score: next.score }) || next.loserMatchUpId)
    return false;
  if (next.winnerMatchUpId) {
    const onward = indexed(view, next.winnerMatchUpId);
    const held = next.winningSide && next.sides?.find((s) => s.sideNumber === next.winningSide)?.drawPosition;
    if (
      !held ||
      !onward ||
      onward.winningSide ||
      onward.matchUpStatus !== TO_BE_PLAYED ||
      !onward.drawPositions?.includes(held)
    )
      return false;
    ops.push(
      {
        op: 'setMatchUpDrawPositions',
        matchUpId: onward.matchUpId,
        drawPositions: onward.drawPositions.filter((p): p is number => !!p && p !== held),
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: onward.matchUpId },
    );
  }
  if (!other && next.winningSide) {
    if (
      !mark?.sourceMatchUpId ||
      !next.sideExitProvenance ||
      next.sideExitProvenance[3 - next.winningSide]?.sourceMatchUpId !== mark.sourceMatchUpId
    )
      return false;
    return removeClaims(
      view,
      { match: next, positions: new Set(), sources: new Set([mark.sourceMatchUpId]) },
      ops,
      true,
    );
  }
  const copies = Object.values(next.sideExitProvenance ?? {});
  if (!mark) {
    // The winner arrived via the BYE. The opposite exit stays.
    if (
      !other ||
      !next.winningSide ||
      !copies.some((c) => carriedExitStatus(c) === next.matchUpStatus) ||
      next.sides?.find((s) => s.sideNumber === next.winningSide)?.drawPosition !== other ||
      carriedExitStatus(next.sideExitProvenance?.[3 - next.winningSide]) !== next.matchUpStatus
    )
      return false;
    return removeClaims(view, { match: next, positions: new Set([other]), sources: new Set() }, ops, false);
  }
  const source = mark.sourceMatchUpId;
  if (!source || (!isDoubleExit(next.matchUpStatus) && next.matchUpStatus !== mark.matchUpStatus)) return false;
  // An award decided solely by the relayed exit is withdrawn with
  // that receipt. An entered result never has that losing origin.
  if (next.winningSide) {
    if (copies.length !== 1) return false;
    const side = next.winningSide === 1 ? 2 : 1;
    if (
      next.sides?.find((s) => s.sideNumber === side)?.drawPosition !== other ||
      next.sideExitProvenance?.[side]?.sourceMatchUpId !== source
    )
      return false;
  }
  if (
    !copies.every((c) => !!carriedExitStatus(c)) ||
    !copies.some((c) => c.sourceMatchUpId === source && c.matchUpStatus === mark.matchUpStatus)
  )
    return false;
  return removeClaims(
    view,
    { match: next, positions: new Set(other ? [other] : []), sources: new Set([source]) },
    ops,
    false,
  );
}

function singleExitReceipt(marks: SideExitProvenance[string][]) {
  return marks.length === 1 && !!marks[0]?.sourceMatchUpId && !!marks[0].matchUpStatus;
}

// Release only the position that actually passed a second BYE. An
// empty reservation can end there without a participant travelling on.
function releaseThroughBye(
  draw: ClaimDraw,
  match: HydratedMatchUp,
  next: HydratedMatchUp,
  position: number,
  other: number,
  ops: OutcomeOp[],
) {
  const onward = winnerClaimEdge(draw, next)?.targetMatchUps.winnerMatchUp;
  if (!onward?.drawPositions?.includes(other))
    return (
      !claimAssignment(draw, match, other)?.participantId &&
      (!!onward || !!claimAssignment(draw, match, position)?.byeFromPropagation)
    );
  if (
    onward.structureId !== next.structureId ||
    onward.matchUpStatus !== TO_BE_PLAYED ||
    onward.winningSide ||
    onward.sideExitProvenance
  )
    return false;
  ops.push(
    {
      op: 'setMatchUpDrawPositions',
      matchUpId: onward.matchUpId,
      drawPositions: (onward.drawPositions ?? []).filter((p): p is number => !!p && p !== other),
      releasedDrawPosition: other,
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: onward.matchUpId },
  );
  return undefined;
}

// When two BYEs meet, either of their positions can already be reserved
// downstream. Replace that reservation on the same path. A real player
// who passed the BYE still wins the award, so their position stays put.
export function clearReservation(
  draw: ClaimDraw,
  match: HydratedMatchUp,
  drawPosition: number,
  ops: OutcomeOp[],
  view: OutcomeView,
  replaced = drawPosition,
): boolean {
  const other = match.drawPositions?.find((p) => p && p !== drawPosition);
  const marks = Object.values(match.sideExitProvenance ?? {});
  const mark = marks[0];
  if (marks.length && !singleExitReceipt(marks)) return false;
  const peer = other ? claimAssignment(draw, match, other) : undefined;
  // If the opposite BYE stands, this match is still a BYE. Only
  // its assignment and the exit it relays change.
  if (peer?.bye && mark) return false;
  if (!peer?.bye)
    ops.push({
      op: 'clearMatchUpBye',
      matchUpId: match.matchUpId,
      drawPosition,
      namesContext: true,
      ...(mark?.matchUpStatus && { rederived: { matchUpStatus: mark.matchUpStatus } }),
    });
  const next = winnerClaimEdge(draw, match)?.targetMatchUps.winnerMatchUp;
  if (!next) return !match.winnerMatchUpId;
  if (next.structureId !== match.structureId) return false;
  if (other && peer?.bye) return releasePairedReservation(draw, next, [drawPosition, other], ops, view, replaced);
  if (next.drawPositions?.includes(drawPosition)) return false;
  // An exit can cross an empty seat without advancing a position.
  if (!other || !next.drawPositions?.includes(other)) return splitReservation(view, next, mark, other, ops);
  if (!peer || peer.qualifier) return false;
  if (peer.participantId && !mark && claimAssignment(draw, match, drawPosition)?.byeFromPropagation)
    return holdsPosition(next, peer.participantId, other);
  const copies = Object.values(next.sideExitProvenance ?? {});
  if (next.winningSide || checkScoreHasValue({ score: next.score }))
    return splitReservation(view, next, mark, other, ops);
  if (mark) {
    if (
      copies.length !== 1 ||
      copies[0]?.sourceMatchUpId !== mark.sourceMatchUpId ||
      next.matchUpStatus !== mark.matchUpStatus
    )
      return copies.length === 2 && splitReservation(view, next, mark, other, ops);
  } else if (next.matchUpStatus === BYE && !copies.length) {
    const stopped = releaseThroughBye(draw, match, next, drawPosition, other, ops);
    if (stopped !== undefined) return stopped;
  } else if (
    (copies.length || next.matchUpStatus !== TO_BE_PLAYED) &&
    // An exit on the other path does not follow the departing reservation.
    (copies.length !== 1 ||
      !copies[0]?.matchUpStatus ||
      copies[0].matchUpStatus !== next.matchUpStatus ||
      copies[0].sourceMatchUpId === match.matchUpId ||
      peer.participantId)
  )
    return false;
  if (
    next.matchUpStatus !== BYE &&
    next.winnerMatchUpId &&
    winnerClaimEdge(draw, next)?.targetMatchUps.winnerMatchUp?.drawPositions?.includes(other)
  )
    return false;
  ops.push(
    {
      op: 'setMatchUpDrawPositions',
      matchUpId: next.matchUpId,
      drawPositions: (next.drawPositions ?? []).filter((p): p is number => !!p && p !== other),
      releasedDrawPosition: other,
      ...(mark && { clearsPendingExit: true }),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: next.matchUpId },
  );
  return true;
}

// A reservation can belong to either BYE. Release the old position
// separately. Only the new claim may introduce its replacement.
function releasePairedReservation(
  draw: ClaimDraw,
  next: HydratedMatchUp,
  pair: number[],
  ops: OutcomeOp[],
  view: OutcomeView,
  replaced: number,
) {
  const held = next.drawPositions?.find((p) => p && pair.includes(p));
  if (!held) return true;
  if (next.matchUpStatus !== BYE || next.winningSide || checkScoreHasValue({ score: next.score })) return false;
  if (!clearReservation(draw, next, held, ops, view, replaced)) return false;
  // A BYE can pass the other position through more than one round.
  // Keep only the original position where the player is arriving.
  if (held !== replaced)
    ops.push({
      op: 'setMatchUpDrawPositions',
      matchUpId: next.matchUpId,
      drawPositions: (next.drawPositions ?? []).filter((p): p is number => !!p && p !== held),
      releasedDrawPosition: held,
    });
  return true;
}

function prepareReceiver(projection: Projection, feed: Feed) {
  const { withdrawals, project, ops, visited } = projection;
  // A player returning to a rematch through a BYE already has a Main
  // assignment. Never use a Backdraw position in the other structure.
  if (returningLoser(projection, feed) && feed.claim.kind === 'exit' && feed.claim.participantId) {
    feed.position = crossStructurePosition(projection.draw, feed.feeder, feed.match, feed.claim.participantId);
    if (!feed.position) return false;
  }
  const { position, claim, match } = feed;
  // The losing player can arrive through another match. The award
  // at this seat still belongs to the sole player who was here.
  if (
    !feed.awardWithdrawal &&
    (claim.kind === 'entrant' || (feed.linked && carriesLoser(claim) && !match.loserMatchUpId)) &&
    unopposedAward(projection.view, match, claim.kind === 'entrant')
  )
    feed.awardWithdrawal = [];
  const closing = claim.kind === 'exit' && !claim.participantId;
  const champion =
    claim.kind === 'entrant' && feedsDecider(feed.feeder) && !projection.view.draw.propagatesByeOnDoubleExit;
  let release: OutcomeOp[] | undefined;
  const assignment = position && feed.linked && closedSeat(projection.draw, match, position);
  const arrives =
    !projection.view.isTeam &&
    assignment &&
    !assignment.byeFromPropagation &&
    'participantId' in claim &&
    claim.participantId;
  const paired = feed.linked && claim.kind === 'entrant' && !projection.view.isTeam && match.sides?.every((s) => s.bye);
  if (feed.linked && position && (closing || champion || paired || arrives) && assignment && assignment.bye) {
    release = releaseLinkedBye(projection, match, position);
    if (!release) return false;
  } else {
    release = feed.awardWithdrawal?.length
      ? feed.awardWithdrawal
      : (displacedLoss(projection.draw, projection.view, feed) ??
        supersededLoss(projection.draw, projection.view, match));
  }
  if (release) {
    if (release.some((op) => 'matchUpId' in op && op.matchUpId && visited.has(op.matchUpId))) return false;
    withdrawals.push(...release);
    const working = project?.(withdrawals);
    if (!working) return false;
    projection.draw = working;
    ops.push(...release);
  }
  if (withdrawals.length) {
    const target = projection.draw.inContextDrawMatchUps.find((m) => m.matchUpId === match.matchUpId);
    if (!target) return false;
    feed.match = target;
  }
  return true;
}

// Winner and loser paths can also supply opposite seats of one match.
// Re-read the first placement before combining it with the second. A third
// visit or a second award is unsafe. On the same edge only an open
// reservation can be filled or closed by the actual result.
function joinArrivals(projection: Projection, previous: Receiver | undefined, feed: Feed) {
  if (!previous) return false;
  const first = previous.feed;
  const sameEdge = first.feeder.matchUpId === feed.feeder.matchUpId;
  if (
    sameEdge &&
    !(
      first.claim.kind === 'open' &&
      (first.position === feed.position || feed.previous === DOUBLE_WALKOVER || feed.previous === DOUBLE_DEFAULT)
    )
  )
    return false;
  if (!sameEdge && previous.peer.kind !== 'open') return false;
  // When both BYEs arrive together the first one already reserved
  // the other position. Within the structure that first BYE goes on.
  if (
    sameEdge &&
    feed.claim.kind === 'bye' &&
    first.position === feed.position &&
    feed.previous === BYE &&
    feed.feeder.structureId === feed.match.structureId &&
    !projection.view.isTeam
  ) {
    const other = feed.feeder.drawPositions?.find((p) => p && p !== feed.position);
    if (
      other &&
      projection.ops.some(
        (op) => op.op === 'assignBye' && op.structureId === feed.match.structureId && op.drawPosition === other,
      )
    )
      feed.position = other;
  }
  if (sameEdge && first.position !== feed.position) feed.released = first.position;
  const { released } = feed;
  // Read the other receipt after the reservation leaves. Until then
  // neither feeder holds the old position and it cannot identify a side.
  const ops = [...projection.ops];
  // The Main result can produce an exit in the final, and its loser
  // link can bring the Backdraw champion to meet it in the same call.
  // Include that origin when certifying the pending receipt.
  const { source } = projection;
  if (
    feedsDecider(feed.match) &&
    first.feeder.matchUpId === source.feeder.matchUpId &&
    (source.previous === DOUBLE_DEFAULT || source.previous === DOUBLE_WALKOVER)
  ) {
    ops.unshift({
      op: 'setMatchUpResult',
      matchUpId: source.feeder.matchUpId,
      matchUpStatus: source.previous,
      removesWinningSide: true,
    });
  }
  if (released)
    ops.push({
      op: 'setMatchUpDrawPositions',
      matchUpId: feed.match.matchUpId,
      drawPositions: previous.positions.filter((p) => p !== released),
      releasedDrawPosition: released,
    });
  const working = projection.project?.(ops);
  const match = working?.inContextDrawMatchUps.find((m) => m.matchUpId === feed.match.matchUpId);
  if (!working || !match) return false;
  projection.draw = working;
  // The other path may have supplied the very position which identifies
  // the domestic feeder of a final. Bind both keys on that same draw.
  if (feedsDecider(match))
    projection.view = {
      ...projection.view,
      drawDefinition: working.drawDefinition,
      inContextDrawMatchUps: working.inContextDrawMatchUps,
    };
  feed.match = match;
  return true;
}

function projectReceiver(projection: Projection, feed: Feed, policy: Parameters<typeof receive>[2]) {
  const { arrivals, visited } = projection;
  const id = feed.match.matchUpId;
  const revisit = visited.has(id);
  const first = revisit ? arrivals.get(id) : undefined;
  if (revisit) {
    if (!joinArrivals(projection, first, feed)) return undefined;
    arrivals.delete(id);
  }
  if (!projectAssignment(projection, feed)) return undefined;
  visited.add(id);
  // Re-reading a receiver hydrates a position the other branch placed in
  // this call. Its claim still has to be resolved against the first arrival.
  const placed =
    revisit && !feed.linked && feed.position && projection.assignments.get(feed.match.structureId)?.has(feed.position);
  // Both paths can pass through BYEs. The first brought the player.
  // The second fills the reserved position beside that same player.
  const opposite = first?.feed;
  const throughByes =
    feed.previous === BYE &&
    opposite?.previous === BYE &&
    opposite.claim.kind === 'entrant' &&
    holdsPosition(feed.match, opposite.claim.participantId, opposite.position);
  let projected = !!placed && (feed.claim.kind !== 'bye' || throughByes);
  // A paired BYE entering the final takes a position from the receiving
  // structure. Within a structure the earlier BYE must retain its own position.
  if (placed && !projected && !projection.view.isTeam && !projection.view.line) {
    const target = indexed(projection.view, feed.match.winnerMatchUpId);
    // A provisional reservation can meet the second BYE one round
    // before the crossing. Both arrivals belong to this same projection.
    const final =
      target?.matchUpStatus === BYE && target.structureId === feed.match.structureId
        ? indexed(projection.view, target.winnerMatchUpId)
        : target;
    projected =
      (feed.match.matchUpStatus === BYE &&
        !!target &&
        target.structureId === feed.match.structureId &&
        !target.winningSide) ||
      (!feed.match.winnerMatchUpId &&
        !feed.match.loserMatchUpId &&
        (feed.match.matchUpStatus === BYE || feed.match.matchUpStatus === TO_BE_PLAYED)) ||
      (!!feed.match.sideExitProvenance && !feed.match.winningSide) ||
      (!!final && final.structureId !== feed.match.structureId && feedsDecider(final));
  }
  if (
    feed.originId &&
    feed.claim.kind === 'exit' &&
    feed.claim.participantId &&
    feed.feeder.matchUpStatus === BYE &&
    feed.feeder.winnerMatchUpId === id &&
    holdsPosition(feed.match, feed.claim.participantId, feed.position)
  )
    projected = true;
  const receiver = receive(projection.draw, feed, policy, projected);
  if (!receiver || !resultWrites(projection, receiver)) return undefined;
  if (!revisit && !receiver.result.winner && !receiver.result.onward) arrivals.set(id, receiver);
  return receiver;
}

// A dissolved convergence may still hold an exit straight from a double
// exit. Even pending, it has no loser to send. A relay past a BYE waits.
function pendingLoserByes(draw: ClaimDraw, view: OutcomeView, before: OutcomeView) {
  const feeds: Feed[] = [];
  for (const old of before.inContextDrawMatchUps ?? []) {
    if (!old.loserMatchUpId || !isDoubleExit(old.matchUpStatus)) continue;
    const feeder = indexed(view, old.matchUpId);
    const previous = feeder?.matchUpStatus;
    if (!feeder || feeder.winningSide || (previous !== WALKOVER && previous !== DEFAULTED)) continue;
    const mark = Object.values(feeder.sideExitProvenance ?? {}).find((r) => carriedExitStatus(r));
    const donor = indexed(view, mark?.sourceMatchUpId);
    if (!donor || !isDoubleExit(donor.matchUpStatus)) continue;
    if (donor.winnerMatchUpId !== old.matchUpId && donor.loserMatchUpId !== old.matchUpId) continue;
    const targets = winnerClaimEdge(draw, feeder)?.targetMatchUps;
    const match = targets?.loserMatchUp;
    const position = targets?.loserTargetDrawPosition;
    if (!match || !position || match.matchUpId !== old.loserMatchUpId) return undefined;
    feeds.push({ feeder, match, position, previous, linked: true, provisional: true, claim: { kind: 'bye' } });
  }
  return feeds;
}

export function clearedLoserByes(args: PlanArgs, before: OutcomeView) {
  const { view, drawDefinition } = args;
  if (!drawDefinition || !view.inContextDrawMatchUps) return;
  const draw = { drawDefinition, inContextDrawMatchUps: view.inContextDrawMatchUps };
  const feeds = pendingLoserByes(draw, view, before);
  if (!feeds) return;
  // Clearing either a winner or a double exit can leave just one
  // carried loss. A real player still occupies that side. Only a
  // remaining double exit can owe the next link a replacement BYE.
  if (!feeds.length)
    return (before.existing.winningSide || isDoubleExit(before.existing.matchUpStatus)) &&
      !before.isTeam &&
      !before.line &&
      args.request.matchUpStatus === TO_BE_PLAYED
      ? []
      : undefined;
  return projectArrivals(args, draw, feeds, args.request.flags.propagateExitStatus, before);
}

// The winning player keeps every earned seat. Only the loser arrives
// again, following the same rule used when the result was first entered.
export function repeatedLoserArrival(args: PlanArgs, before: OutcomeView) {
  const { view, drawDefinition, request } = args;
  const { inContextDrawMatchUps } = view;
  const feeder = indexed(view, request.matchUpId);
  const side = request.winningSide;
  const previous = request.matchUpStatus ?? args.write?.matchUpStatus;
  if (!drawDefinition || !inContextDrawMatchUps || !feeder || !side || !previous) return undefined;
  const draw = { drawDefinition, inContextDrawMatchUps };
  const edges = winnerClaimEdge(draw, feeder)?.targetMatchUps;
  const match = edges?.loserMatchUp;
  const position = edges?.loserTargetDrawPosition;
  const loser = player(draw, view, feeder, side === 1 ? 2 : 1);
  if (!loser || !position || !match || match.matchUpId !== feeder.loserMatchUpId) return undefined;
  const claim = loserClaim(previous, loser.participantId, request.flags);
  const byes = pendingLoserByes(draw, view, before);
  if (!byes) return undefined;
  return projectArrivals(
    args,
    draw,
    [{ feeder, match, position, claim, linked: true, previous }, ...byes],
    request.flags.propagateExitStatus,
    before,
  );
}

// A carried loser returning through a BYE meets the Main winner again.
// Seat both finalists using the loss count on the projected final.
function returnedFinalists(projection: Projection, receiver: Receiver, landing?: LandingView) {
  const { ops } = projection;
  const { feed, result } = receiver;
  const matchUpId = feed.match.matchUpId;
  const matchUpStatus = result.status;
  const winningSide = result.winner;
  if (!winningSide) return false;
  // On a pending award, the placement itself resolves the final. Project
  // both players before the win so the rematch uses their prior losses.
  const pending = isRecordedHere(feed.match) && !projection.view.isTeam;
  const at = ops.findIndex((op) =>
    pending
      ? op.op === 'setMatchUpDrawPositions' && op.matchUpId === matchUpId && op.awardedSide === winningSide
      : op.op === 'setMatchUpResult' && op.matchUpId === matchUpId,
  );
  if (at < 0) return false;
  const before = ops.slice(0, at);
  const placement = ops[at];
  if (placement.op === 'setMatchUpDrawPositions') before.push({ ...placement, awardedSide: undefined });
  const final = landing?.(before, matchUpId, matchUpStatus)?.view;
  if (!final) return false;
  const flags = { propagateRetirementAsExit: false };
  const direction = planDirection({ matchUpId, matchUpStatus, winningSide, flags }, final, 'winner');
  const write = { matchUpStatus, winningSide, scoredTime: false };
  if (
    !direction?.decider ||
    (!pending && direction.decider.matchUpStatus !== DEAD_RUBBER) ||
    !deciderSeats(final, write, direction)
  )
    return false;
  ops.push(...freshDeciderOps(final, write, direction));
  return true;
}

// The two links to a rematch reserve nothing while the final is waiting.
// Inspect the surviving feed after the other branch has had a chance to
// close the final or supply a champion in this same call.
function prematureDeciderBye({ arrivals, view }: Projection, feed: Feed) {
  const { feeder, previous } = feed;
  if (!feed.linked || feed.claim.kind !== 'bye' || !feedsDecider(feeder)) return false;
  if (previous !== WALKOVER && previous !== DEFAULTED) return false;
  if (!view.draw.propagatesByeOnDoubleExit) return true;

  // The default policy still serves a closed route, including a pair
  // of BYEs. A BYE facing an open Backdraw seat has no winner yet.
  const source = arrivals.get(feeder.matchUpId)?.feed.feeder;
  const backdraw = source?.loserMatchUpId && arrivals.get(source.loserMatchUpId);
  return (
    !!backdraw &&
    backdraw.feed.match.hasFedDrawPosition &&
    backdraw.feed.match.winnerMatchUpId === feeder.matchUpId &&
    backdraw.peer.kind === 'open'
  );
}

// A BYE can already have carried a double exit through the empty
// place. An exiting player filling that place replaces the reason
// on the same side. The opponent keeps both the win and the advance.
function replacesEmptyExit(projection: Projection, feed: Feed) {
  const { match, feeder, position, claim, originId } = feed;
  if (
    !position ||
    !originId ||
    claim.kind !== 'exit' ||
    !claim.participantId ||
    feeder.matchUpStatus !== BYE ||
    !match.winningSide ||
    match.tieMatchUps ||
    match.loserMatchUpId ||
    checkScoreHasValue({ score: match.score })
  )
    return false;
  const side = match.winningSide === 1 ? 2 : 1;
  const prior = match.sideExitProvenance?.[side];
  if (
    !prior ||
    !isDoubleExit(prior.previousMatchUpStatus) ||
    prior.matchUpStatus !== match.matchUpStatus ||
    !match.sides?.some((s) => s.sideNumber === side && s.drawPosition === position && !s.participantId) ||
    !Object.values(feeder.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId === prior.sourceMatchUpId)
  )
    return false;
  const key = projection.view.retainedReceiptKey?.(match, side);
  const provenance = receipt(projection, { feed, positions: positionsOf(match), side });
  if (!key || !provenance?.[key]) return false;
  const { matchUpId, winningSide } = match;
  projection.ops.push(
    {
      op: 'setMatchUpResult',
      matchUpId,
      winningSide: winningSide === 1 ? 1 : 2,
      matchUpStatus: claim.status,
      retainedExitPlanned: true,
    },
    { op: 'mergeSideExitProvenance', matchUpId, provenance },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  );
  return true;
}

// A repeated exit can reach the same closed seat after the withdrawal
// took back its old receipt. Restore only the claim for this feeder.
function holdsManualBye(projection: Projection, { linked, match, position, feeder, claim, previous }: Feed) {
  if (!linked || !position || claim.kind !== 'exit' || projection.view.isTeam || match.matchUpStatus !== BYE)
    return false;
  const seat = claimAssignment(projection.draw, match, position);
  if (!seat?.bye || seat.byeFromPropagation) return false;
  const prior = indexed(projection.before ?? projection.corrected ?? projection.view, match.matchUpId);
  const carriedHere = Object.values(prior?.sideExitProvenance ?? {}).some(
    (mark) => mark.sourceMatchUpId === feeder.matchUpId,
  );
  if (claim.participantId) return !match.winnerMatchUpId;
  if (feeder.structureId && (previous === DOUBLE_WALKOVER || previous === DOUBLE_DEFAULT) && carriedHere) {
    const key = feederReceiptKey('loser', feeder.structureId, feeder.matchUpId);
    const entry = { matchUpStatus: claim.status, previousMatchUpStatus: previous, sourceMatchUpId: feeder.matchUpId };
    projection.ops.push(
      { op: 'mergeSideExitProvenance', matchUpId: match.matchUpId, provenance: { [key]: entry } },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: match.matchUpId },
    );
    return true;
  }
  return indexed(projection.view, match.winnerMatchUpId)?.matchUpStatus === BYE;
}

function prepareArrival(projection: Projection, feed: Feed) {
  if (replacesEmptyExit(projection, feed)) {
    projection.visited.add(feed.match.matchUpId);
    return 'skip';
  }
  // An occupied or previously closed rematch needs its own withdrawal.
  if (prematureDeciderBye(projection, feed)) return unusedDecider(feed.feeder, feed.match) ? 'skip' : undefined;
  if (holdsManualBye(projection, feed)) return 'skip';
  if (!prepareReceiver(projection, feed)) return undefined;
  const { claim, position, match } = feed;
  // A position can pass through a run of byes before a new claim
  // confirms its arrival. A second arrival does not send it on twice.
  if (
    !feed.linked &&
    !projection.view.isTeam &&
    position &&
    claim.kind === 'entrant' &&
    match.matchUpStatus === TO_BE_PLAYED &&
    !match.sideExitProvenance &&
    holdsPosition(match, claim.participantId, position)
  )
    return 'skip';
  // The other loser already holds the only place beside a hand BYE.
  // An automatic BYE cannot displace that player at the end of a link.
  if (
    (claim.kind === 'bye' || claim.kind === 'exit') &&
    feed.linked &&
    !projection.view.isTeam &&
    projection.view.draw.propagatesByeOnDoubleExit &&
    otherLossStands(projection.draw, feed.feeder, match, position)
  )
    return 'skip';
  if (
    claim.kind === 'bye' &&
    position &&
    claimAssignment(projection.draw, match, position)?.bye &&
    (match.matchUpStatus === BYE ||
      (!projection.view.isTeam &&
        feed.linked &&
        match.matchUpStatus === TO_BE_PLAYED &&
        !match.winningSide &&
        !claimAssignment(projection.draw, match, position)?.byeFromPropagation)) &&
    // A provisional open seat can become the BYE of the other path.
    (feed.linked || !feed.provisional)
  ) {
    if (
      feed.linked &&
      !match.winnerMatchUpId &&
      !claimAssignment(projection.draw, match, position)?.byeFromPropagation &&
      Object.values(match.sideExitProvenance ?? {}).some((m) => m.sourceMatchUpId === feed.feeder.matchUpId) &&
      !removeClaims(
        projection.view,
        { match, positions: new Set(), sources: new Set([feed.feeder.matchUpId]) },
        projection.ops,
        true,
      )
    )
      return;
    return 'skip';
  }
  return 'receive';
}

function finishAward(projection: Projection, receiver: Receiver, landing?: LandingView) {
  const { view, ops } = projection;
  const { feed } = receiver;
  const { match } = feed;
  if (!receiver.result.winner) return 'follow';
  const pending = !view.isTeam && isRecordedHere(match);
  if ((pending && feedsDecider(match)) || returningLoser(projection, feed)) {
    if (!returnedFinalists(projection, receiver, landing)) return 'invalid';
    return 'done';
  }
  // An odd round waits for selection even if it has a loser link.
  if (pending && view.draw.luckyBased) {
    const awarded = landing?.(ops, match.matchUpId, receiver.result.status)?.view;
    if (!awarded) return 'invalid';
    if (awarded.targets.luckyPreFeed) return 'done';
  }
  return 'follow';
}

function arrivalPolicy(view: OutcomeView, propagateExitStatus?: boolean, previous?: OutcomeView) {
  return {
    propagateExitStatus,
    doubleExitPropagateBye: view.draw.propagatesByeOnDoubleExit,
    carryReasonPastBye: !view.isTeam && !view.line,
    pendingBye: !view.isTeam && !view.teamsAsPlayers && !view.line && view.participants.requireForScoring,
    teamsAsPlayers: view.teamsAsPlayers,
    firstArrival: !previous && !view.existing.winningSide,
  };
}

/** the result replaced was won by the same player */
function entersWinnerAgain({ claim }: Feed, corrected?: OutcomeView) {
  const side = corrected?.existing.winningSide as 1 | 2 | undefined;
  if (!corrected || corrected.isTeam || !side || claim.kind !== 'entrant') return false;
  return claim.participantId === corrected.targets.sideParticipantIds[side];
}

export function projectArrivals(
  { view, project, landing, corrected }: Pick<PlanArgs, 'view' | 'project' | 'landing' | 'corrected'>,
  draw: ClaimDraw,
  pending: Feed[],
  propagateExitStatus?: boolean,
  before?: OutcomeView,
): OutcomeOp[] | undefined {
  const first = pending[0];
  const meeting = pending.find((feed) => feed.awardWithdrawal)?.match.matchUpId;
  const double = first.previous === DOUBLE_WALKOVER || first.previous === DOUBLE_DEFAULT;
  const projection: Projection = {
    before,
    draw,
    view,
    source: first,
    visited: new Set([first.feeder.matchUpId]),
    arrivals: new Map(),
    corrected: entersWinnerAgain(first, corrected) ? corrected : undefined,
    assignments: new Map(),
    withdrawals: [],
    project,
    ops: [],
  };
  const { ops, visited } = projection;
  const policy = arrivalPolicy(view, propagateExitStatus, before ?? corrected);
  // If both finish at a BYE, the two placements settle the result
  // without awarding a match or sending either player any further.
  const terminalByes =
    !view.isTeam &&
    !view.line &&
    pending.length === 2 &&
    pending.every(({ claim, match }) => claim.kind === 'entrant' && !match.winnerMatchUpId && cleanByeHome(match));
  let awarded = false;
  while (pending.length) {
    const feed = pending.shift()!;
    const action = prepareArrival(projection, feed);
    if (!action) return undefined;
    draw = projection.draw;
    if (action === 'skip') continue;
    const { match } = feed;
    const receiver = projectReceiver(projection, feed, policy);
    if (!receiver) return undefined;
    draw = projection.draw;
    if (receiver.result.winner && receiver.result.status === match.matchUpStatus) awarded = true;
    const actionAfter = finishAward(projection, receiver, landing);
    if (actionAfter === 'invalid') return;
    if (actionAfter === 'done') continue;
    const next = outgoing(projection, receiver, double);
    if (!next) return undefined;
    if (!withinCarryLimit(feed, next)) return undefined;
    scheduleArrivals(pending, receiver, next, view, feedsDecider(receiver.feed.match));
    if (feed.linked && (feed.claim.kind !== 'exit' || feed.claim.participantId))
      ops.push({ op: 'announcePositionAssignments', structureId: match.structureId });
  }
  if (
    !double &&
    !terminalByes &&
    (view.isTeam || !view.draw.storesEdges || view.draw.luckyBased) &&
    awardDraws.has(view.drawType) &&
    first.previous === COMPLETED &&
    (!awarded || (view.drawType !== PLAYOFF && ops.some((op) => op.op === 'setMatchUpResult' || op.op === 'assignBye')))
  )
    return undefined;
  if (
    !intactFeeds(meeting, draw, first, visited, view.draw.storesEdges, !!view.draw.luckyBased && !view.isTeam) ||
    !certifiedAssignments(projection)
  )
    return undefined;
  return ops;
}

export type LandingService = { ops: OutcomeOp[]; touched: string[] };
type Convergence = { matchUpId: string; prefix: OutcomeOp[]; matchUpStatus: MatchUpStatusUnion };

/** A convergence has no individual loser. Its loser link gets the collapsed
 * exit, even if the last arrival was a default. Read both targets on the
 * projected draw, using the same receiver rules as a first double exit. */
export function convergedLoser(
  { matchUpId, prefix, matchUpStatus }: Convergence,
  landing?: LandingView,
): LandingService | undefined {
  const read = (extra: OutcomeOp[]) => landing?.([...prefix, ...extra], matchUpId, matchUpStatus);
  const projected = read([]);
  if (!projected) return undefined;
  const { view, working } = projected;
  const { loserLink, loserTargetDrawPosition: position, loserMatchUpId, winnerMatchUpId } = view.targets;
  const feeder = indexed(view, matchUpId);
  const match = indexed(view, loserMatchUpId);
  const none = { ops: [], touched: [] };
  if (!match || match.matchUpId === winnerMatchUpId) return none;
  if (!feeder || !position || !loserLink || match.structureId === feeder.structureId || view.isTeam) return undefined;
  if (loserLink.linkCondition)
    return loserLink.linkCondition === FIRST_MATCHUP && !feeder.drawPositions?.some(Boolean) ? none : undefined;
  if (Object.values(match.sideExitProvenance ?? {}).some((mark) => mark?.sourceMatchUpId === matchUpId)) return none;
  const claim: Claim = match.hasFedDrawPosition
    ? { kind: 'bye' }
    : { kind: 'exit', status: matchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER };
  const feed = { feeder, match, position, linked: true, previous: matchUpStatus, claim };
  const ops = projectArrivals({ view, project: (extra) => read(extra)?.working }, working, [feed]);
  if (!ops) return undefined;
  const touched = ops.flatMap((op) => ('matchUpId' in op && op.matchUpId ? [op.matchUpId] : []));
  return { ops, touched: [...new Set(touched)] };
}

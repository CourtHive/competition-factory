import { isDoubleExit } from '@Validators/isExit';
import { sideDrawPosition, teamWaits } from './planShared';
import { getTargetMatchUp } from '@Query/matchUps/getTargetMatchUp';
import { feederReceiptKey, sideOfWinnerFeederKey } from '@Helpers/drawTopology/feederReceipts';
import { collapseDoubleExitStatus } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { getDrawPositionSideNumber } from '@Query/matchUps/getDrawPositionSides';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import type { DrawDefinition, MatchUpStatusUnion } from '@Types/tournamentTypes';
import type { DirectionPlan, OutcomeFlags, OutcomeView } from '../types';
import type { OutcomeOp } from '../ops';
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  BYE,
  INCOMPLETE,
  CANCELLED,
  ABANDONED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/** A qualifying winner awaiting placement and an award to a qualifier awaiting a
 * name both stop here. Neither may consume an automatic or a second direction. */
export function awaitsPlacement(view: OutcomeView, direction: DirectionPlan | undefined, place: 'link' | 'qualifier') {
  const { targets, existing } = view;
  // the lines played before the deciding one leave their dual in progress
  const open = existing.matchUpStatus === TO_BE_PLAYED || (view.isTeam && existing.matchUpStatus === IN_PROGRESS);
  if (targets.loserMatchUpId || existing.winningSide || !open) return false;
  if (direction?.winner || direction?.loser || direction?.produced || direction?.converged || direction?.decider)
    return false;
  if (place === 'qualifier') return !targets.winnerLink;
  return !!direction && !targets.winner && !!targets.winnerLink && !view.draw.autoPlacesQualifiers;
}

/** A participant holds a seat only at the claimed draw position. */
export function holdsPosition(
  matchUp: HydratedMatchUp | undefined,
  participantId?: string,
  position?: number,
): boolean {
  return (
    !!participantId &&
    !!position &&
    !!matchUp?.sides?.some((side) => side.participantId === participantId && side.drawPosition === position)
  );
}

export function hasSourceOrigin(matchUps: HydratedMatchUp[], sourceId: string): boolean {
  return matchUps.some((matchUp) =>
    Object.values(matchUp.sideExitProvenance ?? {}).some((origin) => origin?.sourceMatchUpId === sourceId),
  );
}

/** An exit carried earlier stays with its loser. The new caller's flag applies only
 * to a fresh exit, including a director's decision recorded at this match. */
export function carriesOn(matchUp: HydratedMatchUp, propagateExitStatus?: boolean) {
  if (matchUp.sideExitProvenance && !isRecordedHere(matchUp)) return isPropagatedExit({ matchUp });
  return !!propagateExitStatus;
}

export type ClaimDraw = { drawDefinition: DrawDefinition; inContextDrawMatchUps: HydratedMatchUp[] };

export function claimEdges(draw: ClaimDraw, matchUp: HydratedMatchUp) {
  return positionTargets({ ...draw, matchUpId: matchUp.matchUpId, inContextMatchUp: matchUp, asReferences: true });
}

// A BYE can carry an empty reservation through several rounds. Check the
// link at the place where the position entered, not just the last feeder.
export function reservedForArrival(view: OutcomeView, entry: HydratedMatchUp, position: number): boolean {
  const { drawDefinition, inContextDrawMatchUps } = view;
  if (!drawDefinition || !inContextDrawMatchUps) return true;
  if (!drawDefinition.links?.some((link) => link.target.structureId === entry.structureId)) return false;
  const path = new Set(
    inContextDrawMatchUps
      .filter((m) => !m.collectionId && m.structureId === entry.structureId && m.drawPositions?.includes(position))
      .map((m) => m.matchUpId),
  );
  return inContextDrawMatchUps.some((from) => {
    if (from.collectionId || from.structureId === entry.structureId) return false;
    const loser = from.loserMatchUpId && path.has(from.loserMatchUpId);
    const winner = from.winnerMatchUpId && path.has(from.winnerMatchUpId);
    if (!loser && !winner) return false;
    const { targetMatchUps } = claimEdges({ drawDefinition, inContextDrawMatchUps }, from);
    return !!(
      (loser && targetMatchUps?.loserTargetDrawPosition === position) ||
      (winner && targetMatchUps?.winnerTargetDrawPosition === position)
    );
  });
}

// A position a winner brought from the same structure belongs to that
// side even while its participant is missing. A vacant link seat does not.
export function earnedPosition(draw: ClaimDraw, match: HydratedMatchUp, position: number, feeder?: HydratedMatchUp) {
  const feeders = feeder ? [feeder] : draw.inContextDrawMatchUps;
  return feeders.some(
    (from) =>
      !from.collectionId &&
      from.structureId === match.structureId &&
      !!from.winningSide &&
      from.sides?.some((side) => side.sideNumber === from.winningSide && side.drawPosition === position) &&
      (from.winnerMatchUpId ?? claimEdges(draw, from).targetMatchUps?.winnerMatchUp?.matchUpId) === match.matchUpId,
  );
}

export function earnedWhenOpen(view: OutcomeView, match?: HydratedMatchUp, position?: number) {
  const { drawDefinition, inContextDrawMatchUps } = view;
  return !!(
    match &&
    position &&
    !view.participants.requireForScoring &&
    drawDefinition &&
    inContextDrawMatchUps &&
    earnedPosition({ drawDefinition, inContextDrawMatchUps }, match, position)
  );
}

// A numbered position can lose without a name. A double exit supplies
// no loser, even if the receiving structure has a number ready for one.
export function unnamedLocalLoser(view: OutcomeView) {
  const { existing, targets, drawDefinition, inContextDrawMatchUps } = view;
  const side = existing.winningSide;
  const position = side && sideDrawPosition(view, side === 1 ? 2 : 1);
  if (!position || targets.winnerLink || !drawDefinition || !inContextDrawMatchUps) return false;
  return !inContextDrawMatchUps.some((from) => {
    if (from.collectionId || !from.loserMatchUpId || !isDoubleExit(from.matchUpStatus)) return false;
    const edges = claimEdges({ drawDefinition, inContextDrawMatchUps }, from).targetMatchUps;
    return (
      edges?.loserMatchUp?.structureId === targets.source.structureId && edges?.loserTargetDrawPosition === position
    );
  });
}

// A manually closed seat no longer receives its link. The stored
// edge still names the match, so prove which assignment disabled it.
export function closedLoss(draw: ClaimDraw, feeder: HydratedMatchUp) {
  if (!feeder.loserMatchUpId || feeder.tieMatchUps || feeder.collectionId) return false;
  const targetLink = claimEdges(draw, feeder).targetLinks?.loserTargetLink;
  const target = draw.inContextDrawMatchUps.find((m) => m.matchUpId === feeder.loserMatchUpId);
  if (!target || !targetLink || targetLink.target.structureId !== target.structureId) return false;
  const sourceRoundMatchUpCount = draw.inContextDrawMatchUps.filter(
    (m) => m.structureId === feeder.structureId && !m.collectionId && m.roundNumber === feeder.roundNumber,
  ).length;
  const { disabledDrawPosition } = getTargetMatchUp({
    ...draw,
    sourceRoundMatchUpCount,
    targetLink,
    sourceRoundPosition: feeder.roundPosition,
  });
  return (
    !!disabledDrawPosition &&
    !!target.drawPositions?.includes(disabledDrawPosition) &&
    !!claimAssignment(draw, target, disabledDrawPosition)?.bye
  );
}

export function otherLossStands(draw: ClaimDraw, feeder: HydratedMatchUp, target: HydratedMatchUp, position?: number) {
  if (!position || target.matchUpStatus !== BYE || target.tieMatchUps) return false;
  const player = claimAssignment(draw, target, position)?.participantId;
  const opposite = target.sides?.find((s) => s.bye && s.drawPosition !== position)?.drawPosition;
  if (!player || !opposite || claimAssignment(draw, target, opposite)?.byeFromPropagation) return false;
  // A different feeder's loser used the only open place beside a hand
  // BYE. The same position may already have passed an earlier BYE.
  const next = winnerClaimEdge(draw, target)?.targetMatchUps.winnerMatchUp;
  return draw.inContextDrawMatchUps.some(
    (m) =>
      m.matchUpId !== feeder.matchUpId &&
      m.winningSide &&
      m.sides?.some((s) => s.sideNumber !== m.winningSide && s.participantId === player) &&
      (m.loserMatchUpId === target.matchUpId ||
        (next?.matchUpStatus === BYE &&
          next.drawPositions?.includes(position) &&
          m.loserMatchUpId === next.matchUpId &&
          next.sides?.some((s) => s.bye && s.drawPosition !== position))),
  );
}

/** Resolve the assignment in the owning structure separately from the side exposed by a match. */
export function claimAssignment(draw: ClaimDraw, match: HydratedMatchUp, position: number) {
  return getPositionAssignments({
    drawDefinition: draw.drawDefinition,
    structureId: match.structureId,
  }).positionAssignments.find((seat) => seat.drawPosition === position);
}

/** The winner's actual receiving match must agree with the stored edge and its structure link. */
export function winnerClaimEdge(draw: ClaimDraw, match: HydratedMatchUp) {
  const edges = claimEdges(draw, match);
  if (!edges.targetMatchUps) return undefined;
  const next = edges.targetMatchUps.winnerMatchUp;
  if (next?.matchUpId !== match.winnerMatchUpId) return undefined;
  const link = edges.targetLinks.winnerTargetLink;
  if (
    next &&
    (link
      ? link.source.structureId !== match.structureId || link.target.structureId !== next.structureId
      : next.structureId !== match.structureId || next.roundNumber !== (match.roundNumber ?? 0) + 1)
  )
    return undefined;
  return edges;
}

/** Recover the feeder and its first actual landing for a named exit. A double exit can feed either branch. */
export function exitOriginLanding(
  draw: ClaimDraw,
  receiver: HydratedMatchUp,
  side: number,
  branch: 'winner' | 'loser',
) {
  const mark = receiver.sideExitProvenance?.[side];
  if (!mark?.sourceMatchUpId || !mark.matchUpStatus || mark.matchUpStatus !== receiver.matchUpStatus) return undefined;
  const donor = draw.inContextDrawMatchUps.find((match) => match.matchUpId === mark.sourceMatchUpId);
  // Older BYE relays repeated the carried walkover in both fields.
  // The named retirement must still prove the losing player's path.
  const retired =
    branch === 'loser' &&
    !receiver.tieMatchUps &&
    !receiver.collectionId &&
    donor?.matchUpStatus === RETIRED &&
    mark.previousMatchUpStatus === WALKOVER &&
    mark.matchUpStatus === WALKOVER;
  if (!donor || (!retired && donor.matchUpStatus !== mark.previousMatchUpStatus)) return undefined;
  const edges = claimEdges(draw, donor).targetMatchUps;
  const landing = branch === 'winner' ? edges?.winnerMatchUp : edges?.loserMatchUp;
  if (!landing || landing.matchUpId !== (branch === 'winner' ? donor.winnerMatchUpId : donor.loserMatchUpId))
    return undefined;
  const targetPosition = branch === 'winner' ? edges?.winnerTargetDrawPosition : edges?.loserTargetDrawPosition;
  return { donor, landing, mark, targetPosition };
}

/** The mark on the opposite side must still be supplied by the named feeder, including every intervening BYE.
 * A single exit travels with its actual losing participant. A double exit sends a claim without an occupant. */
function supportedExit(
  draw: ClaimDraw,
  receiver: HydratedMatchUp,
  side: number,
  sourceId: string,
  pendingBye?: boolean,
) {
  const mark = receiver.sideExitProvenance?.[side];
  if (!mark || mark.sourceMatchUpId === sourceId || Object.keys(receiver.sideExitProvenance ?? {}).length !== 1)
    return false;
  const prior = mark.previousMatchUpStatus;
  const double = prior === DOUBLE_DEFAULT || prior === DOUBLE_WALKOVER;
  const effective =
    { [DOUBLE_DEFAULT]: DEFAULTED, [DOUBLE_WALKOVER]: WALKOVER, [RETIRED]: WALKOVER }[prior ?? ''] ?? prior;
  if (effective !== receiver.matchUpStatus) return false;
  const donorMatch = draw.inContextDrawMatchUps.find((m) => m.matchUpId === mark.sourceMatchUpId);
  // An award against the only player can become a BYE when the
  // missing opponent never arrives. The receipt still names that
  // match. Prove the same player carried it over every winner link.
  if (pendingBye && donorMatch?.matchUpStatus === BYE && prior === mark.matchUpStatus && !receiver.winningSide) {
    const carrier = receiver.sides?.find((s) => s.sideNumber === side);
    if (
      !carrier?.participantId ||
      !carrier.drawPosition ||
      !donorMatch.sides?.some((s) => s.bye) ||
      !donorMatch.sides.some(
        (s) => s.drawPosition === carrier.drawPosition && s.participantId === carrier.participantId,
      ) ||
      Object.keys(donorMatch.sideExitProvenance ?? {}).length !== 1 ||
      !draw.inContextDrawMatchUps.some((m) => m.loserMatchUpId === donorMatch.matchUpId)
    )
      return false;
    const origin = { donor: donorMatch, landing: donorMatch, mark, targetPosition: undefined };
    return !!exitOriginRelays(draw, origin, receiver, carrier.participantId)?.length;
  }
  const viaWinner =
    double &&
    (donorMatch?.structureId === receiver.structureId ||
      donorMatch?.winnerMatchUpId === receiver.matchUpId ||
      draw.inContextDrawMatchUps.some(
        (m) =>
          m.matchUpId === donorMatch?.winnerMatchUpId &&
          m.matchUpStatus === BYE &&
          m.winnerMatchUpId === receiver.matchUpId,
      ));
  const origin = exitOriginLanding(draw, receiver, side, viaWinner ? 'winner' : 'loser');
  if (!origin) return false;
  const carrier = receiver.sides?.find((s) => s.sideNumber === side);
  const { donor } = origin;
  // A one-position double exit is itself a convergence. Its label cannot identify
  // the missing entrant if the receipts that account for both exits were stripped.
  if (
    double &&
    donor.drawPositions?.filter(Boolean).length === 1 &&
    Object.keys(donor.sideExitProvenance ?? {}).length !== 2
  )
    return false;
  const reserved = origin.targetPosition && claimAssignment(draw, origin.landing, origin.targetPosition);
  const besideBye =
    reserved &&
    reserved.bye &&
    !reserved.byeFromPropagation &&
    origin.landing.matchUpStatus === BYE &&
    !!carrier?.participantId &&
    origin.landing.sides?.some(
      (s) =>
        s.participantId === carrier.participantId &&
        s.drawPosition === carrier.drawPosition &&
        s.drawPosition !== origin.targetPosition,
    );
  if (
    double
      ? donor.winningSide || (carrier?.participantId && !besideBye)
      : !donor.winningSide ||
        !carrier?.participantId ||
        donor.sides?.find((s) => s.sideNumber === 3 - donor.winningSide!)?.participantId !== carrier.participantId ||
        (origin.targetPosition !== carrier.drawPosition && !besideBye)
  )
    return false;
  // A team arriving through a single BYE can leave its only receipt on
  // the receiver. The donor, its loser and the position are proven above.
  if (
    receiver.tieMatchUps &&
    !double &&
    carrier?.participantId &&
    !origin.landing.sideExitProvenance &&
    origin.landing.matchUpStatus === BYE &&
    !origin.landing.winningSide &&
    origin.landing.sides?.some((s) => s.bye) &&
    origin.landing.sides?.some(
      (s) => s.participantId === carrier.participantId && s.drawPosition === carrier.drawPosition,
    ) &&
    winnerClaimEdge(draw, origin.landing)?.targetMatchUps.winnerMatchUp?.matchUpId === receiver.matchUpId
  )
    return true;
  return !!exitOriginRelays(draw, origin, receiver, carrier?.participantId, !!besideBye);
}

type ExitOrigin = NonNullable<ReturnType<typeof exitOriginLanding>>;
type OriginRelay = {
  match: HydratedMatchUp;
  markedSide: number;
  edge: NonNullable<ReturnType<typeof winnerClaimEdge>>;
};

/** Trace an existing claim from its actual landing to the receiver. A topology edge alone carries no
 * exit. Each intervening BYE must still name the donor, status and carrier on the marked side. */
export function exitOriginRelays(
  draw: ClaimDraw,
  origin: ExitOrigin,
  receiver: HydratedMatchUp,
  carrierId?: string,
  besideBye = false,
) {
  const relays: OriginRelay[] = [];
  let match: HydratedMatchUp | undefined = origin.landing;
  while (match && match.matchUpId !== receiver.matchUpId) {
    const relay = match;
    if (
      relays.some((step) => step.match.matchUpId === relay.matchUpId) ||
      relay.matchUpStatus !== BYE ||
      relay.winningSide
    )
      return undefined;
    const marked = Object.entries(relay.sideExitProvenance ?? {}).find(
      ([key, entry]) =>
        entry?.sourceMatchUpId === origin.donor.matchUpId &&
        entry.matchUpStatus === origin.mark.matchUpStatus &&
        entry.previousMatchUpStatus === origin.mark.previousMatchUpStatus &&
        (relay.sides?.find((s) => s.sideNumber === Number(key))?.participantId === carrierId ||
          (besideBye &&
            relay === origin.landing &&
            relay.sides?.some(
              (s) => s.sideNumber === Number(key) && s.bye && s.drawPosition === origin.targetPosition,
            ))),
    );
    const edge = winnerClaimEdge(draw, relay);
    if (!marked || !edge) return undefined;
    relays.push({ match: relay, markedSide: Number(marked[0]), edge });
    match = edge.targetMatchUps.winnerMatchUp;
  }
  return match ? relays : undefined;
}

type Side = 1 | 2;
type Exit = typeof WALKOVER | typeof DEFAULTED;

export type Claim =
  | { kind: 'entrant'; participantId: string }
  | { kind: 'exit'; status: Exit; participantId?: string; reason?: string }
  | { kind: 'open' | 'bye' | 'qualifier' | 'position' };

export type Resolution = {
  status: MatchUpStatusUnion;
  winner?: Side;
  /** Only this claim may cross the winner link. A BYE has no winningSide. */
  onward?: Claim;
  loser?: Claim;
};

type Policy = Pick<OutcomeFlags, 'propagateExitStatus'> & {
  doubleExitPropagateBye?: boolean;
  carryReasonPastBye?: boolean;
  pendingBye?: boolean;
  teamsAsPlayers?: true;
  firstArrival?: boolean;
};
type Stored = { matchUpStatus?: MatchUpStatusUnion; winningSide?: number; scoreHasValue?: boolean };

function throughBye(other: Claim): Resolution {
  const onward = other.kind === 'entrant' || other.kind === 'exit' ? other : undefined;
  return { status: BYE, ...(onward && { onward }), loser: { kind: 'bye' } };
}

function meetExits(a: Exit, b: Exit, policy: Policy): Resolution {
  const status = collapseDoubleExitStatus([a, b]);
  const onward: Claim = { kind: 'exit', status: status === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER };
  return { status, onward, loser: policy.doubleExitPropagateBye === false ? onward : { kind: 'bye' } };
}

function opposed(
  exit: Extract<Claim, { kind: 'exit' }>,
  other: Claim,
  side: Side,
  stored: Stored,
  policy: Policy,
): Resolution {
  if (other.kind === 'exit') return meetExits(exit.status, other.status, policy);
  const { status, participantId } = exit;
  if (other.kind === 'qualifier' && stored.winningSide === side && stored.matchUpStatus === status)
    return { status, winner: side };
  // A produced exit has no loser. Reserve the linked seat even while its winner is pending.
  if (other.kind !== 'entrant' && other.kind !== 'position')
    return participantId ? { status } : { status, loser: { kind: 'bye' } };
  if (!participantId) return { status, winner: side, onward: other, loser: { kind: 'bye' } };
  const loser: Claim = policy.propagateExitStatus ? exit : { kind: 'entrant', participantId };
  return { status, winner: side, onward: other, loser };
}

function entitlement(left: Claim, right: Claim, stored: Stored, policy: Policy): Resolution {
  if (left.kind === 'bye') return throughBye(right);
  if (right.kind === 'bye') return throughBye(left);
  if (left.kind === 'exit') return opposed(left, right, 2, stored, policy);
  if (right.kind === 'exit') return opposed(right, left, 1, stored, policy);
  return { status: TO_BE_PLAYED };
}

/** Resolve the two sides together. An outstanding award needs evidence on the exiting side.
 * This entry point cannot revoke a decision or replace a score. A reserved qualifier can hold
 * the award but nobody travels on its behalf. */
export function resolveReceiver(left: Claim, right: Claim, stored: Stored, policy: Policy): Resolution | undefined {
  if (stored.scoreHasValue || !stored.matchUpStatus) return undefined;
  if (
    'participantId' in left &&
    left.participantId &&
    'participantId' in right &&
    left.participantId === right.participantId
  )
    return undefined;
  const result = entitlement(left, right, stored, policy);
  if (stored.winningSide && result.winner !== stored.winningSide) return undefined;
  if (stored.matchUpStatus === TO_BE_PLAYED || stored.matchUpStatus === result.status) return result;
  if (result.status === BYE && result.onward?.kind === 'exit' && result.onward.status === stored.matchUpStatus)
    return result;
  if (
    left.kind === 'exit' &&
    right.kind === 'exit' &&
    [left.status, right.status].some((s) => s === stored.matchUpStatus)
  )
    return result;
  return undefined;
}

export type Feed = {
  earnedOpponent?: number;
  provisional?: boolean;
  feeder: HydratedMatchUp;
  match: HydratedMatchUp;
  position?: number;
  claim: Claim;
  linked?: boolean;
  previous: MatchUpStatusUnion;
  originId?: string;
  released?: number;
  awarded?: boolean;
  /** An award for a still vacant side. When another loss arrives, take back
   * any loser that award had already sent on. An entrant keeps the placement. */
  awardWithdrawal?: OutcomeOp[];
  passes?: number;
};

export type Receiver = {
  feed: Feed;
  positions: number[];
  side: Side;
  peer: Claim;
  result: Resolution;
  reopens?: boolean;
  carriedReason?: { sideNumber: Side; code: string };
};

function receivedSide(draw: ClaimDraw, feed: Feed, positions: number[]) {
  const { match, feeder, position } = feed;
  const bound =
    position &&
    getDrawPositionSideNumber({
      drawDefinition: draw.drawDefinition,
      structureId: match.structureId,
      matchUp: { matchUpId: match.matchUpId, roundNumber: match.roundNumber, drawPositions: positions },
      drawPosition: position,
    });
  if (bound) return bound;
  if (feed.linked) return undefined;
  if (match.feedRound && !match.hasFedDrawPosition) {
    const structure = findStructure({ drawDefinition: draw.drawDefinition, structureId: match.structureId }).structure;
    const key = feederReceiptKey('winner', feeder.structureId, feeder.matchUpId);
    return structure && sideOfWinnerFeederKey(key, match, structure, draw.drawDefinition);
  }
  const feeders = draw.inContextDrawMatchUps.filter(
    (m) => m.winnerMatchUpId === match.matchUpId && m.structureId === match.structureId,
  );
  if (feeders.length === 1 && match.hasFedDrawPosition) return 2;
  if (feeders.length !== 2 || !feeders.every((m) => m.roundPosition)) return undefined;
  const other = feeders.find((m) => m.matchUpId !== feeder.matchUpId);
  if (!other || other.roundPosition === feeder.roundPosition || !feeder.roundPosition) return undefined;
  return feeder.roundPosition < other.roundPosition! ? 1 : 2;
}

/** A director may have ruled on the sole participant before the other feeder was decided.
 * That receipt names the receiver itself. A carried exit instead has to trace to its donor. */
function standingExit(draw: ClaimDraw, feed: Feed, side: Side, peer: Claim, pendingBye?: boolean) {
  const { match, feeder } = feed;
  const entries = Object.values(match.sideExitProvenance ?? {});
  const [mark] = entries;
  if (mark?.sourceMatchUpId === match.matchUpId)
    return (
      peer.kind === 'entrant' &&
      mark.matchUpStatus === match.matchUpStatus &&
      mark.previousMatchUpStatus === match.matchUpStatus &&
      entries.length === 1
    );
  // Before a second position arrives, the winner link can still be
  // the only key on the receiver. Prove the carrier on the actual BYE.
  if (
    entries.length === 1 &&
    !match.sideExitProvenance?.[side] &&
    peer.kind === 'entrant' &&
    !match.winningSide &&
    !match.tieMatchUps &&
    !match.collectionId
  ) {
    const relay = draw.inContextDrawMatchUps.find(
      (m) =>
        m.winnerMatchUpId === match.matchUpId &&
        m.structureId === match.structureId &&
        m.matchUpStatus === BYE &&
        match.sideExitProvenance?.[feederReceiptKey('winner', m.structureId, m.matchUpId)] === mark,
    );
    if (
      !relay ||
      relay.matchUpId === feeder.matchUpId ||
      !relay.sides?.some((s) => s.participantId === peer.participantId)
    )
      return false;
    const carryingSide = match.sides?.find((s) => s.participantId === peer.participantId)?.sideNumber;
    return (
      !!carryingSide &&
      supportedExit(
        draw,
        { ...match, sideExitProvenance: { [carryingSide]: mark } },
        carryingSide,
        feeder.matchUpId,
        pendingBye,
      )
    );
  }
  if (entries.length) return supportedExit(draw, match, side, feeder.matchUpId, pendingBye);
  if (feed.awardWithdrawal) return peer.kind === 'entrant' && match.winningSide !== side;
  return (
    peer.kind === 'open' &&
    !match.sideExitProvenance &&
    !match.drawPositions?.some(Boolean) &&
    pairedExit(draw, feeder, match)
  );
}

// The other feeder's double exit can prove the origin and the
// pending status on an older draw. Never supply a missing receipt.
export function pairedExit(draw: ClaimDraw, feeder: HydratedMatchUp, match: HydratedMatchUp) {
  if (
    feeder.structureId !== match.structureId ||
    match.winningSide ||
    match.tieMatchUps ||
    match.collectionId ||
    (match.matchUpStatus !== WALKOVER && match.matchUpStatus !== DEFAULTED) ||
    match.hasFedDrawPosition
  )
    return false;
  const pair = draw.inContextDrawMatchUps.filter((m) => m.winnerMatchUpId === match.matchUpId);
  const other = pair.find((m) => m.matchUpId !== feeder.matchUpId);
  return (
    pair.length === 2 &&
    !!other &&
    other.matchUpStatus === (match.matchUpStatus === DEFAULTED ? DOUBLE_DEFAULT : DOUBLE_WALKOVER) &&
    !other.winningSide &&
    other.structureId === feeder.structureId &&
    other.roundNumber === feeder.roundNumber &&
    !!other.roundPosition &&
    !!feeder.roundPosition &&
    other.roundPosition !== feeder.roundPosition &&
    Math.ceil(other.roundPosition / 2) === match.roundPosition &&
    Math.ceil(feeder.roundPosition / 2) === match.roundPosition &&
    winnerClaimEdge(draw, other)?.targetMatchUps.winnerMatchUp?.matchUpId === match.matchUpId
  );
}

function occupant(draw: ClaimDraw, match: HydratedMatchUp, position?: number): Claim {
  const seat = position && claimAssignment(draw, match, position);
  if (!seat) return { kind: 'open' };
  if (seat.bye) return { kind: 'bye' };
  if (seat.participantId) return { kind: 'entrant', participantId: seat.participantId };
  return { kind: seat.qualifier ? 'qualifier' : 'open' };
}

// A hand BYE can cover a double exit, directly or after the exit
// crossed another BYE. The earlier receipt still names its source.
function heldBehindBye(draw: ClaimDraw, feed: Feed, position: number) {
  const { match, feeder } = feed;
  if (match.tieMatchUps || match.collectionId) return false;
  const side = match.sideExitProvenance?.[1] ? 1 : 2;
  const mark = match.sideExitProvenance?.[side];
  if (mark?.previousMatchUpStatus !== DOUBLE_DEFAULT && mark?.previousMatchUpStatus !== DOUBLE_WALKOVER) return false;
  if (
    Object.keys(match.sideExitProvenance ?? {}).length !== 1 ||
    mark.matchUpStatus !== (mark.previousMatchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER)
  )
    return false;
  const origin = exitOriginLanding(draw, { ...match, matchUpStatus: mark.matchUpStatus }, side, 'loser');
  if (!origin || origin.donor.winningSide || origin.donor.matchUpId === feeder.matchUpId) return false;
  if (origin.landing.matchUpId !== match.matchUpId) return !!exitOriginRelays(draw, origin, match);
  if (claimAssignment(draw, match, position)?.byeFromPropagation) return false;
  if (origin.targetPosition === position) return true;
  // At the end of both paths the double exit can reach the vacant
  // place first. Its receipt stays when the player arrives beside the BYE.
  return (
    feed.linked &&
    feed.claim.kind === 'entrant' &&
    !match.winnerMatchUpId &&
    !match.loserMatchUpId &&
    !!feed.position &&
    origin.targetPosition === feed.position &&
    match.sides?.find((s) => s.sideNumber === side)?.drawPosition === feed.position
  );
}

function opposite(draw: ClaimDraw, feed: Feed, side: Side, other?: number, pendingBye?: boolean): Claim | undefined {
  const { match } = feed;
  const peer = occupant(draw, match, other);
  if (other && other === feed.earnedOpponent && peer.kind === 'open') return { kind: 'position' };
  const status = match.matchUpStatus;
  if (status === BYE && other && peer.kind === 'bye' && heldBehindBye(draw, feed, other)) return peer;
  // A losing player can be waiting on a carried exit while the match
  // itself is still open. A BYE passes the claim on with that player.
  const pending = match.sideExitProvenance?.[side]?.matchUpStatus;
  if (
    feed.claim.kind === 'bye' &&
    status === TO_BE_PLAYED &&
    !match.winningSide &&
    !match.tieMatchUps &&
    !match.collectionId &&
    peer.kind === 'entrant' &&
    (pending === WALKOVER || pending === DEFAULTED) &&
    supportedExit(draw, { ...match, matchUpStatus: pending }, side, feed.feeder.matchUpId)
  )
    return { kind: 'exit', status: pending, participantId: peer.participantId };
  if (
    status === TO_BE_PLAYED &&
    feed.originId &&
    feed.claim.kind === 'exit' &&
    feed.feeder.matchUpStatus === BYE &&
    !match.winningSide &&
    !match.tieMatchUps &&
    !match.collectionId &&
    peer.kind === 'open' &&
    Object.keys(match.sideExitProvenance ?? {}).length === 1 &&
    Object.values(match.sideExitProvenance ?? {})[0]?.sourceMatchUpId === feed.originId
  )
    return peer;
  // A player arriving through a BYE replaces the empty arm of a double
  // exit. Both receipts must still trace back to their own feeders.
  if (
    (status === DOUBLE_WALKOVER || status === DOUBLE_DEFAULT) &&
    !match.tieMatchUps &&
    !match.collectionId &&
    feed.originId &&
    feed.claim.kind === 'exit' &&
    feed.claim.participantId &&
    feed.feeder.matchUpStatus === BYE &&
    feed.feeder.winnerMatchUpId === match.matchUpId &&
    peer.kind === 'entrant'
  ) {
    const exits = match.sideExitProvenance;
    const prior = exits?.[3 - side];
    const opposite = exits?.[side];
    if (
      prior &&
      opposite &&
      (prior.previousMatchUpStatus === DOUBLE_DEFAULT || prior.previousMatchUpStatus === DOUBLE_WALKOVER) &&
      (opposite.matchUpStatus === WALKOVER || opposite.matchUpStatus === DEFAULTED) &&
      supportedExit(
        draw,
        { ...match, matchUpStatus: prior.matchUpStatus, sideExitProvenance: { [3 - side]: prior } },
        3 - side,
        feed.originId,
      ) &&
      supportedExit(
        draw,
        { ...match, matchUpStatus: opposite.matchUpStatus, sideExitProvenance: { [side]: opposite } },
        side,
        feed.originId,
      )
    )
      return { kind: 'exit', status: opposite.matchUpStatus, participantId: peer.participantId };
  }
  if (status !== DEFAULTED && status !== WALKOVER) return match.sideExitProvenance ? undefined : peer;
  // Receipts describe the seat before this placement. Sorting in a new
  // reservation can move an existing carrier to the opposite side.
  const occupied = other && match.sides?.find((s) => s.drawPosition === other)?.sideNumber;
  // Reserving an empty seat beside a pending exit changes no result.
  // The marked player stays put, even if an earlier BYE stored its
  // receipt on the other side.
  const reserved =
    feed.claim.kind === 'open' &&
    !match.winningSide &&
    peer.kind === 'entrant' &&
    !match.tieMatchUps &&
    !match.collectionId &&
    occupied === side &&
    match.sideExitProvenance?.[side]?.matchUpStatus === status;
  if (!reserved && !standingExit(draw, feed, occupied === 1 || occupied === 2 ? occupied : side, peer, pendingBye))
    return undefined;
  if (peer.kind === 'entrant') return { kind: 'exit', status, participantId: peer.participantId };
  if (peer.kind === 'open') return { kind: 'exit', status };
  return undefined;
}

function acceptsSeat({ match, position, claim, feeder, linked, released }: Feed, projected: boolean) {
  if (match.collectionId) return false;
  if (
    !linked &&
    match.structureId === feeder.structureId &&
    match.drawPositions?.some((p) => p && p !== position && p !== released && feeder.drawPositions?.includes(p))
  )
    return false;
  // A second path can see a BYE already placed by this projection.
  if (
    projected &&
    claim.kind === 'bye' &&
    match.sides?.some((s) => s.drawPosition === position && s.bye && !s.participantId && !s.qualifier)
  )
    return true;
  if (projected && 'participantId' in claim && holdsPosition(match, claim.participantId, position)) return true;
  if (
    'participantId' in claim &&
    claim.participantId &&
    match.sides?.some((s) => s.participantId === claim.participantId)
  )
    return false;
  return (
    !position || !match.sides?.some((s) => s.drawPosition === position && (s.bye || s.qualifier || s.participantId))
  );
}

// A double exit leaves the losing position empty. Against another open
// position that makes a BYE even when the receiver was called off.
function linkedBye({ linked, claim, previous, match }: Feed, peer: Claim) {
  return (
    linked &&
    claim.kind === 'bye' &&
    isDoubleExit(previous) &&
    peer.kind === 'open' &&
    !match.tieMatchUps &&
    !match.collectionId &&
    !match.sideExitProvenance
  );
}

/** Project the new positions before deriving sides. The other side is an independent claim,
 * including when it is the only player entitled to continue. */
export function receive(draw: ClaimDraw, feed: Feed, policy: Policy, projected = false): Receiver | undefined {
  const { match, position, claim } = feed;
  if (!acceptsSeat(feed, projected)) return undefined;
  const positions = (match.drawPositions ?? []).filter((p): p is number => !!p && p !== feed.released);
  if (position && !positions.includes(position)) positions.push(position);
  if (positions.length > 2 || new Set(positions).size !== positions.length) return undefined;
  positions.sort((a, b) => a - b);
  const side = receivedSide(draw, feed, positions);
  if (side !== 1 && side !== 2) return undefined;
  const other = positions.find((p) => p !== position);
  const status = match.matchUpStatus;
  // A called-off match takes the seat and the receipt. Neither side has
  // to resolve against the other until the interruption is cleared.
  const calledOff = (status === ABANDONED || status === CANCELLED) && !match.winningSide;
  if (calledOff && claim.kind !== 'bye') {
    return { feed, positions, side, peer: occupant(draw, match, other), result: { status } };
  }
  const peer = opposite(draw, feed, side === 1 ? 2 : 1, other, policy.pendingBye);
  if (!peer) return undefined;
  // A default entered against the only player already has its points.
  // Seating the other player awards that same result without rewriting it.
  const completesDefault =
    !match.tieMatchUps &&
    !match.collectionId &&
    claim.kind === 'entrant' &&
    peer.kind === 'exit' &&
    peer.status === DEFAULTED &&
    !!peer.participantId &&
    !match.winningSide &&
    isRecordedHere(match);
  // The opponent a team was waiting for takes the empty seat. The lines decided there stand, and the match goes on.
  const waits = claim.kind === 'entrant' && teamWaits(match);
  const reopens =
    policy.carryReasonPastBye &&
    (claim.kind === 'exit' || ((claim.kind === 'entrant' || claim.kind === 'bye') && policy.firstArrival)) &&
    status === INCOMPLETE;
  // The players-only projection of a dual hides its lines but must still keep the dual's stored sides.
  const bye = calledOff && !policy.teamsAsPlayers && linkedBye(feed, peer);
  const stored = {
    matchUpStatus: waits || reopens || bye ? TO_BE_PLAYED : match.matchUpStatus,
    // No winner went on from the vacant seat. The two losses now decide the match together.
    winningSide:
      feed.awardWithdrawal && claim.kind === 'exit' && match.winningSide === side ? undefined : match.winningSide,
    scoreHasValue: !completesDefault && !waits && checkScoreHasValue({ score: match.score }),
  };
  // A carried claim keeps its origin through intervening BYEs and further crossings.
  const incomingCarry = claim.kind === 'exit' && !!claim.participantId;
  const effective = { ...policy, propagateExitStatus: incomingCarry || carriesOn(match, policy.propagateExitStatus) };
  const resolved =
    side === 1 ? resolveReceiver(claim, peer, stored, effective) : resolveReceiver(peer, claim, stored, effective);
  if (!resolved) return undefined;
  const result =
    waits && resolved.status === TO_BE_PLAYED
      ? { ...resolved, status: IN_PROGRESS as typeof resolved.status }
      : resolved;
  const receiver: Receiver = { feed, positions, side, peer, result, reopens };
  // A side code comes from the losing player, but their seat here decides the key.
  if (claim.kind === 'exit' && claim.reason && (result.status !== BYE || !policy.carryReasonPastBye)) {
    if (peer.kind !== 'exit' || stored.matchUpStatus === result.status) return undefined;
    receiver.carriedReason = { sideNumber: side, code: claim.reason };
  }
  return receiver;
}

export function crossStructurePosition(
  draw: ClaimDraw,
  match: HydratedMatchUp,
  next: HydratedMatchUp,
  participantId: string,
  { requirePriorMatch = false, allowEarned = false }: { requirePriorMatch?: boolean; allowEarned?: boolean } = {},
) {
  const source = findStructure({ drawDefinition: draw.drawDefinition, structureId: match.structureId }).structure;
  const seats = getPositionAssignments({
    drawDefinition: draw.drawDefinition,
    structureId: next.structureId,
  }).positionAssignments;
  const own = seats.filter((a) => a.participantId === participantId);
  if (
    (next.matchUpStatus === TO_BE_PLAYED
      ? !!next.sideExitProvenance
      : !next.sideExitProvenance || (next.matchUpStatus !== WALKOVER && next.matchUpStatus !== DEFAULTED)) ||
    !own[0]?.drawPosition ||
    own.length !== 1 ||
    next.drawPositions?.some((p) =>
      seats.some(
        (a) =>
          a.drawPosition === p &&
          !a.participantId &&
          !a.bye &&
          !a.qualifier &&
          !(allowEarned && earnedPosition(draw, next, a.drawPosition)),
      ),
    ) ||
    source?.seedAssignments?.some((a) => a.participantId === participantId)
  )
    return undefined;
  const position = own[0].drawPosition;
  // Withdrawing a returning player must leave the position they held before this advance.
  if (
    requirePriorMatch &&
    !draw.inContextDrawMatchUps.some(
      (m) =>
        m.structureId === next.structureId &&
        (m.roundNumber ?? 0) < (next.roundNumber ?? 0) &&
        holdsPosition(m, participantId, position),
    )
  )
    return undefined;
  return position;
}

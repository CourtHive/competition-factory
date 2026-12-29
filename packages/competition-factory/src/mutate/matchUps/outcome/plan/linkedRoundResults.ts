import { unearnedLinkedSeats, linkedRoundFeeds, type LinkedRoundFeed as Feed } from '@Query/matchUps/exitReceiptSides';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { indexed, propagatesSingleExit, scoreless } from './planShared';
import { resolveReceiver, type Claim } from './placementClaims';
import { isExit, isDoubleExit } from '@Validators/isExit';
import { chooseRoute } from '../route';
import { planWrite } from '../write';

// constants and types
import {
  ABANDONED,
  BYE,
  CANCELLED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  INCOMPLETE,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion, SideExitProvenance, Structure } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

type Advance = { status: MatchUpStatusUnion; winner: Claim; loser?: Claim };
type Input = Feed & { claim: Claim; previous: MatchUpStatusUnion };
const open: Claim = { kind: 'open' };

function doubleLoss(status: MatchUpStatusUnion): Claim {
  return { kind: 'exit', status: status === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER };
}

const interrupted = (status?: string) => status === CANCELLED || status === ABANDONED || status === INCOMPLETE;

function decision({ view, write, request }: PlanArgs, source: HydratedMatchUp): Advance | undefined {
  const status = write?.matchUpStatus;
  if (!status) return;
  if (status === TO_BE_PLAYED || interrupted(status)) return { status, winner: open, loser: open };
  if (isDoubleExit(status)) {
    const winner = doubleLoss(status);
    return { status, winner, loser: view.draw.propagatesByeOnDoubleExit ? { kind: 'bye' } : winner };
  }
  const side = write?.winningSide;
  if (side !== 1 && side !== 2) return;
  const winner = view.targets.sideParticipantIds[side];
  const loser = view.targets.sideParticipantIds[side === 1 ? 2 : 1];
  if (!winner || !loser || winner === loser) return;
  const previous = indexed(view, source.loserMatchUpId);
  const sameExit =
    (status === source.matchUpStatus && status === RETIRED) ||
    ((status === WALKOVER || status === DEFAULTED) &&
      (source.matchUpStatus === WALKOVER || source.matchUpStatus === DEFAULTED));
  const retained =
    (request.flags.preserveExitDecision || request.flags.propagateExitStatus === undefined) &&
    sameExit &&
    side === source.winningSide &&
    Object.values(previous?.sideExitProvenance ?? {}).some(
      (r) => r.sourceMatchUpId === source.matchUpId && r.matchUpStatus,
    );
  const carries = propagatesSingleExit(request) || retained;
  return {
    status,
    winner: { kind: 'entrant', participantId: winner },
    loser: carries
      ? { kind: 'exit', status: status === DEFAULTED ? DEFAULTED : WALKOVER, participantId: loser }
      : { kind: 'entrant', participantId: loser },
  };
}

function standing(feed: Feed, match: HydratedMatchUp): Claim {
  const { feeder, loser, player } = feed;
  const status = feeder.matchUpStatus;
  if (isDoubleExit(status)) {
    if (loser && feed.position && match.sides?.some((s) => s.bye && s.drawPosition === feed.position))
      return { kind: 'bye' };
    return doubleLoss(status!);
  }
  if (!player) return open;
  const carried =
    loser && Object.values(match.sideExitProvenance ?? {}).find((r) => r.sourceMatchUpId === feeder.matchUpId);
  if (carried && (carried.matchUpStatus === WALKOVER || carried.matchUpStatus === DEFAULTED))
    return { kind: 'exit', status: carried.matchUpStatus, participantId: player };
  return { kind: 'entrant', participantId: player };
}

function arriving(feed: Feed, match: HydratedMatchUp, changes: Map<string, Advance>): Input {
  const advance = changes.get(feed.feeder.matchUpId);
  let claim = standing(feed, match);
  if (advance) claim = feed.loser ? (advance.loser ?? open) : advance.winner;
  return { ...feed, claim, previous: advance?.status ?? feed.feeder.matchUpStatus ?? TO_BE_PLAYED };
}

function occupant(claim: Claim) {
  return 'participantId' in claim ? claim.participantId : undefined;
}

// An award with one entrant puts that player first in either order.
// A clear opens one place and leaves the other player's side alone.
function places([a, b]: Input[], positions: number[]) {
  const seated = (input: Input) => !!occupant(input.claim) || input.claim.kind === 'bye';
  const waiting = a.claim.kind === 'open' || b.claim.kind === 'open';
  if (!waiting && seated(a) !== seated(b)) return seated(a) ? [a, b] : [b, a];
  // When a direct win and the award it produces reach the same final,
  // the direct winner arrives first, as on an empty draw.
  if (!a.loser && !b.loser && occupant(a.claim) && occupant(b.claim)) {
    if (a.feeder.loserMatchUpId === b.feeder.matchUpId) return [a, b];
    if (b.feeder.loserMatchUpId === a.feeder.matchUpId) return [b, a];
  }
  if (a.position && (a.player ? occupant(a.claim) : a.claim.kind === 'bye'))
    return a.position === positions[0] ? [a, b] : [b, a];
  if (b.position && (b.player ? occupant(b.claim) : b.claim.kind === 'bye'))
    return b.position === positions[0] ? [b, a] : [a, b];
  return !seated(a) && seated(b) ? [b, a] : [a, b];
}

function receipts(inputs: Input[]) {
  const marks: SideExitProvenance = {};
  const produced = inputs.some(({ claim }) => claim.kind === 'exit' && !claim.participantId);
  for (const { claim, feeder, key, previous } of inputs) {
    if (claim.kind !== 'exit' && !(produced && claim.kind === 'entrant')) continue;
    marks[key] = {
      sourceMatchUpId: feeder.matchUpId,
      previousMatchUpStatus: previous,
      ...(claim.kind === 'exit' && { matchUpStatus: claim.status }),
    };
  }
  return Object.keys(marks).length ? marks : undefined;
}

function seatOps(
  structure: Structure,
  matchUpId: string,
  drawPosition: number,
  { claim, player }: Input,
  ops: OutcomeOp[],
  prior: Set<string>,
) {
  const { structureId } = structure;
  const seat = positionAssignmentsOf(structure)?.find((s) => s.drawPosition === drawPosition);
  if (!seat || seat.qualifier || seat.disableLinks) return false;
  if (seat.bye && !seat.byeFromPropagation) return claim.kind === 'bye';
  const id = occupant(claim);
  if (seat.participantId && seat.participantId !== player && !prior.has(seat.participantId)) return false;
  if (seat.participantId === id && !!seat.bye === (claim.kind === 'bye')) return true;
  if (seat.participantId)
    ops.push({
      op: 'clearPosition',
      structureId,
      drawPosition,
      participantId: seat.participantId,
      releasedWinnerMatchUpId: matchUpId,
    });
  if (seat.bye) ops.push({ op: 'withdrawBye', structureId, drawPosition });
  if (id) ops.push({ op: 'assignPosition', structureId, drawPosition, participantId: id, announcesAssignments: false });
  if (claim.kind === 'bye')
    ops.push({
      op: 'assignBye',
      structureId,
      drawPosition,
      byeFromPropagation: true,
      omitsParticipant: true,
      announcesAssignments: false,
    });
  return true;
}

// An earlier withdrawal could remove a first-round position but
// leave its player in a later structure. The two original seats and
// both incoming links must account for anyone we release.
function priorPlayers(view: PlanArgs['view'], feeds: Feed[]) {
  const ids = new Set<string>();
  const players = new Set<string>();
  function collect(id?: string) {
    if (!id || ids.has(id)) return;
    ids.add(id);
    const match = indexed(view, id);
    for (const side of match?.sides ?? []) if (side.participantId) players.add(side.participantId);
    for (const f of view.inContextDrawMatchUps ?? []) {
      if (f.loserMatchUpId === id || f.winnerMatchUpId === id) collect(f.matchUpId);
    }
  }
  for (const f of feeds) collect(f.feeder.matchUpId);
  return players;
}

function enteredResult(match: HydratedMatchUp, structure: Structure) {
  return (
    (!match.sideExitProvenance || isRecordedHere(match)) &&
    (isDoubleExit(match.matchUpStatus) ||
      (match.winningSide && positionAssignmentsOf(structure)?.every((s) => s.participantId)))
  );
}

function resolveInputs(view: PlanArgs['view'], [left, right]: Input[]) {
  return resolveReceiver(
    left.claim,
    right.claim,
    { matchUpStatus: TO_BE_PLAYED },
    { doubleExitPropagateBye: view.draw.propagatesByeOnDoubleExit },
  );
}

// When a winner and a loser take different paths to the same match,
// changing the loser's exit can take away the winner of an award.
// Only an entered result beyond that award can hold the player there.
export function linkedAwardBlocker(request: PlanArgs['request'], view: PlanArgs['view']) {
  const draw = view.drawDefinition;
  if (
    !view.targets.winnerLink ||
    !view.targets.loserMatchUpId ||
    view.isTeam ||
    view.line ||
    view.group ||
    !draw ||
    view.targets.qualifierRound ||
    !request.winningSide ||
    !view.existing.winningSide
  )
    return;
  const source = indexed(view, request.matchUpId);
  const award = indexed(view, source?.loserMatchUpId);
  const next = indexed(view, source?.winnerMatchUpId);
  // Both finalists have already played again. Carrying the loser's
  // exit into that same rematch would replace the entered decision.
  if (
    next &&
    next.matchUpId === award?.matchUpId &&
    request.winningSide === source?.winningSide &&
    (request.matchUpStatus === source?.matchUpStatus ||
      (isExit(source?.matchUpStatus) && isExit(request.matchUpStatus))) &&
    propagatesSingleExit(request) &&
    source.sides?.length === 2 &&
    source.sides.every((s) => s.participantId && next.sides?.some((p) => p.participantId === s.participantId))
  ) {
    const target = draw.structures?.find((s) => s.structureId === next.structureId);
    if (target && enteredResult(next, target)) return { blockingMatchUpId: next.matchUpId };
  }
  if (
    !source ||
    !award ||
    !next ||
    award.winnerMatchUpId !== next.matchUpId ||
    !award.sideExitProvenance ||
    isRecordedHere(award) ||
    !award.winningSide
  )
    return;
  const structure = draw.structures?.find((s) => s.structureId === award.structureId);
  const target = draw.structures?.find((s) => s.structureId === next.structureId);
  if (!structure || !target) return;
  const feeds = linkedRoundFeeds(draw, structure);
  const finalists = linkedRoundFeeds(draw, target);
  if (!feeds?.some((f) => f.loser && f.feeder.matchUpId === source.matchUpId) || !finalists) return;
  const prior = finalists.find((f) => !f.loser && f.feeder.matchUpId === award.matchUpId);
  if (!prior?.player || !prior.position) return;
  if (!enteredResult(next, target)) {
    if (interrupted(next.matchUpStatus) && view.correctionKindBlockedBy === award.matchUpId && next.score)
      return { blockingMatchUpId: award.matchUpId };
    return {};
  }
  const route = chooseRoute(request, view);
  const write = route ? planWrite(request, view, route) : undefined;
  const result = decision({ view, request, write }, source);
  if (!result) return;
  const changes = new Map([[source.matchUpId, result]]);
  const resolution = resolveInputs(
    view,
    feeds.map((f) => arriving(f, award, changes)),
  );
  if (!resolution) return;
  if (request.winningSide !== source.winningSide || occupant(resolution.onward ?? open) !== prior.player)
    return { blockingMatchUpId: next.matchUpId };
  return {};
}

// A hand-placed BYE closes one of two interchangeable places. Preserve
// the first occupant of the other place when both links send a player.
function availablePlaces(structure: Structure, inputs: Input[], positions: number[]) {
  const seats = positionAssignmentsOf(structure) ?? [];
  const closed = seats.find((seat) => seat.bye && !seat.byeFromPropagation);
  if (!closed) return places(inputs, positions);
  const other = seats.find((seat) => seat !== closed);
  if (!other) return;
  if (other.bye && !other.byeFromPropagation)
    return inputs.map((input) => ({ ...input, claim: { kind: 'bye' } as Claim }));
  if (other.bye) return;
  const arrived = inputs.find((input) => other.participantId && input.player === other.participantId);
  const available =
    arrived ??
    inputs.find((input) => occupant(input.claim)) ??
    inputs.find((input) => input.claim.kind === 'exit') ??
    inputs[0];
  const unused = inputs[0] === available ? inputs[1] : inputs[0];
  // An empty advance into the closed place cannot start a carry.
  const kept =
    available.claim.kind === 'exit' && !occupant(available.claim) && !available.loser
      ? { ...available, claim: open }
      : available;
  const bye: Input = { ...unused, claim: { kind: 'bye' } };
  return positions[0] === other.drawPosition ? [kept, bye] : [bye, kept];
}

// A changed winner may take over an entered result on its existing
// side. Carry that side's winner onward without rewriting the result.
function exchangeEntrants(
  match: HydratedMatchUp,
  structure: Structure,
  inputs: Input[],
  changes: Map<string, Advance>,
  ops: OutcomeOp[],
) {
  if (!match.winningSide || !match.matchUpStatus) return false;
  const seats = positionAssignmentsOf(structure) ?? [];
  const won = match.sides?.find((s) => s.sideNumber === match.winningSide)?.drawPosition;
  for (const { player, position, claim } of inputs) {
    const participantId = occupant(claim);
    if (
      !player ||
      !participantId ||
      !position ||
      !seats.some((s) => s.drawPosition === position && s.participantId === player)
    )
      return false;
    if (player !== participantId)
      ops.push({ op: 'relabelPosition', structureId: structure.structureId, drawPosition: position, participantId });
    if (position === won)
      changes.set(match.matchUpId, { status: match.matchUpStatus, winner: { kind: 'entrant', participantId } });
  }
  return changes.has(match.matchUpId);
}

function settle(args: PlanArgs, match: HydratedMatchUp, changes: Map<string, Advance>, ops: OutcomeOp[]) {
  const { drawDefinition, view } = args;
  const { matchUpId, structureId } = match;
  const structure = drawDefinition?.structures?.find((s) => s.structureId === structureId);
  if (!drawDefinition || !structure) return false;
  const feeds = linkedRoundFeeds(drawDefinition, structure);
  const positions = (positionAssignmentsOf(structure) ?? []).map((s) => s.drawPosition).sort((a, b) => a - b);
  if (
    !feeds ||
    positions[0] === positions[1] ||
    !match.drawPositions?.length ||
    new Set(match.drawPositions).size !== match.drawPositions.length ||
    !match.drawPositions.every((p) => p && positions.includes(p)) ||
    !feeds.some((f) => changes.has(f.feeder.matchUpId))
  )
    return false;
  if (
    Object.values(match.sideExitProvenance ?? {}).some(
      (receipt) => !feeds.some((f) => f.feeder.matchUpId === receipt.sourceMatchUpId),
    )
  )
    return false;
  const inputs = availablePlaces(
    structure,
    feeds.map((f) => arriving(f, match, changes)),
    positions,
  );
  if (!inputs) return false;
  const resolution = resolveInputs(view, inputs);
  if (!resolution) return false;
  const entered = enteredResult(match, structure);
  if (entered && args.route === 'swap' && args.request.flags.allowChangePropagation)
    return exchangeEntrants(match, structure, inputs, changes, ops);
  if (entered) return inputs.every((input) => !input.player || occupant(input.claim) === input.player);
  // A carried reason belongs to the feeder. Rebuild it from the
  // receipt after placing both sides, just as on a first arrival.
  if (match.matchUpStatusCode || (match.sideStatusCodes && !match.sideExitProvenance) || !scoreless(match))
    return false;
  const current = match.matchUpStatus;
  if (
    current !== TO_BE_PLAYED &&
    current !== BYE &&
    current !== WALKOVER &&
    current !== DEFAULTED &&
    !interrupted(current) &&
    !isDoubleExit(current)
  )
    return false;
  const start = ops.length;
  if (match.drawPositions.length === 1)
    ops.push({ op: 'setMatchUpDrawPositions', matchUpId, drawPositions: positions });
  const prior = priorPlayers(view, feeds);
  for (const [i, input] of inputs.entries()) {
    if (!seatOps(structure, matchUpId, positions[i], input, ops, prior)) return false;
  }
  const { winner, onward } = resolution;
  // A waiting call-off stands until both claims decide the match.
  const status =
    current && interrupted(current) && !winner && !isDoubleExit(resolution.status) ? current : resolution.status;
  const provenance = receipts(inputs);
  const refresh = inputs.some(
    ({ claim, feeder }) => claim.kind === 'exit' && claim.participantId && changes.has(feeder.matchUpId),
  );
  if (status !== match.matchUpStatus || winner !== match.winningSide || refresh) {
    ops.push({
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus: status,
      winningSide: winner,
      removesWinningSide: winner ? undefined : true,
      withdrawsCarry: true,
      initializesScore: true,
      retainedExitPlanned: true,
    });
  }
  if (provenance || match.sideExitProvenance) ops.push({ op: 'setSideExitProvenance', matchUpId, provenance });
  if (ops.length !== start)
    ops.push(
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
      { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
    );
  changes.set(matchUpId, { status, winner: onward ?? open });
  return true;
}

// Follow the two links in dependency order. A loser can reach an award
// whose winner meets the original winner in another structure.
export function linkedRoundResults(args: PlanArgs): OutcomeOp[] | undefined {
  const { view, request, drawDefinition } = args;
  if (
    view.isTeam ||
    view.line ||
    view.group ||
    !drawDefinition ||
    view.targets.qualifierRound ||
    !view.draw.storesEdges ||
    view.draw.luckyBased ||
    view.draw.tallied ||
    request.statusReasons?.input.submitted
  )
    return;
  const source = indexed(view, request.matchUpId);
  if (!source || !source.winnerMatchUpId || source.roundNumber !== 1 || source.collectionId) return;
  if (
    source.sideExitProvenance &&
    !(
      source.winningSide &&
      source.winningSide === args.write?.winningSide &&
      source.matchUpStatus === args.write.matchUpStatus &&
      !request.score &&
      scoreless(source)
    )
  )
    return;
  const result = decision(args, source);
  if (!result) return;
  const targets = new Map<string, HydratedMatchUp>();
  const visit = (id?: string): boolean => {
    if (!id) return true;
    if (targets.has(id)) return false;
    const target = indexed(view, id);
    if (!target || target.matchUpId === source.matchUpId || target.loserMatchUpId) return false;
    targets.set(id, target);
    return visit(target.winnerMatchUpId);
  };
  if (!visit(source.loserMatchUpId)) return;
  if (!targets.has(source.winnerMatchUpId) && !visit(source.winnerMatchUpId)) return;
  const changes = new Map([[source.matchUpId, result]]);
  const ops: OutcomeOp[] = [];
  for (const match of targets.values()) {
    if (!settle(args, match, changes, ops)) return;
  }
  return ops;
}

// A clear of the affected match can release its unearned places.
// It never supplies a replacement participant.
export function releaseUnearnedSeats({ drawDefinition, view, request }: PlanArgs) {
  const match = indexed(view, request.matchUpId);
  if (!drawDefinition || view.isTeam || view.line || !match || view.activeDownstream) return;
  const structure = drawDefinition.structures?.find((s) => s.structureId === match.structureId);
  if (!structure) return;
  const seats = unearnedLinkedSeats(drawDefinition, structure);
  if (!seats?.length) return;
  return seats.map(({ drawPosition, participantId }): OutcomeOp => ({
    op: 'clearPosition',
    structureId: structure.structureId,
    drawPosition,
    participantId: participantId!,
    releasedWinnerMatchUpId: match.matchUpId,
  }));
}

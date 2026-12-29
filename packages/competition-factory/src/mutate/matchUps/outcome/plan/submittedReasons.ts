import { noScoreSubmitted } from '../noScoreSubmitted';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { isAnyExit, isDoubleExit, isExit } from '@Validators/isExit';
import { indexed } from './planShared';

// constants and types
import type { SideExitProvenanceEntry } from '@Types/tournamentTypes';
import type { OutcomeRequest, OutcomeView } from '../types';
import { ABANDONED, CANCELLED, TO_BE_PLAYED, BYE } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from '../ops';

type ResultOp = Extract<OutcomeOp, { op: 'setMatchUpResult' }>;
type SideReasons = Record<number, string>;
const SIDES = [1, 2] as const;

type MatchUpOp = Extract<OutcomeOp, { op: 'setMatchUpResult' | 'setMatchUpBye' | 'clearMatchUpBye' }>;
const writesMatchUp = (op: OutcomeOp): op is MatchUpOp =>
  op.op === 'setMatchUpResult' || op.op === 'setMatchUpBye' || op.op === 'clearMatchUpBye';

/**
 * A submitted reason describes a result and decides nothing. The call is planned as the same call without it
 * (`withoutReasons`), and the reason is then written on the source (`withReasons`).
 */
export function withoutReasons(request: OutcomeRequest): OutcomeRequest | undefined {
  const reasons = request.statusReasons;
  if (!reasons?.input.submitted) return undefined;
  return { ...request, statusReasons: { ...reasons, input: { ...reasons.input, submitted: undefined } } };
}

/** Undefined when the program leaves the source with another result than its own: nothing to write the reason on. */
export function withReasons(request: OutcomeRequest, view: OutcomeView, ops: OutcomeOp[]): OutcomeOp[] | undefined {
  const { matchUpId, statusReasons } = request;
  const isOwn = (op: OutcomeOp): op is ResultOp => op.op === 'setMatchUpResult' && op.matchUpId === matchUpId;
  if (ops.some(isOwn)) return ops.map((op) => (isOwn(op) ? { ...op, statusReasons } : op));

  // the same result entered again writes nothing but its reasons
  const source = indexed(view, matchUpId);
  if (!source || request.matchUpStatus !== source.matchUpStatus || request.matchUpFormat) return;
  // An empty score beside an unscored exit still leaves just its reasons to write.
  if (
    request.score &&
    (view.isTeam ||
      view.line ||
      view.existing.scoreHasValue ||
      !isAnyExit(request.matchUpStatus) ||
      !noScoreSubmitted(request.score))
  )
    return;
  if ((request.winningSide ?? undefined) !== source.winningSide) return;
  return [asItStands(source, { statusReasons }), stamp(source), ...ops];
}

/** Whether a reason can be written or left behind: most draws hold none. */
export const holdsReasons = (request: OutcomeRequest, view: OutcomeView): boolean =>
  !!request.statusReasons?.input.submitted || !!view.inContextDrawMatchUps?.some((m) => m.sideStatusCodes);

/**
 * A carried exit has the reason of the match it came from, wherever it lands, for as long as it stands there. Read
 * from the draw the program leaves, so the order the exits were entered in makes no difference.
 */
export function withCarriedReasons(
  request: OutcomeRequest,
  before: OutcomeView,
  ops: OutcomeOp[],
  after?: OutcomeView,
): OutcomeOp[] {
  if (!after) return ops;
  const relayed = repeatedRelay(request, before, after);
  if (relayed) ops = [asItStands(relayed, {}), stamp(relayed), ...ops];
  const touched = new Set(ops.flatMap((op) => (writesMatchUp(op) ? [op.matchUpId] : [])));
  const paused = before.existing.matchUpStatus === ABANDONED || before.existing.matchUpStatus === CANCELLED;
  if (!paused || request.matchUpStatus !== TO_BE_PLAYED) touched.delete(request.matchUpId ?? '');
  const reasons = new Map<string, SideReasons>();
  for (const matchUpId of touched) {
    const matchUp = indexed(after, matchUpId);
    if (!matchUp || (!isAnyExit(matchUp.matchUpStatus) && matchUp.matchUpStatus !== BYE)) continue;
    // a BYE an exit passes on its way holds the receipt and no reason
    const sideReasons = matchUp.matchUpStatus === BYE ? {} : carriedReasons(matchUp, indexed(before, matchUpId), after);
    const held = matchUp.sideStatusCodes ?? {};
    if (SIDES.some((side) => sideReasons[side] !== held[side])) reasons.set(matchUpId, sideReasons);
  }
  // written with the last result each match is given
  return ops
    .toReversed()
    .map((op): OutcomeOp => {
      const sideReasons = writesMatchUp(op) && reasons.get(op.matchUpId);
      if (!sideReasons || !writesMatchUp(op)) return op;
      reasons.delete(op.matchUpId);
      return { ...op, sideReasons };
    })
    .toReversed();
}

// A hand BYE between two submissions can advance the other player's
// exit without its reason. Follow just that receipt to the waiting match.
function repeatedRelay(request: OutcomeRequest, before: OutcomeView, after: OutcomeView) {
  if (
    before.isTeam ||
    before.line ||
    !isDoubleExit(request.matchUpStatus) ||
    request.matchUpStatus !== before.existing.matchUpStatus
  )
    return;
  const first = indexed(after, before.targets.loserMatchUpId);
  if (first?.matchUpStatus !== BYE) return;
  const origin = SIDES.find((side) => first.sideExitProvenance?.[side]?.sourceMatchUpId === request.matchUpId);
  if (!origin || !first.sides?.find((s) => s.sideNumber === origin)?.bye) return;
  const donor = first.sideExitProvenance?.[3 - origin];
  const reason = reasonAtSource(after, donor);
  if (!reason || !donor?.sourceMatchUpId || !carriedExitStatus(donor)) return;
  const seen = new Set<string>();
  let match = first;
  while (match.matchUpStatus === BYE) {
    if (seen.has(match.matchUpId)) return;
    seen.add(match.matchUpId);
    const next = indexed(after, match.winnerMatchUpId);
    if (!next || next.structureId !== first.structureId) return;
    const side = SIDES.find((s) => next.sideExitProvenance?.[s]?.sourceMatchUpId === donor.sourceMatchUpId);
    if (!side || next.sideExitProvenance?.[side]?.matchUpStatus !== donor.matchUpStatus) return;
    if (next.matchUpStatus === donor.matchUpStatus && !next.winningSide && !next.sideStatusCodes?.[side]) return next;
    match = next;
  }
  return undefined;
}

// A team receipt can still be keyed by its feeder on a newly placed
// dual. Identify the exiting team by the losing participant, not by
// the direction in which the two links were visited.
function linkedTeamReason(view: OutcomeView, match: HydratedMatchUp, side: number) {
  if (!view.isTeam && !view.line) return;
  const player = match.sides?.find((s) => s.sideNumber === side)?.participantId;
  if (!player) return;
  for (const receipt of Object.values(match.sideExitProvenance ?? {})) {
    if (!carriedExitStatus(receipt)) continue;
    const source = indexed(view, receipt.sourceMatchUpId);
    if (!source?.winningSide || source.loserMatchUpId !== match.matchUpId) continue;
    const losingSide = 3 - source.winningSide;
    if (source.sides?.some((s) => s.sideNumber === losingSide && s.participantId === player))
      return reasonAtSource(view, receipt);
  }
  return undefined;
}

function carriedReasons(matchUp: HydratedMatchUp, before: HydratedMatchUp | undefined, view: OutcomeView) {
  const reasons: SideReasons = {};
  for (const side of SIDES) {
    if (matchUp.winningSide === side) continue;
    const receipt = matchUp.sideExitProvenance?.[side];
    let reason: string | undefined;
    // A default or walkover entered for a waiting player is its own
    // source, even when the other side later exits as well.
    if (receipt?.sourceMatchUpId === matchUp.matchUpId) reason = matchUp.sideStatusCodes?.[side];
    else if (carriedExitStatus(receipt)) {
      // A double exit sends no player on to carry a previous reason.
      if (!isDoubleExit(receipt?.previousMatchUpStatus)) reason = reasonAtSource(view, receipt);
      else if (view.isTeam || view.line) reason = producedReason(before, side, receipt?.sourceMatchUpId);
    }
    // a reason entered on the match itself, for an exit nothing carried there
    else if (!receipt && !before?.sideExitProvenance?.[side]) reason = matchUp.sideStatusCodes?.[side];
    if (!reason && matchUp.winningSide) reason = linkedTeamReason(view, matchUp, side);
    if (reason) reasons[side] = reason;
  }
  return reasons;
}

/**
 * A double exit sends nobody on. Retain a saved code for the same
 * double exit, never a reason belonging to a player withdrawn here.
 */
function producedReason(before: HydratedMatchUp | undefined, side: 1 | 2, sourceId?: string): string | undefined {
  const prior = before?.sideExitProvenance?.[side];
  if (
    prior &&
    prior.sourceMatchUpId === sourceId &&
    !isDoubleExit(prior.previousMatchUpStatus) &&
    !isDoubleExit(before?.matchUpStatus) &&
    before?.sides?.some((s) => s.sideNumber === side && s.participantId)
  )
    return;
  return carriedExitStatus(prior) ? before?.sideStatusCodes?.[side] : undefined;
}

/**
 * The reason where the exit was entered: a player can carry it on past a BYE, and out of a match it lost for them.
 */
function reasonAtSource(view: OutcomeView, receipt?: SideExitProvenanceEntry): string | undefined {
  const passed = new Set<string>();
  while (receipt?.sourceMatchUpId && !isDoubleExit(receipt.previousMatchUpStatus)) {
    if (passed.has(receipt.sourceMatchUpId)) return undefined;
    passed.add(receipt.sourceMatchUpId);
    const source = indexed(view, receipt.sourceMatchUpId);
    if (!source) return undefined;
    const { winningSide, matchUpStatus, sideStatusCodes, sideExitProvenance = {} } = source;
    const carried = winningSide ? [sideExitProvenance[3 - winningSide]] : Object.values(sideExitProvenance);
    receipt = carried.find((entry) => carriedExitStatus(entry));
    if (!receipt || receipt.sourceMatchUpId === source.matchUpId)
      return winningSide && isExit(matchUpStatus) ? sideStatusCodes?.[3 - winningSide] : undefined;
  }
  return undefined;
}

/** a matchUp's own result written as it stands */
function asItStands({ matchUpId, matchUpStatus, winningSide }: HydratedMatchUp, reasons: Partial<ResultOp>): ResultOp {
  return {
    op: 'setMatchUpResult',
    matchUpId,
    matchUpStatus: matchUpStatus as ResultOp['matchUpStatus'],
    omitUndefinedResultKeys: 'keepScore',
    ...(winningSide ? { winningSide: winningSide as 1 | 2 } : {}),
    ...reasons,
  };
}

const stamp = ({ matchUpId }: HydratedMatchUp): OutcomeOp => ({
  op: 'stampUpdatedAt',
  entity: 'matchUp',
  id: matchUpId,
});

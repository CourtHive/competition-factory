import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { isAnyExit, isDoubleExit } from '@Validators/isExit';
import { holdsReasons } from './reasons';
import { overlap } from '@Tools/arrays';

import type { DrawDefinition, MatchUp, MatchUpStatusUnion } from '@Types/tournamentTypes';
import { CONTAINER, WINNER } from '@Constants/drawDefinitionConstants';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { RoundProfile } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from './ops';

/**
 * THE UNWIND WALK: v1's removal of a propagated BYE (`removeDirectedBye` → `clearDrawPosition` →
 * `drawPositionRemovals`, with `releaseUndecidedAdvancements`, `releaseAdvancedDrawPosition`'s vacated-BYE recursion and
 * `handleLoserMatchUpRemoval`'s loser cascade) run on a copy of the draw, as the BYE walk (`byeWalk`) runs v1's
 * placement. It covers the plain recursion: every matchUp it reaches holds no result, score, codes or provenance, a BYE
 * or to be played, and it crosses no winner link. It abstains (undefined) wherever v1 would take another branch: a
 * participant cleared, a carry brought home, a TEAM line-up, a hole's carry, a round robin, a write v1 makes without a
 * notice, a BYE advance owed after it (`reconcileByeAdvancements`), or a walk longer than v1's own bound allows.
 *
 * The notice rule: a visit is announced unless the matchUp's positions at that visit include the removed one and
 * nothing else of it changed.
 */

type SimMatchUp = {
  matchUpId: string;
  structureId: string;
  roundNumber?: number;
  roundPosition?: number;
  /** the positions the matchUp holds as the walk goes (`drawPositions` on the copy v1 writes) */
  positions: number[];
  matchUpStatus?: MatchUpStatusUnion;
  stored: HydratedMatchUp;
};

/**
 * `named`: whether v1 writes some visit of the call to this matchUp with the event its removal was handed (`sim.named`
 * when the visit is made). v1's keyed notice keeps an earlier visit's ids when a later one omits them
 * (`preserveNoticeIdentity`), so one named visit names the matchUp's notice
 */
type Notice = { context: 'remove' | 'release'; drawPosition: number; segment: number; named: boolean };

type Sim = {
  drawDefinition: DrawDefinition;
  inContextDrawMatchUps: HydratedMatchUp[];
  byId: Map<string, SimMatchUp>;
  byStructure: Map<string, SimMatchUp[]>;
  byes: Set<string>;
  participants: Set<string>;
  winnerLinkRounds: Set<string>;
  propagatesBye: boolean;
  notices: Map<string, Notice>;
  noticeWrites: { matchUpId: string; write: Notice; positions: number[]; matchUpStatus?: MatchUpStatusUnion }[];
  clearedWinners: Map<string, number>;
  initial: Map<string, { positions: number[]; matchUpStatus?: MatchUpStatusUnion }>;
  withdrawn: { structureId: string; drawPosition: number; quiet: boolean; segment: number }[];
  segment: number;
  steps: number;
  failed: boolean;
  silent?: Set<string>;
  /**
   * whether the removal being walked holds the event: every positionClear task passes on the event it is handed, and
   * `removeDirectedBye` (DEA:3076) hands it one; `removeSubsequentRoundsParticipant` (positionClear.ts:250) and the
   * round-1 loser cascade's `drawPositionRemovals` (positionClear.ts:1239, :1284) are handed none, nor so anything under them
   */
  named: boolean;
};

/** v1's removal entered with no event: every notice made under it, however deep, names none */
function eventless(sim: Sim, walk: () => boolean): boolean {
  const named = sim.named;
  sim.named = false;
  const walked = walk();
  sim.named = named;
  return walked;
}

const seatKey = (structureId: string, drawPosition: number) => `${structureId}|${drawPosition}`;
const roundKey = (structureId: string, roundNumber?: number) => `${structureId}|${roundNumber}`;
const positionsOf = (positions?: (number | undefined)[]) =>
  (positions ?? []).filter((position): position is number => !!position).sort((a, b) => a - b);

/** a matchUp the walk may write: a BYE or to be played, holding nothing of a result */
function clean(matchUp: SimMatchUp): boolean {
  const { stored } = matchUp;
  return (
    (matchUp.matchUpStatus === TO_BE_PLAYED || matchUp.matchUpStatus === BYE) &&
    !stored.winningSide &&
    !checkScoreHasValue({ score: stored.score }) &&
    !holdsReasons(stored) &&
    !Object.keys(stored.sideExitProvenance ?? {}).length &&
    !stored.sides?.some((side) => (side as { lineUp?: unknown[] } | undefined)?.lineUp?.length)
  );
}

function fail(sim: Sim): false {
  sim.failed = true;
  return false;
}

function announce(sim: Sim, matchUpId: string, notice: Omit<Notice, 'segment'>) {
  // v1's notice buffer keeps a matchUp re-announced later in the call at that later place, with the later context
  const named = notice.named || !!sim.notices.get(matchUpId)?.named;
  sim.notices.delete(matchUpId);
  const written = { ...notice, named, segment: sim.segment };
  sim.notices.set(matchUpId, written);
  const matchUp = sim.byId.get(matchUpId)!;
  sim.noticeWrites.push({
    matchUpId,
    write: written,
    positions: [...matchUp.positions],
    matchUpStatus: matchUp.matchUpStatus,
  });
}

const initialRound = (matchUps: SimMatchUp[], drawPosition?: number) =>
  drawPosition
    ? matchUps
        .filter((matchUp) => matchUp.positions.includes(drawPosition))
        .map(({ roundNumber }) => roundNumber ?? 0)
        .sort((a, b) => a - b)[0]
    : undefined;

/** the latest earlier round of the structure holding the position: the matchUp that delivered it */
function latestFeeder(matchUps: SimMatchUp[], matchUp: SimMatchUp, drawPosition: number) {
  const feeders = matchUps.filter(
    (candidate) =>
      (candidate.roundNumber ?? 0) < (matchUp.roundNumber ?? 0) && candidate.positions.includes(drawPosition),
  );
  return feeders.length
    ? feeders.reduce((latest, candidate) =>
        (candidate.roundNumber ?? 0) > (latest.roundNumber ?? 0) ? candidate : latest,
      )
    : undefined;
}

/** v1's `clearDrawPosition` (`announced`, its structure's assignments announced) or `drawPositionRemovals` alone */
function clearSeat(sim: Sim, structureId: string, drawPosition: number, announced: boolean): boolean {
  if (!sim.byes.has(seatKey(structureId, drawPosition))) return fail(sim);
  sim.withdrawn.push({ structureId, drawPosition, quiet: !announced, segment: sim.segment });
  return removals(sim, structureId, drawPosition);
}

type Pairing = {
  roundNumber: number;
  targetDrawPosition: number;
  pairedDrawPosition?: number;
  relevantPair: (number | undefined)[];
  byeAdvancedPair?: (number | undefined)[];
};

type RoundPairs = { pairedDrawPositions?: (number | undefined)[][]; matchUpsCount?: number };

/** v1's `holeCarriedOnto`: the pair of the next round a lone matchUp feeds, structurally, while it holds a hole too */
function holeCarriedOnto(relevantPair: (number | undefined)[], profile?: RoundPairs, nextProfile?: RoundPairs) {
  const index = profile?.pairedDrawPositions?.findIndex((pair) => pair === relevantPair) ?? -1;
  const nextPairs = nextProfile?.pairedDrawPositions;
  if (index < 0 || !nextPairs?.length) return undefined;
  const chunkFactor = (profile?.matchUpsCount ?? 0) / (nextProfile?.matchUpsCount ?? 0);
  if (!Number.isInteger(chunkFactor) || chunkFactor < 1) return undefined;
  const fedPair = nextPairs[Math.floor(index / chunkFactor)];
  return fedPair?.some((position) => !position) ? fedPair : undefined;
}

/** v1's `buildPairingDetails`: every round of the structure, a BYE partner standing in the next round transitive */
function pairingDetails(
  sim: Sim,
  structureId: string,
  drawPosition: number,
  roundProfile: RoundProfile = {},
): Pairing[] {
  const roundNumbers = Object.keys(roundProfile).map(Number);
  let target = drawPosition;
  const details: Pairing[] = [];
  for (const roundNumber of roundNumbers) {
    const profile = roundProfile[roundNumber];
    const relevantPair = profile?.pairedDrawPositions?.find((pair: (number | undefined)[]) => pair.includes(target));
    if (!relevantPair) continue;
    const paired = relevantPair.find((position: number | undefined) => position !== target);
    const nextProfile = roundProfile[roundNumber + 1];
    // a hole's partner: what it carried on is looked for in the matchUp its own matchUp feeds (`holeCarriedOnto`)
    if (!paired) {
      const fedPair = holeCarriedOnto(relevantPair, profile, nextProfile);
      details.push({
        roundNumber,
        targetDrawPosition: target,
        relevantPair,
        ...(fedPair ? { byeAdvancedPair: fedPair } : {}),
      });
      continue;
    }
    const inNext = nextProfile?.pairedDrawPositions?.find((pair: (number | undefined)[]) => pair.includes(paired));
    const transitive =
      sim.byes.has(seatKey(structureId, paired)) && !!inNext && nextProfile?.drawPositions?.includes(paired);
    details.push({
      roundNumber,
      targetDrawPosition: target,
      pairedDrawPosition: paired,
      relevantPair,
      ...(!transitive && inNext ? { byeAdvancedPair: inNext } : {}),
    });
    if (transitive) target = paired;
  }
  return details;
}

/** v1's `drawPositionRemovals`: the seat emptied, then the removal tasks the pairing builds, each in its round */
function removals(sim: Sim, structureId: string, drawPosition: number): boolean {
  sim.steps += 1;
  if (sim.steps > SETTLE_PASS_LIMITS.exitLevels * 8) return fail(sim);
  const structure = sim.drawDefinition.structures?.find((candidate) => candidate.structureId === structureId);
  if (!structure || structure.structureType === CONTAINER) return fail(sim);
  const key = seatKey(structureId, drawPosition);
  // a participant cleared releases what winner links carried for them (`releaseAcrossWinnerLinks`): v1's
  if (sim.participants.has(key)) return fail(sim);
  const clearedBye = sim.byes.delete(key);
  const matchUps = sim.byStructure.get(structureId) ?? [];
  const live = matchUps.map((matchUp) => ({ ...matchUp.stored, drawPositions: matchUp.positions }));
  const { roundProfile, roundMatchUps } = getRoundMatchUps({ matchUps: live as unknown as MatchUp[] });
  const details = pairingDetails(sim, structureId, drawPosition, roundProfile);
  const tasks = details.flatMap((detail) => [
    { roundNumber: detail.roundNumber, target: detail.targetDrawPosition, pair: detail.relevantPair },
    ...(detail.byeAdvancedPair
      ? [{ roundNumber: detail.roundNumber + 1, target: detail.pairedDrawPosition, pair: detail.byeAdvancedPair }]
      : []),
  ]);
  for (const { roundNumber, target, pair } of tasks) {
    // each task finds its matchUp by the positions it holds now: an earlier task's release can leave it nothing
    const ids = new Set((roundMatchUps?.[roundNumber] ?? []).map((matchUp) => matchUp.matchUpId));
    const targetMatchUp = matchUps.find(
      (matchUp) => ids.has(matchUp.matchUpId) && overlap(matchUp.positions, positionsOf(pair)),
    );
    if (!targetMatchUp) continue;
    // a hole's task names no position to take out of later rounds (stored positions hold no hole)
    if (target && !subsequentRounds(sim, matchUps, target, roundNumber)) return false;
    if (!removeDrawPosition(sim, matchUps, targetMatchUp, drawPosition)) return false;
  }
  // a BYE in the structure's last round advanced its pair across a WINNER link (`releaseLinkedWinnerAdvancement`): v1's
  if (clearedBye) {
    for (const { roundNumber, pairedDrawPosition } of details) {
      if (
        pairedDrawPosition &&
        !roundProfile?.[roundNumber + 1] &&
        sim.winnerLinkRounds.has(roundKey(structureId, roundNumber))
      )
        return fail(sim);
    }
  }
  return !sim.failed;
}

/** v1's `removeSubsequentRoundsParticipant`: the position out of every later round holding it, past its first */
function subsequentRounds(sim: Sim, matchUps: SimMatchUp[], target: number, roundNumber: number): boolean {
  const first = initialRound(matchUps, target);
  const relevant = matchUps.filter(
    (matchUp) =>
      (matchUp.roundNumber ?? 0) >= roundNumber && matchUp.roundNumber !== first && matchUp.positions.includes(target),
  );
  return eventless(sim, () => relevant.every((matchUp) => removeDrawPosition(sim, matchUps, matchUp, target)));
}

/** the position reached this matchUp because its opponent in the feeding matchUp is a BYE (`advancedByOpponentsBye`) */
function advancedByOpponentsBye(sim: Sim, matchUps: SimMatchUp[], matchUp: SimMatchUp, drawPosition: number) {
  const feeder = latestFeeder(matchUps, matchUp, drawPosition);
  return !!feeder?.positions.some(
    (position) => position !== drawPosition && sim.byes.has(seatKey(matchUp.structureId, position)),
  );
}

/** v1's `removeDrawPosition`, its status after the removal, the undecided advancements released, the loser cascade */
function removeDrawPosition(sim: Sim, matchUps: SimMatchUp[], matchUp: SimMatchUp, drawPosition: number): boolean {
  if (!clean(matchUp)) return fail(sim);
  const { structureId } = matchUp;
  const initialPositions = matchUp.positions.slice();
  const initialStatus = matchUp.matchUpStatus;
  const first = initialRound(matchUps, drawPosition);
  const keeps = advancedByOpponentsBye(sim, matchUps, matchUp, drawPosition);
  if (!keeps && first && (matchUp.roundNumber ?? 0) > first) {
    matchUp.positions = matchUp.positions.filter((position) => position !== drawPosition);
    // a participant's position across a WINNER link out of this round (`releaseLinkedWinnerAdvancement`): v1's. A BYE's
    // position names nobody to release there, and v1 returns without a write (DOUBLE_ELIMINATION's Backdraw final)
    if (
      sim.winnerLinkRounds.has(roundKey(structureId, matchUp.roundNumber)) &&
      sim.participants.has(seatKey(structureId, drawPosition))
    )
      return fail(sim);
  }
  const containsBye = matchUp.positions.some((position) => sim.byes.has(seatKey(structureId, position)));
  matchUp.matchUpStatus = containsBye ? BYE : TO_BE_PLAYED;
  sim.clearedWinners.set(matchUp.matchUpId, sim.segment);
  const noChange = initialPositions.includes(drawPosition) && initialStatus === matchUp.matchUpStatus;
  if (!noChange) announce(sim, matchUp.matchUpId, { context: 'remove', drawPosition, named: sim.named });
  // A positions-only change has no notice. A later BYE advance must cover it in the same call.
  else if (initialPositions.length !== matchUp.positions.length) {
    if (!sim.silent) return fail(sim);
    sim.silent.add(matchUp.matchUpId);
  }
  if (!releaseUndecided(sim, matchUp, drawPosition, initialPositions, initialStatus)) return false;
  return containsBye || loserCascade(sim, matchUp);
}

/** v1's `releaseUndecidedAdvancements`: a matchUp left to be played that was a BYE releases what it advanced */
function releaseUndecided(
  sim: Sim,
  matchUp: SimMatchUp,
  drawPosition: number,
  initialPositions: number[],
  initialStatus?: MatchUpStatusUnion,
): boolean {
  if (!matchUp.roundNumber || matchUp.matchUpStatus !== TO_BE_PLAYED) return true;
  if (initialStatus !== BYE && !isAnyExit(initialStatus)) return true;
  for (const advanced of initialPositions) {
    if (advanced === drawPosition) continue;
    if (!release(sim, matchUp.structureId, matchUp.roundNumber + 1, advanced)) return false;
  }
  return true;
}

/** v1's `releaseAdvancedDrawPositionAcrossLinks` (`withdrawingExit`) on matchUps holding nothing of a result */
function release(sim: Sim, structureId: string, fromRoundNumber: number, drawPosition: number): boolean {
  sim.steps += 1;
  if (sim.steps > SETTLE_PASS_LIMITS.exitLevels * 8) return fail(sim);
  const matchUps = sim.byStructure.get(structureId) ?? [];
  const first = initialRound(matchUps, drawPosition);
  const isBye = sim.byes.has(seatKey(structureId, drawPosition));
  const releasable = matchUps.filter(
    (matchUp) =>
      (matchUp.roundNumber ?? 0) >= fromRoundNumber &&
      matchUp.roundNumber !== first &&
      matchUp.positions.includes(drawPosition),
  );
  const releasedRounds: number[] = [];
  for (const matchUp of releasable) {
    if (!clean(matchUp)) return fail(sim);
    // a position advanced by a BYE is never released (`advancedByBye`), and a BYE's release vacates a BYE matchUp and
    // recurses on what stays (`vacatedByes`): v1's
    const feeder = latestFeeder(matchUps, matchUp, drawPosition);
    if (isBye || feeder?.positions.some((position) => sim.byes.has(seatKey(structureId, position)))) return fail(sim);
    matchUp.positions = matchUp.positions.filter((position) => position !== drawPosition);
    releasedRounds.push(matchUp.roundNumber ?? 0);
    announce(sim, matchUp.matchUpId, { context: 'release', drawPosition, named: sim.named });
  }
  // released rounds release across WINNER links (`releaseLinkedWinnerAdvancement`): v1's
  if (releasedRounds.some((roundNumber) => sim.winnerLinkRounds.has(roundKey(structureId, roundNumber))))
    return fail(sim);
  return true;
}

/**
 * does a BYE on this loser seat still stand (`byeSeatStands`): only where no feeder of the seat sends nobody is the
 * answer the plain one (no). A feeder that sends nobody (`feederSendsNobody`: it holds a BYE, is a double exit, decided
 * with nobody to lose, or holds a pending produced exit), a link condition, or a feeder holding a result is v1's
 */
function seatFree(sim: Sim, structureId: string, drawPosition: number): boolean {
  if (!sim.byes.has(seatKey(structureId, drawPosition))) return true;
  for (const feeder of sim.inContextDrawMatchUps) {
    if (!feeder.loserMatchUpId || feeder.collectionId) continue;
    const { targetMatchUps, targetLinks } =
      positionTargets({
        matchUpId: feeder.matchUpId,
        inContextDrawMatchUps: sim.inContextDrawMatchUps,
        drawDefinition: sim.drawDefinition,
      }) ?? {};
    if (targetMatchUps?.loserMatchUp?.structureId !== structureId) continue;
    if (targetMatchUps.loserTargetDrawPosition !== drawPosition) continue;
    const live = sim.byId.get(feeder.matchUpId);
    if (targetLinks?.loserTargetLink?.linkCondition || !live || !clean(live)) return false;
    const holdsBye = live.positions.some((position) => sim.byes.has(seatKey(live.structureId, position)));
    if (holdsBye || isDoubleExit(live.matchUpStatus)) return false;
  }
  return true;
}

/** v1's `handleLoserMatchUpRemoval`: a matchUp left with no BYE takes back the BYE it sent to its loser seat */
function loserCascade(sim: Sim, matchUp: SimMatchUp): boolean {
  if (!matchUp.stored.loserMatchUpId) return true;
  const { targetMatchUps } =
    positionTargets({
      matchUpId: matchUp.matchUpId,
      inContextDrawMatchUps: sim.inContextDrawMatchUps,
      drawDefinition: sim.drawDefinition,
    }) ?? {};
  const loserMatchUp = targetMatchUps?.loserMatchUp && sim.byId.get(targetMatchUps.loserMatchUp.matchUpId);
  if (!loserMatchUp) return fail(sim);
  if (loserMatchUp.structureId === matchUp.structureId) return true;
  const { structureId } = loserMatchUp;
  // a fed seat (`consolationCleanup`) is v1's
  if (loserMatchUp.roundNumber !== 1) return fail(sim);
  const drawPosition = targetMatchUps?.loserTargetDrawPosition;
  if (!drawPosition || !seatFree(sim, structureId, drawPosition)) return fail(sim);
  // the round-1 cascade clears the seat whatever it holds: a BYE is withdrawn; an empty seat (a consolation's, before any
  // loser arrives) has its removal tasks run too, which change nothing (the seat's position went on only through a BYE
  // opposite, which keeps it: `advancedByOpponentsBye`); a participant there is v1's
  if (sim.byes.has(seatKey(structureId, drawPosition)))
    return eventless(sim, () => clearSeat(sim, structureId, drawPosition, false));
  if (sim.participants.has(seatKey(structureId, drawPosition))) return fail(sim);
  sim.withdrawn.push({ structureId, drawPosition, quiet: true, segment: sim.segment });
  return eventless(sim, () => removals(sim, structureId, drawPosition));
}

/** a BYE advance `reconcileByeAdvancements` owes after the call: a BYE matchUp whose other position has not gone on */
function owesByeAdvance(sim: Sim): boolean {
  for (const matchUp of sim.byId.values()) {
    const next = matchUp.stored.winnerMatchUpId && sim.byId.get(matchUp.stored.winnerMatchUpId);
    if (!next || next.structureId !== matchUp.structureId) continue;
    const byes = matchUp.positions.filter((position) => sim.byes.has(seatKey(matchUp.structureId, position)));
    const other = matchUp.positions.find((position) => !sim.byes.has(seatKey(matchUp.structureId, position)));
    if (byes.length !== 1 || !other) continue;
    if (next.positions.length < 2 && !next.positions.includes(other)) return true;
  }
  return false;
}

/** Advance a freed seat through the BYEs left after both withdrawals. Every silent removal needs a
 * placement on the same matchUp to publish its final positions. Stop at the first unresolved overlap.
 */
function releasedAdvancements(sim: Sim): OutcomeOp[] | undefined {
  const ops: OutcomeOp[] = [];
  const advanced = new Set<string>();
  for (const { structureId, drawPosition } of sim.withdrawn) {
    if (sim.participants.has(seatKey(structureId, drawPosition))) return undefined;
    const matchUps = sim.byStructure.get(structureId) ?? [];
    const first = initialRound(matchUps, drawPosition);
    let at = matchUps.find((m) => m.roundNumber === first && m.positions.includes(drawPosition));
    while (at && at.matchUpStatus === BYE && at.stored.winnerMatchUpId && at.positions.length === 2) {
      const next = sim.byId.get(at.stored.winnerMatchUpId);
      if (
        !next ||
        next.structureId !== structureId ||
        !next.roundNumber ||
        !at.roundNumber ||
        next.roundNumber <= at.roundNumber
      )
        return undefined;
      if (!next.positions.includes(drawPosition)) {
        if (next.positions.length > 1 || !clean(next) || advanced.has(next.matchUpId)) return undefined;
        const matchUpId = next.matchUpId;
        next.positions = [...next.positions, drawPosition].sort((a, b) => a - b);
        advanced.add(matchUpId);
        ops.push(
          {
            op: 'setMatchUpDrawPositions',
            matchUpId,
            drawPositions: next.positions,
            advancesThroughBye: true,
            announcesEvent: true,
          },
          { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
        );
      }
      at = next;
    }
  }
  if ([...(sim.silent ?? [])].some((id) => !advanced.has(id))) return undefined;
  return ops;
}

export type UnwindSeat = { structureId: string; drawPosition: number };

/**
 * The ops of v1's removal of the BYEs at these seats, walked in v1's order (the produced exit's unfillable seat first,
 * then the double exit's own), one list per seat: the assignments it withdrew (its structure announced), then each matchUp
 * whose last notice it wrote, in the order v1's notice buffer leaves them, with that notice's context. Undefined where the
 * walk abstains.
 */
export function unwindWalk({
  inContextDrawMatchUps,
  drawDefinition,
  propagatesBye,
  seats,
  visits,
  settleReleased,
  reopens,
}: {
  settleReleased?: boolean;
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  propagatesBye: boolean;
  seats: UnwindSeat[];
  /** filled with the matchUps whose every visit v1 makes with no event (`Sim.named`) */
  visits?: { unnamed: Set<string> };
  /** The caller separately certifies and withdraws this final's linked advance. */
  reopens?: string;
}): OutcomeOp[][] | undefined {
  const sim = simulation(drawDefinition, inContextDrawMatchUps, propagatesBye);
  if (settleReleased) sim.silent = new Set();
  if (reopens) {
    const final = sim.byId.get(reopens);
    if (!final?.roundNumber) return undefined;
    const round = sim.byStructure.get(final.structureId)?.filter((m) => m.roundNumber === final.roundNumber);
    if (round?.length !== 1 || !sim.winnerLinkRounds.delete(roundKey(final.structureId, final.roundNumber)))
      return undefined;
  }
  for (const [segment, { structureId, drawPosition }] of seats.entries()) {
    sim.segment = segment;
    if (!clearSeat(sim, structureId, drawPosition, true)) return undefined;
  }
  const advanced = settleReleased ? releasedAdvancements(sim) : [];
  if (!advanced || sim.failed || owesByeAdvance(sim)) return undefined;
  const segments: OutcomeOp[][] = seats.map(() => []);
  for (const { structureId, drawPosition, segment } of sim.withdrawn)
    segments[segment].push({
      op: 'withdrawBye',
      structureId,
      drawPosition,
      // positionClear writes winningSide even when its value comparison suppresses the notice.
      clearedWinnerIds: [...sim.clearedWinners]
        .filter(([id, clearedIn]) => clearedIn === segment && !sim.notices.has(id))
        .map(([id]) => id),
      announcesAssignments: false,
    });
  if (!noticeOps(sim, segments)) return undefined;
  for (const [matchUpId, notice] of sim.notices) if (!notice.named) visits?.unnamed.add(matchUpId);
  for (const { structureId, quiet, segment } of sim.withdrawn) {
    if (!quiet)
      segments[segment].push({
        op: 'announcePositionAssignments',
        structureId,
        announcesEvent: false,
        announcesTournament: false,
      });
  }
  if (advanced.length) segments[sim.segment].push(...advanced);
  return segments;
}

/**
 * v1's `withdrawOwnAdvancement` (`doubleExitAdvancement`): a converged double exit's own positions, found in the matchUp
 * it produces into, released across the links they went over (`releaseAdvancedDrawPositionAcrossLinks`, `withdrawingExit`)
 * from that matchUp's round on, as the release walk runs it. Undefined where the walk abstains.
 */
export function releaseWalk({
  inContextDrawMatchUps,
  fromRoundNumber,
  drawDefinition,
  drawPositions,
  propagatesBye,
  structureId,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  fromRoundNumber: number;
  drawPositions: number[];
  propagatesBye: boolean;
  structureId: string;
}): OutcomeOp[] | undefined {
  const sim = simulation(drawDefinition, inContextDrawMatchUps, propagatesBye);
  for (const drawPosition of drawPositions)
    if (!release(sim, structureId, fromRoundNumber, drawPosition)) return undefined;
  const segments: OutcomeOp[][] = [[]];
  if (sim.failed || !noticeOps(sim, segments)) return undefined;
  // the cascade hands the release its event and tournament (`withdrawOwnAdvancement`), so each release names them
  return segments[0].map((op) => {
    if (op.op !== 'setMatchUpDrawPositions' || !op.releasedDrawPosition) return op;
    const { announcesContext: _bare, ...named } = op;
    return named;
  });
}

/** the draw as the walk reads it: its matchUps' stored positions and statuses, its BYEs and its participants */
function simulation(
  drawDefinition: DrawDefinition,
  inContextDrawMatchUps: HydratedMatchUp[],
  propagatesBye: boolean,
): Sim {
  const sim: Sim = {
    drawDefinition,
    inContextDrawMatchUps,
    byId: new Map(),
    byStructure: new Map(),
    byes: new Set(),
    participants: new Set(),
    winnerLinkRounds: new Set(
      (drawDefinition.links ?? [])
        .filter((link) => link.linkType === WINNER)
        .map((link) => roundKey(link.source.structureId, link.source.roundNumber)),
    ),
    propagatesBye,
    notices: new Map(),
    noticeWrites: [],
    clearedWinners: new Map(),
    initial: new Map(),
    withdrawn: [],
    segment: 0,
    steps: 0,
    failed: false,
    named: true,
  };
  const inContext = new Map(inContextDrawMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp]));
  for (const structure of drawDefinition.structures ?? []) {
    if (structure.structureType === CONTAINER) continue;
    const list: SimMatchUp[] = [];
    for (const raw of matchUpsOf(structure) ?? []) {
      const stored = inContext.get(raw.matchUpId);
      if (!stored || stored.collectionId) continue;
      const matchUp: SimMatchUp = {
        matchUpId: raw.matchUpId,
        structureId: structure.structureId,
        roundNumber: raw.roundNumber,
        roundPosition: raw.roundPosition,
        positions: positionsOf(raw.drawPositions),
        matchUpStatus: raw.matchUpStatus,
        stored,
      };
      list.push(matchUp);
      sim.byId.set(matchUp.matchUpId, matchUp);
      sim.initial.set(matchUp.matchUpId, { positions: matchUp.positions, matchUpStatus: raw.matchUpStatus });
    }
    sim.byStructure.set(structure.structureId, list);
    for (const assignment of positionAssignmentsOf(structure) ?? []) {
      const key = seatKey(structure.structureId, assignment.drawPosition);
      if (assignment.bye) sim.byes.add(key);
      if (assignment.participantId) sim.participants.add(key);
    }
  }
  return sim;
}

/** each matchUp the walk announced, in its segment, as its last notice leaves it; its structure stamped once */
function noticeOps(sim: Sim, segments: OutcomeOp[][]): boolean {
  const stamped = new Set<string>();
  for (const { matchUpId, write: notice, positions, matchUpStatus } of sim.noticeWrites) {
    const written = matchUpOps(sim, matchUpId, notice, { positions, matchUpStatus });
    if (!written) return false;
    segments[notice.segment].push(...written);
    // v1's notice stamps the matchUp's structure (`modifyMatchUpNotice`)
    const structureId = sim.byId.get(matchUpId)?.structureId;
    if (structureId && !stamped.has(structureId)) {
      stamped.add(structureId);
      segments[notice.segment].push({ op: 'stampUpdatedAt', entity: 'structure', id: structureId });
    }
  }
  return true;
}

/** a matchUp the walk wrote, as it stands after the walk, announced with the context of its last notice */
function matchUpOps(
  sim: Sim,
  matchUpId: string,
  notice: Notice,
  snapshot: Pick<SimMatchUp, 'positions' | 'matchUpStatus'>,
): OutcomeOp[] | undefined {
  const current = sim.byId.get(matchUpId);
  const before = sim.initial.get(matchUpId);
  if (!current || !before) return undefined;
  const matchUp = { ...current, ...snapshot };
  const ops: OutcomeOp[] = [];
  if (before.matchUpStatus === BYE && matchUp.matchUpStatus === TO_BE_PLAYED)
    ops.push({ op: 'clearMatchUpBye', matchUpId, drawPosition: notice.drawPosition });
  else if (before.matchUpStatus !== matchUp.matchUpStatus) return undefined;
  const positionsChanged = before.positions.join() !== matchUp.positions.join();
  if (notice.context === 'release') {
    ops.push({
      op: 'setMatchUpDrawPositions',
      matchUpId,
      drawPositions: matchUp.positions,
      releasedDrawPosition: notice.drawPosition,
      announcesContext: false,
    });
  } else if (positionsChanged || before.matchUpStatus === matchUp.matchUpStatus) {
    // a matchUp announced with nothing of it changed (the removed position already gone from it): v1's notice stands
    ops.push({
      op: 'setMatchUpDrawPositions',
      matchUpId,
      drawPositions: matchUp.positions,
      withdrawnByePosition: notice.drawPosition,
    });
  }
  ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId });
  return ops;
}

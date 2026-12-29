import { byeDualsHoldingLineResults, departedTeamDuals, dualTeams } from '@Mutate/matchUps/score/clearDualLineResults';
import { hasStaleDualScoredTime, hasStaleScoredTime } from '@Mutate/matchUps/matchUpStatus/reconcileScoredTimes';
import { findMissedLinkAdvancements } from '@Mutate/matchUps/matchUpStatus/reconcileMissedLinkAdvancements';
import { findMisplacedProvenance } from '@Mutate/matchUps/matchUpStatus/reconcileProvenanceSides';
import { hasHeldExitWork } from '@Mutate/drawDefinitions/positionGovernor/heldExitWork';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import {
  getUnearnedLinkAdvancements,
  type UnearnedLinkAdvancement,
} from '@Query/drawDefinition/getUnearnedLinkAdvancements';
import { hasStaleExitOrigins } from '@Mutate/matchUps/matchUpStatus/reconcileStaleExitOrigins';
import { byeMatchUpsHoldingResults } from '@Mutate/matchUps/matchUpStatus/reconcileByeResults';
import { findOwedByeAdvance } from '@Mutate/matchUps/matchUpStatus/reconcileByeAdvancements';
import { enteredDecider } from './plan/heldByEnteredResult';
import { claimAssignment, claimEdges } from './plan/placementClaims';
import { findOwed } from '@Mutate/matchUps/matchUpStatus/forwardWork';
import { findOwedCarry } from '@Mutate/matchUps/matchUpStatus/owedCarry';
import { findReservationWork } from '@Query/drawDefinition/consolationReservations';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { getDeciderFinals } from '@Query/drawDefinition/deciderStructures';
import { isDoubleExit, isExit } from '@Validators/isExit';
import {
  deciderHasWork,
  getDeciderTriggers,
  getDeciderSnapshot,
} from '@Mutate/matchUps/matchUpStatus/reconcileDecider';

// constants and types
import type { DrawDefinition, Event, MatchUpStatusUnion, Tournament } from '@Types/tournamentTypes';
import { BYE, RETIRED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { WorkingView } from './overlay';
import type { OutcomeOp } from './ops';

/**
 * THE SETTLE PASSES' HAS-WORK PREDICATES (executor plan § 6: mirror v1's passes, each skipped
 * when it has no work). Asked of the working view, the draw as the plan's ops leave it, after v1's write and before its
 * settle passes would run. v2 owns a call only if every predicate is false.
 *
 * A predicate is one of two kinds:
 *  - EXACT: the pass's own detector, exported from the pass and run on the working view, so the two cannot drift;
 *  - SCOPE: where the pass decides inside the writer that acts (`propagateConsolationBye`, the double-exit settles,
 *    the decider), the call's ops say whether it is in the pass's reach. True whenever it could have work.
 * A false true only makes v2 abstain; a false false is a miss, and the census tallies both per pass against v1's
 * per-pass write reports (`settleTelemetry`).
 *
 * The site names are `setMatchUpStatus`'s `observePass` sites.
 */
export type SettleSite =
  | 'settleExitOrigins'
  | 'reconcileConsolationReservations'
  | 'reconcileStaleExitOrigins'
  | 'reconcileCarriesPastByes'
  | 'settleHeldExits'
  | 'reconcileByeAdvancements'
  | 'reconcileMissedLinkAdvancements'
  | 'reconcileProvenanceSides'
  | 'reconcileDeciders'
  | 'settleForwardConsequences'
  | 'reconcileLinkAdvancements'
  | 'reconcileDepartedTeamLines'
  | 'reconcileByeResults'
  | 'reconcileByeDualLines'
  | 'reconcileScoredTimes';

/** the marker a call's predictions are recorded under, so a call that predicts no work is still seen */
export const PREDICTED_CALL = '(call)';

// A hand BYE closes one of the two linked places. When the other
// already belongs to either feeder, a late winner has no vacant seat.
function filledBesideBye(draw: DrawDefinition, target: HydratedMatchUp, matches: HydratedMatchUp[]) {
  if (target.matchUpStatus !== BYE || target.roundNumber !== 1) return false;
  const structure = draw.structures?.find((s) => s.structureId === target.structureId);
  const seats = positionAssignmentsOf(structure);
  if (seats?.length !== 2 || !seats.some((s) => s.bye && !s.byeFromPropagation)) return false;
  if (seats.every((seat) => seat.bye && !seat.byeFromPropagation)) return true;
  const occupant = seats.find((s) => s.participantId)?.participantId;
  return (
    occupant &&
    matches.some((m) => {
      if (!m.winningSide) return false;
      const side = m.sides?.find((s) => s.participantId === occupant)?.sideNumber;
      if (!side) return false;
      return (side === m.winningSide ? m.winnerMatchUpId : m.loserMatchUpId) === target.matchUpId;
    })
  );
}

// A reset preserves the player in a reserved qualifier seat.
// A player may also have won into this round within the receiving
// structure. Neither seat came from the undecided match across the link.
function placedIndependently(
  before: DrawDefinition,
  playingStructureId: string | undefined,
  matches: HydratedMatchUp[],
  { participantId, targetMatchUp, link }: UnearnedLinkAdvancement,
) {
  if (targetMatchUp.tieMatchUps || targetMatchUp.collectionId) return false;
  const structure = before.structures?.find((s) => s.structureId === targetMatchUp.structureId);
  if (
    playingStructureId === targetMatchUp.structureId &&
    positionAssignmentsOf(structure)?.some((a) => a.qualifier && a.participantId === participantId)
  )
    return true;
  return matches.some(
    (m) =>
      m.structureId === targetMatchUp.structureId &&
      m.roundNumber === link.target.roundNumber - 1 &&
      m.winnerMatchUpId === targetMatchUp.matchUpId &&
      !!m.winningSide &&
      m.sides?.some((s) => s.sideNumber === m.winningSide && s.participantId === participantId),
  );
}

type SettleWorkArgs = {
  /** the draw as the call found it, stored shape */
  drawDefinition: DrawDefinition;
  /** the call's one hydration of that draw */
  inContextDrawMatchUps: HydratedMatchUp[];
  propagateRetirementAsExit?: boolean;
  propagateExitStatus?: boolean;
  /** the call's matchUp has a loser link: the only way v1 propagates a single exit (`directLoser`) */
  loserLinked?: boolean;
  /**
   * the call's matchUp is in a round robin group, is a TEAM line, or is a final with no winner link out: a double exit
   * there produces nothing (`doubleExitAdvancement`)
   */
  contained?: boolean;
  /** the seat the call's loser is directed to holds a BYE an earlier propagated exit left: the loser does not arrive */
  loserSeatStandsAsBye?: boolean;
  /** the call's own matchUp, which `settleRederivedDoubleExits` leaves to the call's own write */
  matchUpId?: string;
  /** the team match of the line the call is for */
  dualMatchUpId?: string;
  tournamentRecord?: Tournament;
  working: WorkingView;
  ops: OutcomeOp[];
  event?: Event;
};

// Re-sorting the two players can reverse the side numbers when they
// meet again. The result stands if its winner is the one who inherited
// that path, including a finalist outside the exchange.
function exchangedDecider(args: SettleWorkArgs, finalId: string) {
  const { ops, working, inContextDrawMatchUps: before } = args;
  if (finalId === args.matchUpId || !ops.some((op) => op.op === 'exchangeDrawPositions')) return false;
  const source = before.find((m) => m.matchUpId === args.matchUpId);
  const [a, b] = source?.sides?.map((s) => s.participantId) ?? [];
  if (!a || !b || source?.tieMatchUps) return false;
  function trade(id: string) {
    if (id === a) return b;
    return id === b ? a : id;
  }
  const original = before.find((m) => m.matchUpId === finalId);
  const winner = original?.sides?.find((s) => s.sideNumber === original.winningSide)?.participantId;
  const final = working.inContextDrawMatchUps.find((m) => m.matchUpId === finalId);
  if (
    !winner ||
    !final?.winnerMatchUpId ||
    final.winnerMatchUpId !== final.loserMatchUpId ||
    final.sides?.find((s) => s.sideNumber === final.winningSide)?.participantId !== trade(winner)
  )
    return false;

  const match = working.inContextDrawMatchUps.find((m) => m.matchUpId === final.winnerMatchUpId);
  if (!match || !enteredDecider(match)) return false;
  const prior = before.find((m) => m.matchUpId === match.matchUpId);
  return (
    prior?.matchUpStatus === match.matchUpStatus &&
    prior?.winningSide === match.winningSide &&
    prior?.sides?.some((side) => {
      const id = side.participantId;
      return (
        id &&
        id !== trade(id) &&
        match.sides?.some((s) => s.drawPosition === side.drawPosition && s.participantId === trade(id))
      );
    })
  );
}

// The forward detector sees the other free seat beside a hand BYE.
// Only the link's own position can receive this loss.
function forwardWork(args: SettleWorkArgs) {
  const { drawDefinition, inContextDrawMatchUps, matchUpsMap } = args.working;
  const { propagateExitStatus, tournamentRecord, event } = args;
  const done = new Set<string>();
  const draw = { drawDefinition, inContextDrawMatchUps };
  const reading = { ...draw, matchUpsMap, propagateExitStatus, tournamentRecord, event, done };
  const owed = findOwed(reading);
  if (!owed) return false;
  const feeder = inContextDrawMatchUps.find((m) => m.matchUpId === owed.matchUpId);
  if (!feeder?.winningSide || feeder.tieMatchUps || !feeder.loserMatchUpId || !owed.key.startsWith('loser:'))
    return true;
  const { loserMatchUp: match, loserTargetDrawPosition: position } = claimEdges(draw, feeder).targetMatchUps ?? {};
  if (!match || !position || match.winnerMatchUpId || match.matchUpStatus !== BYE) return true;
  const seat = claimAssignment(draw, match, position);
  if (!seat?.bye || seat.byeFromPropagation) return true;
  done.add(owed.key);
  return !!findOwed(reading);
}

/** the settle passes the working view says have work, in v1's order */
export function predictSettleWork(args: SettleWorkArgs): SettleSite[] {
  const { working, ops } = args;
  const view = working.inContextDrawMatchUps;
  const draw = working.drawDefinition;
  const map = working.matchUpsMap;
  const before = new Map(args.inContextDrawMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp]));
  const results = ops.filter((op) => op.op === 'setMatchUpResult');
  const resultOn = (predicate: (matchUp?: HydratedMatchUp) => boolean) =>
    results.some((op) => predicate(before.get(op.matchUpId)));
  let stale: boolean | undefined;
  const staleOrigins = () =>
    (stale ??= hasStaleExitOrigins({ inContextDrawMatchUps: view, drawDefinition: draw, matchUpsMap: map }));

  // a convergence the plan dissolves and writes as the pass would, re-announced under its name: planned
  const rederived = new Set(
    ops.flatMap((op) =>
      op.op === 'setMatchUpResult' && (op.announcedAs === 'settleRederivedDoubleExit' || op.retainedExitPlanned)
        ? [op.matchUpId]
        : [],
    ),
  );
  // a line opens its decided team match with a whole clear, which has taken back what the double exit sent on
  const dualResult = args.dualMatchUpId && results.find((op) => op.matchUpId === args.dualMatchUpId);
  if (dualResult && dualResult.matchUpStatus === TO_BE_PLAYED && args.dualMatchUpId) rederived.add(args.dualMatchUpId);
  const work: Record<SettleSite, () => boolean> = {
    // SCOPE: the double exits the call changes but its own (`settleRederivedDoubleExits` skips the call's matchUp, whose
    // write decided it) and but those it re-derives itself, and the stale origins the write leaves
    settleExitOrigins: () =>
      resultOn(
        (matchUp) =>
          isDoubleExit(matchUp?.matchUpStatus) &&
          // a line's double exit sends nothing on
          !matchUp?.collectionId &&
          matchUp?.matchUpId !== args.matchUpId &&
          !rederived.has(matchUp?.matchUpId ?? ''),
      ) || staleOrigins(),
    reconcileConsolationReservations: () =>
      !!findReservationWork({ inContextDrawMatchUps: view, drawDefinition: draw, matchUpsMap: map }).length,
    reconcileStaleExitOrigins: staleOrigins,
    reconcileCarriesPastByes: () =>
      !!findOwedCarry({ inContextDrawMatchUps: view, drawDefinition: draw, matchUpsMap: map }),
    settleHeldExits: () =>
      hasHeldExitWork({
        inContextDrawMatchUps: view,
        drawDefinition: draw,
        matchUpsMap: map,
      }),
    reconcileByeAdvancements: () => !!findOwedByeAdvance(view),
    reconcileMissedLinkAdvancements: () =>
      findMissedLinkAdvancements({ inContextDrawMatchUps: view, drawDefinition: draw }).some(
        ({ winnerMatchUp }) => !filledBesideBye(draw, winnerMatchUp, view),
      ),
    reconcileProvenanceSides: () => !!findMisplacedProvenance({ inContextDrawMatchUps: view, matchUpsMap: map }).length,
    // EXACT for the trigger: a changed final winner, or a decider moved by a foreign cascade.
    // and for the work: each trigger asked what the pass would seat or write (`deciderHasWork`); most need nothing
    reconcileDeciders: () =>
      getDeciderTriggers({
        finalsBefore: getDeciderFinals(args.drawDefinition),
        deciderSnapshotBefore: getDeciderSnapshot(args.drawDefinition),
        mutatedMatchUpId: args.matchUpId,
        drawDefinition: draw,
      }).some(
        (trigger) =>
          !exchangedDecider(args, trigger.matchUpId) &&
          deciderHasWork({ ...trigger, drawDefinition: draw }, { inContextDrawMatchUps: view, matchUpsMap: map }),
      ),
    settleForwardConsequences: () => forwardWork(args),
    reconcileLinkAdvancements: () =>
      !!draw.links?.length &&
      getUnearnedLinkAdvancements({ inContextDrawMatchUps: view, drawDefinition: draw }).some(
        (arrival) =>
          !placedIndependently(
            args.drawDefinition,
            args.matchUpId ? before.get(args.matchUpId)?.structureId : undefined,
            view,
            arrival,
          ),
      ),
    // EXACT: the pass's own detector (`departedTeamDuals`), the teams each dual held read off the draw as the call found it
    reconcileDepartedTeamLines: () =>
      !!departedTeamDuals({ teamsBefore: dualTeams(args.drawDefinition), drawDefinition: draw }).length,
    // EXACT: the pass's own detector (`byeMatchUpsHoldingResults`)
    reconcileByeResults: () => !!byeMatchUpsHoldingResults({ inContextDrawMatchUps: view, matchUpsMap: map }).length,
    // EXACT: the pass's own detector (`byeDualsHoldingLineResults`)
    reconcileByeDualLines: () => !!byeDualsHoldingLineResults(map.drawMatchUps).length,
    reconcileScoredTimes: () =>
      map.drawMatchUps.some((matchUp) => hasStaleScoredTime(matchUp) || hasStaleDualScoredTime(matchUp)),
  };
  // an exit the call propagates outside the plan puts every pass in reach (`propagatesUnplannedExit`). Unless it has
  // nowhere to arrive, its loser's seat standing as a BYE an earlier exit left there: v1 carries nothing to it, and its
  // passes are then asked like any other call's
  if (propagatesUnplannedExit(args)) {
    const sites = Object.keys(work) as SettleSite[];
    if (!args.loserSeatStandsAsBye || sites.some((site) => work[site]())) return sites;
    return [];
  }
  // RECORDED AT THE FORWARD BOUND (`ops.ts` `announceRecorded.forwardExhausted`): v1's forward settle stopped at its
  // pass limit, succeeded, and warned of what it left. That remainder is what v1 leaves on the stored record, so it
  // is not work the program misses: the pass's predicate is not asked, and every other pass's is
  const exhausted = ops.some((op) => op.op === 'announceRecorded' && op.forwardExhausted);
  return (Object.keys(work) as SettleSite[]).filter(
    (site) => !(exhausted && site === 'settleForwardConsequences') && work[site](),
  );
}

/**
 * The call propagates an exit (`propagateExitFrom`), which no local call does, and the plan does not hold the
 * propagation as ops (a carried exit's entry), nor does the carry already stand where the loser is (the same exit
 * entered again, which v1 leaves as it is). v1's propagation is then outside the plan, and its settle sequence follows
 * it: every pass is in reach.
 */
export function propagatesUnplannedExit(args: SettleWorkArgs): boolean {
  const { working, ops } = args;
  const view = working.inContextDrawMatchUps;
  if (ops.some((op) => op.op === 'mergeSideExitProvenance') || carryStands(view, args.matchUpId)) return false;
  const own = args.inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === args.matchUpId);
  const ownLine =
    !!own?.collectionId &&
    args.inContextDrawMatchUps
      .find((matchUp) => matchUp.matchUpId === own.matchUpTieId)
      ?.tieMatchUps?.some((line) => line.matchUpId === own.matchUpId);
  return ops.some(
    (op) =>
      op.op === 'setMatchUpResult' &&
      // directParticipants tallies a line's dual and directs it as COMPLETED, never as the line's exit.
      // Only that line's result is exempt: a separate dual/downstream exit still puts every pass in reach.
      !(ownLine && op.matchUpId === args.matchUpId) &&
      // Keeping a dual's own exit initiates no new propagation.
      !op.dualTally?.keepsDecision &&
      !op.retainedExitPlanned &&
      !(op.keepsLoserClaim && op.matchUpId === args.matchUpId) &&
      !op.awardsStandingExit &&
      op.announcedAs !== 'settleRederivedDoubleExit' &&
      propagatesExit(op.matchUpStatus, args),
  );
}

/** a matchUp of the working view carries the exit the call's matchUp sent across its loser link already */
function carryStands(view: HydratedMatchUp[], matchUpId?: string): boolean {
  if (!matchUpId) return false;
  return view.some((matchUp) =>
    Object.values(matchUp.sideExitProvenance ?? {}).some(
      (entry) => entry?.sourceMatchUpId === matchUpId && !!carriedExitStatus(entry),
    ),
  );
}

/**
 * Whether v1 propagates the exit a call writes: a double exit produces downstream, but in a round robin group, where it
 * produces nothing (`doubleExitAdvancement` returns at once in a container); a single exit is carried only
 * across a loser link, and only when `propagateExitStatus` is on and the status is one that travels (`directLoser`'s
 * `validExitToPropagate`: WALKOVER and DEFAULTED, and RETIRED under `propagateRetirementAsExit`). Any other single exit
 * is directed as a played result and settles as one.
 */
function propagatesExit(matchUpStatus: MatchUpStatusUnion, args: SettleWorkArgs): boolean {
  if (isDoubleExit(matchUpStatus)) return !args.contained;
  if (!isExit(matchUpStatus)) return false;
  if (!args.propagateExitStatus || !args.loserLinked) return false;
  return matchUpStatus !== RETIRED || !!args.propagateRetirementAsExit;
}

import { carryExitOnward } from '@Mutate/matchUps/matchUpStatus/carryExitOnward';
import { recordSettleEvent } from '@Mutate/matchUps/matchUpStatus/settleTelemetry';
import { buildStructuralIndex } from '@Query/matchUps/structuralIndex';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { settleUnlessIdle } from './indexPrecheck';
import { findOwed, findAwardedLoser, hasForwardWork, type SettleArgs } from './forwardWork';

// constants and types
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';
export { FORWARD_SETTLE_EXHAUSTED, hasForwardWork } from './forwardWork';

// each action seats, directs or reserves one position; a draw owes far fewer than this
const PASS_LIMIT = 64;

/**
 * WHAT FORWARD PLAY SENDS ON FROM A RESULT IS SENT ON FROM A RE-DERIVED ONE TOO.
 *
 * A removal re-derives the matchUp it vacates. Clearing a probe's double exit, or the BYE it placed, puts a matchUp back
 * to the exit it held before: a decided carried exit, an award, a pending produced exit (`removeDoubleExit` →
 * `removeDirectedBye` → `positionClear`'s `updateMatchUpStatusAfterRemoval`, and `removeDoubleExit`'s unwind). The
 * re-derivation writes the matchUp and stops there. What the same result sends on when it is entered forward is not
 * replayed: its winner is not advanced, its loser is not directed over the loser link, and a pending exit's reservation
 * is not made again. Census A1 (2026-10-17) measured it as group R1 in 18 of the 33 schedules whose do-undo round trip
 * did not return the draw: in every one the state forward play reaches from the standing results is the scheduled one,
 * so what the round trip left is residue.
 *
 * So this is asked of the SETTLED draw, as `settleRederivedDoubleExits` and `reconcileByeAdvancements` are: it needs no
 * record of which writer re-derived the matchUp, so a writer added later is covered too. Each question is answered by
 * the forward primitive itself (`directWinner`, `advanceDrawPosition`, `directLoser` and `carryExitOnward`), so the
 * answer is what forward play writes by construction:
 *
 *  1. A decided matchUp's winner stands in its next matchUp in the same structure. A participant goes on by
 *     `directWinner`. An empty seat goes on only as a double exit's same-structure advancement sends it
 *     (`doubleExitAdvancement`'s `advanceFromTarget`), which `directParticipants`' `winnerSlotEmpty` never does: "an
 *     exit to an empty side advances nobody". So all three of these hold: nobody stands on the losing side (the exit
 *     there was produced, not carried); that exit's origin feeds this matchUp directly over its winner or loser link,
 *     not relayed past a BYE (`relayedPastBye`); and the seat is structural, never an earlier round's advancement.
 *     Measured without the last two: the empty seat of a relayed exit was advanced where no entry order puts it.
 *     Cases 7, 8, 9, 10, 13 (R1a).
 *  2. A decided matchUp's losing participant stands in the structure its loser link targets. If not, `directLoser`
 *     places them, and `carryExitOnward` carries the exit on when the placement asks for it (`progressExitStatus`), as
 *     `setMatchUpStatus` does after a direction. A FIRST_MATCHUP link is asked only of a loser it feeds
 *     (`isFedLoserEligible`, the count `directLoser` makes): an ineligible loser is not in the consolation, and their
 *     seat's BYE is `reconcileConsolationReservations`' question. A loser target with no seat available to the loser is
 *     not asked: a seat taken by somebody else is not this pass's to move, and asking would turn a settle into a
 *     refusal over a written draw. Cases 0b, 1, 2, 3, 4, 5, 12, 15 and 28 (R1b; in 28 the loser had left the draw).
 *  3. A pending exit holding one lone empty drawPosition, whose exit arrived directly from its origin (the same
 *     double-exit branch), has advanced that seat as the reservation for the arrival it awaits (`advanceDrawPosition`).
 *     Never through a relayed exit: a reservation made past a BYE is the BYE's, and is released with it ("a pending
 *     exit's reservation goes with it"). Cases 16, 19, 23, 30 (R1c).
 *  4. A pending single exit sends nobody over its loser link: a carrier it sent there while it was decided comes back
 *     (`withdrawPendingCarrier`). A carried single exit that is pending with its carrier present moves nothing until its
 *     empty seat is held. Whichever writer took the award back (a winner's position released by a correction further
 *     up, an award to a seat that emptied), the carrier left standing in the loser target played on from a matchUp with
 *     no result (census COMPASS 16/13 21028590 policy off: re-scoring `East|1|5` took `West|2|2`'s winner out, and its
 *     carrier stayed in `Southwest|1|1`).
 *
 * The questions are asked in one walk of the draw and the first owed answer is acted on; the draw is then read again,
 * since an advance can owe another one a round on. Each question about a matchUp and a position acts at most once in a
 * call, so an answer that writes nothing cannot loop, and the pass stops at `PASS_LIMIT`. Stopping there with something
 * still owed is never silent: it is logged and `exhausted` names the matchUp, which `setMatchUpStatus` returns as a
 * `FORWARD_SETTLE_EXHAUSTED` warning.
 *
 * A TEAM dual is asked question 2 only, and a line never: a line is directed by its dual. The dual's loser is directed
 * as a dual decided by its own call directs it. Without question 2, a dual's exit recorded before the opponent arrived
 * left the exiting team's loser seat holding the BYE `propagateUnfillableLoserBye` places there for this pass to
 * replace, where a singles exit sends its participant on, and so does the same dual exit recorded after the arrival
 * (CURTIS_CONSOLATION's Play Off, DOUBLE_ELIMINATION's Backdraw; found by randomized testing of TEAM draws). Questions
 * 1, 3 and 4 are not asked of a dual: a team's lineUp goes on with its advancement, which is its direction's own.
 *
 * Not asked: a round robin, which has no winner or loser links. A lucky-based draw (LUCKY_DRAW, ADAPTIVE) is asked
 * question 2 only, and not of a pre-feed round, which defers advancement to the director (`directParticipants`'
 * `shouldAdvance`): its winners are advanced by its own rules. Without question 2, an ADAPTIVE round-2 exit recorded
 * before the opponent arrived never sent the participant who exited to their loser structure, where an exit recorded
 * after the arrival does (found by randomized testing).
 */
export function settleForwardConsequences(
  params: SettleArgs,
): (ResultType & { exhausted?: string; settled?: number }) | undefined {
  const { drawDefinition } = params;
  if (!drawDefinition) return undefined;
  // nothing owed on the structural index: the pass's first hydration would find the same, and write nothing
  return settleUnlessIdle({
    detect: (inContextDrawMatchUps) => hasForwardWork({ ...params, inContextDrawMatchUps }),
    run: () => settleForward({ ...params, drawDefinition }),
    site: 'settleForwardConsequences',
    idle: undefined,
    drawDefinition,
  });
}

function settleForward(
  params: SettleArgs & { drawDefinition: DrawDefinition },
): (ResultType & { exhausted?: string; settled?: number }) | undefined {
  const { drawDefinition } = params;
  const done = new Set<string>();
  for (let pass = 0; pass < PASS_LIMIT; pass += 1) {
    // after a pass has written, the index says whether anything is still owed before the draw is hydrated again
    if (pass && settledOnIndex({ ...params, drawDefinition, done })) return { settled: pass };
    const owed = findOwed({ ...params, drawDefinition, done });
    if (!owed) return pass ? { settled: pass } : undefined;
    done.add(owed.key);
    const result = owed.act(carryExitOnward);
    if (result?.error) return result;
  }
  const owed = findOwed({ ...params, drawDefinition, done });
  if (!owed) return { settled: PASS_LIMIT };
  pushGlobalLog({ method: 'settleForwardConsequences', color: 'brightred', exhausted: owed.key });
  recordSettleEvent({ kind: 'bound', site: 'settleForwardConsequences', detail: owed.matchUpId });
  return { exhausted: owed.matchUpId, settled: PASS_LIMIT };
}

/**
 * Nothing more is owed, read off the structural index as the pass's first question is (`settleUnlessIdle`): the
 * hydration that would follow finds the same and ends the pass. An index that cannot answer leaves it to that hydration.
 */
function settledOnIndex(params: SettleArgs & { drawDefinition: DrawDefinition; done: Set<string> }): boolean {
  const index = buildStructuralIndex({ drawDefinition: params.drawDefinition, team: true });
  return !index.unsupported && !findOwed({ ...params, inContextDrawMatchUps: index.matchUps });
}

/**
 * QUESTION 2 ALONE, ASKED OF THE MATCHUPS NAMED: each decided one's losing participant stands in the structure its
 * loser link targets, placed there by `directLoser` as `owedLoser` places them.
 *
 * For a position action that awards an exit recorded before the opponent arrived (`sendAwardedLosers`): the placement
 * decides those matchUps and nothing else, so nothing else is asked, and a draw the placement did not decide anything
 * in is not read at all.
 */
export function directAwardedLosers(params: SettleArgs & { matchUpIds: Set<string> }): ResultType | undefined {
  const { drawDefinition, matchUpIds } = params;
  if (!drawDefinition || !matchUpIds.size) return undefined;
  const done = new Set<string>();
  for (let pass = 0; pass < PASS_LIMIT; pass += 1) {
    const owed = findAwardedLoser({ ...params, drawDefinition, done });
    if (!owed) return undefined;
    done.add(owed.key);
    const result = owed.act(carryExitOnward);
    if (result?.error) return result;
  }
  return undefined;
}

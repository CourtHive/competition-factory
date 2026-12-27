import { carriedExitStatus, exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { decorateResult } from '@Functions/global/decorateResult';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { isDoubleExit, isExit } from '@Validators/isExit';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUpsMap } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';

// constants
import { MISSING_TARGET_LINK } from '@Constants/errorConditionConstants';
import { BYE } from '@Constants/matchUpStatusConstants';

/**
 * Whether a propagated exit downstream must BLOCK the clear of this matchUp.
 *
 * The two `isExit` calls below ask different questions and keep their status tests deliberately.
 * `isLoserMatchUpWO` asks whether the downstream matchUp is an exit at all, and
 * `hasLoserMatchUpUpstreamWOMatches` asks whether something feeding it is one. Neither is a
 * provenance question, and replacing either with one was measured and rejected.
 *
 * What IS a provenance question is the one this guard exists to answer: **will clearing this matchUp
 * leave a propagated exit standing?** It used to answer "is there a propagated exit downstream" and
 * refuse on that alone, which refused every undo of an exit the clear would itself have removed. A
 * TD who entered a retirement could not un-enter it: measured 2026-09-13 across 5 loser-linked draw
 * types × {RETIRED, WALKOVER, DEFAULTED}, the apply succeeded in 15 of 15 and the clear was refused
 * in 15 of 15 with `ERR_PROPAGATED_EXITS_DOWNSTREAM`.
 *
 * It is **not retirement-specific**, though that is how a TD reaches it — a walkover and a default
 * were refused identically. The prompt that opened this work described it as a retirement defect in
 * 4 draw types; it is all three exit statuses in 5.
 *
 * THE ORDER MATTERS, and getting it wrong was the first attempt. Suppressing the refusal on its own
 * permitted the clear in all 15 cells and left residue in all 15 — the consolation matchUp kept its
 * WALKOVER, its `winningSide` and its provenance, with `getDrawInconsistencies` reporting nothing.
 * **The refusal was load-bearing**: it stood in for an unwind the engine could not perform. So
 * `withdrawProducedExits` came first and this exemption second, and the exemption is scoped to
 * exactly what that unwind takes back — an exit EVERY side of which names this matchUp as its
 * source. A convergence resting on another upstream still blocks, because clearing this matchUp
 * would not restore it.
 *
 * STILL LOAD-BEARING AFTER THE UNWIND WAS CORRECTED, measured 2026-09-19 by REMOVING the exemption
 * on `dev` post-#4935. The brief that scheduled this re-examination asked whether the exemption now
 * admits clears it should refuse. It does not — nothing started firing on any instrument — and the
 * exemption itself is still required:
 *
 * | | without the exemption |
 * |---|---|
 * | `undoPropagatedExit` (this PR's own 5 x 3 matrix) | **19 failures** — the undo is refused again |
 * | `invariantScan`, six arms | 4 rules STOPPED firing, 0 started |
 * | census, six arms | 5 seeds "closed", 1 opened |
 *
 * **Read those last two rows together or they mislead.** Removing the exemption makes this guard
 * refuse MORE clears, so fewer mutations execute, so fewer findings arise. The census improving and
 * invariant rules going quiet are the signature of a draw that stopped being mutated — not of a
 * defect being fixed. The suite is what exposes it.
 *
 * `targetData.matchUp` is the matchUp whose clear is in question; `positionTargets` always returns
 * it, and both call sites — `setMatchUpState`'s `isClearScore` branch and `matchUpActions`'
 * CLEAR_SCORE affordance — build `targetData` from it. Consulting it here rather than adding a
 * parameter keeps those two callers agreeing by construction, which is the divergence that put 20
 * cells of the agreement matrix in quarantine in the first place.
 */
export function hasPropagatedExitDownstream(params: {
  // what is read of `positionTargets`' result: the matchUp asked about and the matchUp its loser goes to
  targetData?: {
    targetMatchUps?: { loserMatchUp?: HydratedMatchUp };
    matchUp?: HydratedMatchUp;
  };
  matchUpsMap?: Pick<MatchUpsMap, 'drawMatchUps'>;
  activeDownstream?: boolean;
}) {
  // relevantLink is passed in iterative calls (see below)
  const { targetData, matchUpsMap } = params;

  // without the targets nothing can be said about the matchUp downstream; the error is truthy, so a caller asking
  // whether a clear would be refused is answered conservatively
  if (!targetData?.targetMatchUps) {
    return decorateResult({
      result: { error: MISSING_TARGET_LINK },
      stack: 'hasPropagatedExitDownstream',
      info: 'position targets are required',
    });
  }
  const { loserMatchUp } = targetData.targetMatchUps;

  // An exit this matchUp produced is unwound BY the clear, so it is not a reason to refuse it. In a
  // CONVERGENCE the other origin's exit stands alone afterwards, and `settleRederivedDoubleExits` puts
  // the draw where that origin alone puts it (see `exitCarriedFrom`).
  if (exitCarriedFrom({ sourceMatchUpId: targetData?.matchUp?.matchUpId, matchUp: loserMatchUp })) return false;

  // A double exit had no loser to send there. An exit that waits there came from another match and stays.
  if (isDoubleExit(targetData.matchUp?.matchUpStatus)) return false;

  const isLoserMatchUpWO = isExit(loserMatchUp?.matchUpStatus);
  const hasLoserMatchUpUpstreamWOMatches = !!matchUpsMap?.drawMatchUps.find(
    (m) => m.loserMatchUpId === loserMatchUp?.matchUpId && isExit(m.matchUpStatus),
  );

  // A fed loser who took a pending award supplied only its winning seat.
  // The other feeder supplied the exit directly or through a BYE. That exit stays.
  // The activity walk still refuses any result played beyond the award.
  if (
    hasLoserMatchUpUpstreamWOMatches &&
    isLoserMatchUpWO &&
    independentAward(targetData.matchUp, loserMatchUp, matchUpsMap?.drawMatchUps, params.activeDownstream)
  )
    return false;

  //if there is a downstream match with two propagated exits we mark it as active
  // `=== DOUBLE_WALKOVER` meant "is this a double exit"; a DOUBLE_DEFAULT reached here and took the
  // false branch 161 times over the 600-seed sweep window, against 526 DOUBLE_WALKOVERs.
  return (
    (hasLoserMatchUpUpstreamWOMatches && isDoubleExit(loserMatchUp?.matchUpStatus)) ||
    //if there is a downstream propagated exit and we are trying to clear the score we stop the user
    //by marking the downstream as active
    (hasLoserMatchUpUpstreamWOMatches && isLoserMatchUpWO)
  );
}

function independentAward(
  source?: HydratedMatchUp,
  target?: HydratedMatchUp,
  matches?: MatchUp[],
  activeDownstream?: boolean,
): boolean {
  if (!source || !target) return false;
  // An empty source has no loser to withdraw. An older record can name
  // the reserved position opposite the exit as winner before anyone arrives.
  const repeated = isClearOutcome(source);
  if (!repeated && !tookIndependentAward(source, target)) return false;
  return !!matches?.some((feeder) => {
    // A single exit stays pending when the loser leaves. If the draw has
    // moved on, including an exit passed on by this award, the standing
    // exit still refuses the clear here (row 10), before the activity check.
    if (isExit(feeder.matchUpStatus) && feeder.loserMatchUpId === target.matchUpId) {
      return !activeDownstream && exitCarriedFrom({ matchUp: target, sourceMatchUpId: feeder.matchUpId });
    }
    if (repeated) return false;
    // Either link can carry a double exit directly into this seat.
    if (isDoubleExit(feeder.matchUpStatus)) {
      return (
        (feeder.winnerMatchUpId === target.matchUpId || feeder.loserMatchUpId === target.matchUpId) &&
        exitCarriedFrom({ matchUp: target, sourceMatchUpId: feeder.matchUpId })
      );
    }
    // A BYE passes the exit on with its original source. The key at the receiver
    // identifies the link from the BYE, so compare the receipts' sources.
    return (
      feeder.matchUpStatus === BYE &&
      feeder.winnerMatchUpId === target.matchUpId &&
      Object.values(feeder.sideExitProvenance ?? {}).some(
        (entry) =>
          !!carriedExitStatus(entry) &&
          entry.sourceMatchUpId !== source.matchUpId &&
          exitCarriedFrom({ matchUp: target, sourceMatchUpId: entry.sourceMatchUpId }),
      )
    );
  });
}

function tookIndependentAward(source: HydratedMatchUp, target: HydratedMatchUp): boolean {
  if (!source.winningSide || !target.winningSide) return false;
  const losingSide = 3 - source.winningSide;
  const loser = source.sides?.find((side) => side.sideNumber === losingSide)?.participantId;
  const winner = target.sides?.find((side) => side.sideNumber === target.winningSide)?.participantId;
  return !!loser && winner === loser;
}

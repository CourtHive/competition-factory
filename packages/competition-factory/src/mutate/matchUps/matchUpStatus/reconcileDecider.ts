import { getDeciderFinals, getDeciderStructureIds } from '@Query/drawDefinition/deciderStructures';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { isAnyExit, isDoubleExit } from '@Validators/isExit';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import { DrawDefinition, Event, MatchUpStatusUnion, Tournament } from '@Types/tournamentTypes';
import { BYE, DEAD_RUBBER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpsMap, ResultType } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * A DECIDER IS PLAYED ONLY IF IT IS NEEDED, and says so when it is not.
 *
 * A decider is the matchUp BOTH sides of a final feed — its winner and its loser go to the same
 * place. DOUBLE_ELIMINATION is the shape that has one: the undefeated finalist meets the Backdraw
 * champion, and if the undefeated finalist loses, both have lost once and they play again.
 *
 * If the undefeated finalist WINS, the other has lost twice and the event is over. The engine
 * seated the pair in the decider regardless, so it stood `TO_BE_PLAYED` with two participants — a
 * match a client would show as waiting to be played, and that a play-forward harness played.
 *
 * ## The rule
 *
 * *"We implement logic to set it to a DEAD_RUBBER when it is unnecessary so that clients don't see
 * TO_BE_PLAYED matchUps; changing the winningSide of the final can clear the DEAD_RUBBER if the
 * decider becomes necessary. If someone wanted to clear the DEAD_RUBBER and play the decider 'just
 * for fun', there's no reason to prevent that."*
 *
 * And of a decider that was played before its final was changed: *"the decider should not have been
 * played … it should be destroyed."* No confirmation and no `force` flag — *"that would
 * overcomplicate the pipeline for an edge case that may never occur."*
 *
 * ## It acts only when the FINAL's winner changes
 *
 * This runs at the end of every `setMatchUpStatus`, for each final whose `winningSide` is different
 * from what it was before the mutation — see `getDeciderFinals`. That is what keeps the third clause
 * of the rule true: clearing a DEAD_RUBBER and playing the decider is a mutation of the DECIDER,
 * which this never reacts to, so a result entered for fun stays.
 *
 * ## The final need not be the matchUp that was scored
 *
 * A final can be decided by an ARRIVAL. When the Backdraw produces no champion its seat in the final
 * holds a produced exit, and the final gets its `winningSide` when the Main champion arrives there —
 * as a consequence of a result entered somewhere else. Asking only about the scored matchUp missed
 * every one of those: the last four cells of `verify:stall-budget`, all DOUBLE_ELIMINATION 16/16,
 * each a winner alone in a `TO_BE_PLAYED` decider. So the question is asked of the finals, by their
 * state before and after, and not of the mutation.
 *
 * ## NEEDED is asked of the results, not of the draw type
 *
 * The decider is needed when the final's LOSER has lost only that once. Counting losses is the
 * definition of the format rather than a description of one bracket layout, so it holds for any
 * structure that feeds a matchUp from both sides of another.
 *
 * A final that was WON and has no loser — its other side was an exit — has nobody to send, so its
 * decider is not needed either. The winner is seated there by the link, as both finalists are when
 * the undefeated one wins, and the matchUp says `DEAD_RUBBER` for the same reason.
 *
 * ## Why `swapWinnerLoser` needed this and the ordinary path did not
 *
 * Re-entering a result re-seats the pair through the links. A swap is a relabel, and
 * `getDownstreamStructureIds` declines a target that both sides of the flipped matchUp feed —
 * *"exchanging two participants who are both already there is a claim about their roles"* — so the
 * decider kept its occupants, its seats and its result. Those were the only two divergences in 698
 * flips of the route differential. With the seats settled here, by the rule rather
 * than by relabelling, both routes leave the same decider and the allowance for them is gone.
 */
type DeciderArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  winningSideBefore?: number;
  deciderChanged?: boolean;
  wasClosed?: boolean;
  matchUpId?: string;
  event?: Event;
};

/** a reading of the draw its caller already holds, so asking whether there is work costs no hydration of its own */
type DeciderReading = { inContextDrawMatchUps?: HydratedMatchUp[]; matchUpsMap?: MatchUpsMap };

/**
 * What the rule asks of one triggered final, read and not yet done: the seats its finalists take (`seats`, absent
 * where they already stand as the rule puts them or the decider is not two plain seats) and the status its decider
 * is written to (`matchUpStatus`, absent where it stands so with no result, or holds what the cascade placed).
 * Undefined where the final has no decider to settle. Shared by the pass and by its has-work predicate, so the two
 * cannot drift.
 */
function resolveDecider(
  { winningSideBefore, deciderChanged, wasClosed, drawDefinition, matchUpId }: DeciderArgs,
  reading?: DeciderReading,
) {
  if (!drawDefinition || !matchUpId) return undefined;

  const matchUpsMap = reading?.matchUpsMap ?? getMatchUpsMap({ drawDefinition });
  const inContextDrawMatchUps =
    reading?.inContextDrawMatchUps ??
    getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps ??
    [];
  const final = inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  if (!final || final.collectionId || (final.winningSide === winningSideBefore && !deciderChanged)) return undefined;

  const targetData = positionTargets({ inContextDrawMatchUps, drawDefinition, matchUpId });
  if (targetData.error) return { error: decorateResult({ result: targetData, stack: 'reconcileDecider' }) };
  const { winnerMatchUp, loserMatchUp } = targetData.targetMatchUps ?? {};
  const feedsOneMatchUp = winnerMatchUp?.matchUpId && winnerMatchUp.matchUpId === loserMatchUp?.matchUpId;
  if (!feedsOneMatchUp || winnerMatchUp.structureId === final.structureId) return undefined;

  const decider = matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === winnerMatchUp.matchUpId);
  if (!decider) return undefined;

  const participantOn = (sideNumber?: number) =>
    (final.sides ?? []).find((side) => side.sideNumber === sideNumber)?.participantId;
  // a final whose other seat is a BYE (a Backdraw that sends nobody, `sendsNobody`) is won by its lone finalist, with no
  // loser, as one won against an exit is
  const finalists = (final.sides ?? []).filter((side) => side.participantId);
  const byeWinnerId =
    !final.winningSide && final.matchUpStatus === BYE && finalists.length === 1 && final.sides?.some((side) => side.bye)
      ? finalists[0].participantId
      : undefined;
  const winnerId = participantOn(final.winningSide) ?? byeWinnerId;
  const loserId = final.winningSide ? participantOn(3 - final.winningSide) : undefined;

  const seats =
    winnerId || !final.winningSide
      ? unseatedFinalists({ structureId: winnerMatchUp.structureId, drawDefinition, winnerId, loserId })
      : undefined;

  const lossesOutsideTheDecider = (participantId?: string) =>
    inContextDrawMatchUps.filter(
      (matchUp) =>
        matchUp.matchUpId !== decider.matchUpId &&
        !matchUp.collectionId &&
        matchUp.winningSide &&
        (matchUp.sides ?? []).some(
          (side) => side.participantId === participantId && side.sideNumber !== matchUp.winningSide,
        ),
    ).length;
  const needed = !!loserId && lossesOutsideTheDecider(loserId) < 2;
  // Replacing one double exit with another can visit the rematch
  // twice. Only a new receipt from the same final can close it again.
  const receipt = Object.values(decider.sideExitProvenance ?? {}).find((r) => r.sourceMatchUpId === final.matchUpId);
  const reclosed =
    wasClosed &&
    Object.keys(decider.sideExitProvenance ?? {}).length === 1 &&
    isDoubleExit(final.matchUpStatus) &&
    receipt?.previousMatchUpStatus === final.matchUpStatus &&
    receipt?.matchUpStatus === decider.matchUpStatus &&
    isAnyExit(decider.matchUpStatus) &&
    !decider.winningSide &&
    (!decider.score ||
      Object.entries(decider.score).every(
        ([key, value]) => (key === 'scoreStringSide1' || key === 'scoreStringSide2') && value === '',
      )) &&
    !winnerMatchUp.sides?.some((side) => side.participantId || side.bye || side.qualifier);
  const closed = isDoubleExit(final.matchUpStatus) && decider.matchUpStatus === DEAD_RUBBER && !!receipt;
  const matchUpStatus: MatchUpStatusUnion = reclosed || closed || (winnerId && !needed) ? DEAD_RUBBER : TO_BE_PLAYED;

  const holdsAResult = !!decider.winningSide || !!decider.score?.sets?.length;
  // WHAT THE CASCADE PLACED IS NOT OVERWRITTEN. A final that becomes a double exit sends the decider
  // a BYE under the default policy. Preserve a produced exit in an older record as well.
  // Nobody is coming from that final. Writing `TO_BE_PLAYED` over it said the opposite.
  // Measured 2026-09-30 by `correctionDivergenceDeep`: a DOUBLE_ELIMINATION final corrected from a
  // WALKOVER to a DOUBLE_WALKOVER left the decider `TO_BE_PLAYED` where the direct entry left it
  // `BYE`, in four cells. A result is still destroyed, as the rule says; a placement stays.
  const stands =
    !reclosed &&
    !holdsAResult &&
    (decider.matchUpStatus === matchUpStatus || decider.matchUpStatus === BYE || isAnyExit(decider.matchUpStatus));
  return { decider, seats, reclosed, matchUpStatus: stands ? undefined : matchUpStatus };
}

/**
 * The pass would seat or write for this trigger: its has-work predicate, exact (`resolveDecider`). Given the caller's
 * own reading of the draw it asks nothing more of it (`verify:hydrations`).
 */
export function deciderHasWork(args: DeciderArgs, reading?: DeciderReading): boolean {
  const resolved = resolveDecider(args, reading);
  return !!resolved && (!!resolved.error || !!resolved.seats || !!resolved.matchUpStatus);
}

export function reconcileDecider(args: DeciderArgs): ResultType {
  const { tournamentRecord, drawDefinition, event } = args;
  const resolved = resolveDecider(args);
  if (!resolved || !drawDefinition) return { ...SUCCESS };
  if (resolved.error) return resolved.error;
  resolved.seats?.();
  if (!resolved.matchUpStatus || !resolved.decider) return { ...SUCCESS };

  // RETURNED, not dropped. This was a bare call and the function returned nothing, so a write that
  // failed left the decider as it was and `setMatchUpStatus` reported success.
  return modifyMatchUpScore({
    matchUpId: resolved.decider.matchUpId,
    removeWinningSide: true,
    context: 'reconcileDecider',
    // An unplayed Decider can reopen on a correction. Resetting a
    // score it never had would create empty score strings.
    removeScore: !resolved.reclosed && (resolved.decider.matchUpStatus !== DEAD_RUBBER || !!resolved.decider.score),
    reclosedDecider: resolved.reclosed,
    matchUp: resolved.decider,
    tournamentRecord,
    drawDefinition,
    matchUpStatus: resolved.matchUpStatus,
    event,
  });
}

/**
 * The matchUps that feed a decider, with the `winningSide` each holds now.
 *
 * Read from the LINKS: a round whose winners and losers are both sent to the same other structure.
 * A draw with no such pair of links returns nothing, which is every draw type but one, so the cost
 * to `setMatchUpStatus` of asking is a scan of the links.
 */
/** Settle the decider of every final whose winner is not what it was — see `reconcileDecider`. */
export function reconcileDeciders({
  deciderSnapshotBefore,
  mutatedMatchUpId,
  tournamentRecord,
  drawDefinition,
  finalsBefore,
  event,
}: DeciderTriggerArgs & {
  tournamentRecord?: Tournament;
  event?: Event;
}): ResultType {
  for (const work of getDeciderTriggers({ finalsBefore, deciderSnapshotBefore, drawDefinition, mutatedMatchUpId })) {
    const result = reconcileDecider({
      ...work,
      tournamentRecord,
      drawDefinition,
      event,
    });
    if (result.error) return result;
  }

  return { ...SUCCESS };
}

type DeciderTriggerArgs = {
  finalsBefore: Map<string, number | undefined>;
  deciderSnapshotBefore?: DeciderSnapshot;
  drawDefinition?: DrawDefinition;
  mutatedMatchUpId?: string;
};

/** The pass's ordered trigger selection, shared with prediction. A triggered final may still need no write. */
export function getDeciderTriggers({ finalsBefore, ...args }: DeciderTriggerArgs) {
  if (!finalsBefore.size) return [];
  const deciderChanged = deciderChangedByCascade(args);
  return [...getDeciderFinals(args.drawDefinition)].flatMap(([matchUpId, winningSide]) =>
    winningSide === finalsBefore.get(matchUpId) && !deciderChanged
      ? []
      : [
          {
            matchUpId,
            winningSideBefore: finalsBefore.get(matchUpId),
            deciderChanged,
            ...(args.deciderSnapshotBefore?.closedFinals?.has(matchUpId) && { wasClosed: true }),
          },
        ],
  );
}

export type DeciderSnapshot = { matchUpIds: Set<string>; state: string; closedFinals?: Set<string> };

/**
 * The decider structures as they stand: the matchUps a final's winner and loser are both sent to.
 *
 * Read before a mutation so `reconcileDeciders` can tell whether the CASCADE moved a decider while the final's winner
 * stayed put. Census 20012480 (DOUBLE_ELIMINATION 8/5): `Backdraw|3|1` re-entered from a DOUBLE_DEFAULT as a
 * DOUBLE_WALKOVER re-derives the produced exit into the Main final, DEFAULTED to WALKOVER with the same winner, and the
 * unwind re-seats that winner in the decider as `TO_BE_PLAYED`. The final's `winningSide` never changed, so the decider
 * was never settled, and its lone occupant stalled.
 */
export function getDeciderSnapshot(drawDefinition?: DrawDefinition): DeciderSnapshot {
  const deciderStructureIds = getDeciderStructureIds(drawDefinition);

  const matchUpIds = new Set<string>();
  const parts: string[] = [];
  let closedFinals: Set<string> | undefined;
  for (const structureId of deciderStructureIds) {
    const { structure } = findStructure({ drawDefinition, structureId });
    const assignments = getPositionAssignments({ structure }).positionAssignments ?? [];
    for (const matchUp of matchUpsOf(structure) ?? []) {
      matchUpIds.add(matchUp.matchUpId);
      if (matchUp.matchUpStatus === DEAD_RUBBER && !matchUp.score) {
        const receipts = Object.values(matchUp.sideExitProvenance ?? {});
        const [receipt] = receipts;
        if (
          receipts.length === 1 &&
          receipt.sourceMatchUpId &&
          isDoubleExit(receipt.previousMatchUpStatus) &&
          !matchUp.winningSide &&
          !assignments.some((s) => s.participantId || s.bye || s.qualifier)
        )
          (closedFinals ??= new Set()).add(receipt.sourceMatchUpId);
      }
      // a TEAM decider's lines: scoring one is a mutation OF the decider, as scoring the dual is
      for (const tieMatchUp of matchUp.tieMatchUps ?? []) matchUpIds.add(tieMatchUp.matchUpId);
      parts.push(
        [matchUp.matchUpId, matchUp.matchUpStatus, matchUp.winningSide, JSON.stringify(matchUp.drawPositions)].join(
          '|',
        ),
      );
    }
    parts.push(
      JSON.stringify(assignments.map(({ drawPosition, participantId, bye }) => [drawPosition, participantId, bye])),
    );
  }
  return { matchUpIds, state: parts.join(';'), ...(closedFinals && { closedFinals }) };
}

/**
 * Did the cascade change a decider? Not when the mutation was OF the decider: clearing a DEAD_RUBBER to play it "just
 * for fun" is the rule's third clause, and this must never undo it.
 */
function deciderChangedByCascade({
  deciderSnapshotBefore,
  mutatedMatchUpId,
  drawDefinition,
}: {
  deciderSnapshotBefore?: DeciderSnapshot;
  drawDefinition?: DrawDefinition;
  mutatedMatchUpId?: string;
}): boolean {
  if (!deciderSnapshotBefore?.matchUpIds.size) return false;
  if (mutatedMatchUpId && deciderSnapshotBefore.matchUpIds.has(mutatedMatchUpId)) return false;
  return getDeciderSnapshot(drawDefinition).state !== deciderSnapshotBefore.state;
}

/**
 * The final's winner takes the decider's first seat and its loser the second — which is where the
 * links put them when a result is entered, measured in both directions on DOUBLE_ELIMINATION 8/8.
 *
 * AND NOBODY ELSE SITS THERE (census F2, 2026-10-12). A final won against an exit has no loser, and a correction that
 * changes WHO won it — on the same side — re-seats the new winner through the link without taking the old one out:
 * DOUBLE_ELIMINATION 8/4, seed 20477784, Valentina won the Main final by a produced walkover, `Main|2|1` was corrected so
 * Chris won it, and the decider read `[Valentina, Chris]`. Valentina stayed after Chris left, and the final's real
 * result was later refused seating its loser (`ERR_OCCUPIED_DRAW_POSITION`) after the draw had been written. So the
 * decider's two seats are written from the final: winner first, loser (or nobody) second.
 *
 * AND A FINAL WITH NO WINNER SEATS NOBODY (`allowChangePropagation` off, DOUBLE_ELIMINATION 8/5, 20722665). A participant can be
 * carried into the decider by a cascade that is then taken back: `Main|2|1` re-scored from a double default to a played
 * win sent its loser into the Backdraw, where they went on through the exits a converged `Backdraw|3|1` had produced,
 * across the Main final (still holding the produced walkover) and into the decider's first seat. The convergence then
 * dissolved and the Main final was left undecided, but the release stopped at the Main final, so the decider kept them,
 * and the final's real result was refused seating its winner (`ERR_OCCUPIED_DRAW_POSITION`) after the draw had been
 * written. Entered directly, the decider is empty until its final is decided. A final decided for a seat its winner
 * has not reached yet (a pending exit) is decided: the links seat its loser, and that is left as it stands.
 */
function unseatedFinalists({
  drawDefinition,
  structureId,
  winnerId,
  loserId,
}: {
  drawDefinition: DrawDefinition;
  structureId: string;
  winnerId?: string;
  loserId?: string;
}): (() => void) | undefined {
  const { structure } = findStructure({ drawDefinition, structureId });
  const assignments = [...(getPositionAssignments({ structure }).positionAssignments ?? [])].sort(
    (a, b) => a.drawPosition - b.drawPosition,
  );
  // a decider is one matchUp between two seats; any other shape is left as the links made it
  if (assignments.length !== 2 || assignments.some((assignment) => assignment.bye)) return undefined;
  if (assignments[0].participantId === winnerId && assignments[1].participantId === loserId) return undefined;

  return () => {
    if (winnerId) assignments[0].participantId = winnerId;
    else delete assignments[0].participantId;
    if (winnerId && loserId) assignments[1].participantId = loserId;
    else delete assignments[1].participantId;
  };
}

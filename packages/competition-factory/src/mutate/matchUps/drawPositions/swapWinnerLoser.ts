import { getDrawPositionSideNumber, getWinningSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';
import { normalizeDrawPositions } from '@Mutate/matchUps/drawPositions/normalizeDrawPositions';
import { relabelWithoutDirection } from '@Mutate/matchUps/drawPositions/relabelLoserExit';
import { refreshArrivalsFrom } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { swapSideFacts } from '@Mutate/matchUps/drawPositions/setMatchUpDrawPositions';
import { getDownstreamStructureIds } from '@Query/matchUps/getDownstreamStructureIds';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { isRoundWinnerLink } from '@Helpers/drawTopology/linkTraversal';
import { decorateResult } from '@Functions/global/decorateResult';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { reverseScore } from '@Scoring/views/reverseScore';
import {
  reconcileFedLoserEligibility,
  fedLoserPlacementRefusal,
} from '@Mutate/matchUps/drawPositions/reconcileFedLoserEligibility';
import {
  reconcileRelabelledPathFeeds,
  relabelledPathFeedRefusal,
} from '@Mutate/matchUps/drawPositions/relabelledPathFeeds';

// constants and types
import type { OutcomeContext } from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import type { DrawDefinition, DrawLink, Event, MatchUp, Score, Structure, Tournament } from '@Types/tournamentTypes';
import { INVALID_MATCHUP } from '@Constants/errorConditionConstants';
import { LOSER } from '@Constants/drawDefinitionConstants';
import type { HydratedSide } from '@Types/hydrated';

/**
 * Swap the winner and loser of an already-decided matchUp, carrying the change downstream.
 *
 * ## THE CONTRACT. Exactly two things change, and it is critical not to conflate them
 *
 * | where | what changes | what NEVER changes |
 * |---|---|---|
 * | the SOURCE structure | the matchUp `drawPositions` of LATER ROUNDS — a different drawPosition now advances | **`positionAssignments` — never, not one** |
 * | the TARGET structures it feeds | `positionAssignments` — the occupant's IDENTITY | the drawPositions themselves |
 *
 * **A participant's binding to a drawPosition in the structure they PLAYED IN is exactly what a
 * winner change does not touch.** They keep their place in that draw; what changes is which of them
 * progresses out of it. Measured on COMPASS 16 flipping `East|1|4`: source `positionAssignments`
 * changed on **0** of 16 positions, while exactly one matchUp's `drawPositions` changed,
 * `East|2|2: [5,7] -> [5,8]`. Pinned by `swapWinnerLoserContract.test.ts`, which fails if either half
 * is violated.
 *
 * The two are easy to conflate because both are "drawPositions" in loose speech, and conflating them
 * has already cost a defect: rewriting the advancement record with a positional `map` broke the
 * ascending-order invariant that BINDS drawPositions to sides, turning [4,5] into [7,5]
 * (`DRAW_POSITIONS_NOT_SORTED`, 25 findings, fixed in #4881(factory)). Hence the sort below.
 *
 * ## NOTHING IS PLACED AND NOTHING IS REMOVED
 *
 * A swap is a RELABEL. The position and its binding already exist, so there is no placement decision
 * to make — `directLoser` and the rest of the placement machinery answer "where does this participant
 * go", which is not a question a swap asks, and their guards (`DRAW_POSITION_ACTIVE`,
 * `EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT`) are not constraints on it. Equally, no participant
 * is removed: every removal primitive in the engine destroys the downstream RESULT
 * (`removeSubsequentRoundsParticipant` is explicit — *"Removal, not substitution"*), and a swap
 * preserves results by definition.
 *
 * Exactly one thing can contradict a relabel, and it is link-defined: `FIRST_MATCHUP` makes entry
 * conditional on the ARRIVING participant, so a flip can change who is ELIGIBLE rather than merely
 * who lost. That is a property of the link, not of the swap, and is reconciled after the result is
 * applied — see `reconcileFedLoserEligibility`.
 *
 * ## Who reaches this
 *
 * `resolveAndApplyOutcome` checks `allowChangePropagation` BEFORE the `activeDownstream` dispatch, so
 * none of the refusals guarding an ordinary re-score apply. Two callers arrive: a consumer sending
 * the flag, and the propagation cascade, which reaches it because `progressExitStatus` hardcodes
 * `allowChangePropagation: true` on its internal call. **"Flag-OFF" and "this branch is unreachable"
 * are therefore NOT the same claim** — a change here is a change to the cascade either way.
 */
export function swapWinnerLoser(params: OutcomeContext) {
  const { tournamentRecord, inContextMatchUp, structure, drawDefinition, matchUp, event } = params;
  const matchUpRoundNumber = inContextMatchUp.roundNumber;

  const existingWinnerSide = inContextMatchUp.sides?.find(
    (side: HydratedSide) => side.sideNumber === inContextMatchUp.winningSide,
  );
  const existingLoserSide = inContextMatchUp.sides?.find(
    (side: HydratedSide) => side.sideNumber !== inContextMatchUp.winningSide,
  );

  const stack = 'swapWinnerLoser';

  const { drawPosition: existingWinnerDrawPosition, participantId: existingWinnerParticipantId } =
    existingWinnerSide ?? {};
  const { drawPosition: existingLoserDrawPosition, participantId: existingLoserParticipantId } =
    existingLoserSide ?? {};

  // a decided bracket matchUp is hydrated with both its sides, its winner seated: one read otherwise has no winner to
  // swap, and is refused before anything is written
  if (!existingLoserSide || existingWinnerDrawPosition === undefined)
    return decorateResult({
      result: { error: INVALID_MATCHUP },
      info: 'the decided matchUp has no seated winner',
      stack,
    });

  /**
   * Asked BEFORE anything is written, and it is the only thing that can refuse a swap.
   *
   * A relabel is always possible — the positions and their bindings already exist. A PLACEMENT is
   * not: the one case where a flip has to create an assignment rather than exchange two is a
   * `FIRST_MATCHUP` link that withheld the previous loser, and the BYE standing in for them may
   * already have played on. The engine refuses to clear an active drawPosition, so that placement
   * cannot be made — and discovering it afterwards means returning an error over a draw this
   * function has already rewritten.
   *
   * Refusing here leaves the draw untouched, which is what a refusal is supposed to mean.
   */
  const placementRefusal = fedLoserPlacementRefusal({
    loserTargetLink: params.targetData?.targetLinks?.loserTargetLink,
    loserMatchUp: params.targetData?.targetMatchUps?.loserMatchUp,
    prospectiveLoserDrawPosition: existingWinnerDrawPosition,
    departingLoserDrawPosition: existingLoserDrawPosition,
    flippedRoundNumber: matchUpRoundNumber,
    drawDefinition,
    structure,
    event,
  });
  if (placementRefusal?.error) return placementRefusal;

  // the same question for the later losses the flip relabels onto the old loser — see `relabelledPathFeeds`
  const pathFeedRefusal = relabelledPathFeedRefusal({
    inContextDrawMatchUps: params.inContextDrawMatchUps,
    flippedRoundNumber: matchUpRoundNumber,
    matchUpStatus: params.matchUpStatus,
    existingWinnerDrawPosition,
    existingLoserDrawPosition,
    score: params.score,
    drawDefinition,
    structure,
    matchUp,
    event,
  });
  if (pathFeedRefusal?.error) return pathFeedRefusal;

  const { matchUps } = getAllStructureMatchUps(params);
  /**
   * The later-round matchUps holding EITHER participant's position — not only the old winner's.
   *
   * Inside a structure only the winner's position can appear after the flipped round: the loser went
   * out. DOUBLE_ELIMINATION breaks that, because its structures form a cycle — Main feeds the
   * Backdraw, and `Backdraw r4 --WINNER--> Main r4` feeds back. The old loser can come BACK into
   * Main as the Backdraw champion, holding their own Main position in the Main final. The flip makes
   * the old winner the one in the Backdraw, so that re-entry is theirs now, and the Main final must
   * hold THEIR position.
   *
   * Replacing only winner -> loser left the re-entry naming the old loser (census seed 9100555, flag
   * ON: Main final `[1,3]` should have become `[1,4]`), and where the Main final held BOTH — one by
   * advancement, one by re-entry — it produced `[3,3]`. The substitution is therefore an EXCHANGE,
   * done in one pass so that neither half reads the other's output. Outside a cycle the loser's
   * position never appears here and the exchange is exactly the old replacement.
   */
  const existingWinnerSubsequentMatchUps = matchUps.filter(
    ({ drawPositions, roundNumber }) =>
      roundNumber !== undefined &&
      matchUpRoundNumber !== undefined &&
      roundNumber > matchUpRoundNumber &&
      (drawPositions?.includes(existingWinnerDrawPosition) ||
        (existingLoserDrawPosition && drawPositions?.includes(existingLoserDrawPosition))),
  );

  pushGlobalLog({ method: 'swapWinnerLoser', existingWinnerSubsequentMatchUps });

  /**
   * Replace the advancing drawPosition in every subsequent matchUp — AND RE-SORT.
   *
   * A positional `map` SUBSTITUTES in place and therefore cannot preserve ascending order: this line
   * rewrote a round-3 matchUp holding [4, 5] to [7, 5] (census seed 9000012, DOUBLE_ELIMINATION
   * 8/7), reported as DRAW_POSITIONS_NOT_SORTED — 25 findings across two 600-seed windows, all from
   * here. The ascending order is the side/position binding, and readers resolve the WRONG
   * participant without it.
   *
   * The rule, the three reader idioms that depend on it, and the survey of every other writer are
   * stated once in `getOrderedDrawPositions`. Do not remove the sort below.
   */
  exchangePathPositions({
    matchUps: existingWinnerSubsequentMatchUps,
    structureId: structure.structureId,
    positionA: existingWinnerDrawPosition,
    positionB: existingLoserDrawPosition,
    tournamentRecord,
    drawDefinition,
    event,
  });

  /**
   * The structures this result actually feeds, found by WALKING the links rather than inferring
   * them from stage/`stageSequence`.
   *
   * The inference this replaces was wrong in both directions. It UNDER-reached, because a structure
   * fed by a different ROUND of the same source sits at the same `stageSequence` and was never
   * visited — COMPASS `East` feeds `West` (r1), `North` (r2) and `Northeast` (r3), all at sequence
   * 2, and only the flipped round's own target was corrected. Widening it to "every structure this
   * structure feeds" then made it OVER-reach: DOUBLE_ELIMINATION's `Backdraw` is fed by `Main`
   * rounds 1-3, so flipping the FINAL reached back into a structure the flip does not touch, which
   * needed two further bounds to suppress.
   *
   * A walk needs neither bound. It only goes forward, so an earlier round's target is unreachable
   * rather than excluded; and it reaches what this matchUp feeds at any round distance. The source
   * structure is excluded because a chain re-enters it immediately — the winner target is the next
   * round — and in DOUBLE_ELIMINATION it re-enters after a detour (`Backdraw r4 --WINNER--> Main
   * r4`); the two participants keep their assignments THERE, since a drawPosition's binding to a
   * participant in the structure they played in is exactly what does not change.
   */
  const downstream = getDownstreamStructureIds({
    inContextDrawMatchUps: params.inContextDrawMatchUps ?? [],
    excludeStructureId: structure.structureId,
    matchUpId: inContextMatchUp.matchUpId,
    drawDefinition,
  });
  if (downstream.error) return decorateResult({ result: downstream, stack });
  const subsequentStructureIds = downstream.structureIds;

  /**
   * A structure the flipped participants were SENT FROM is their origin, not a destination — even
   * when the walk reaches it.
   *
   * DOUBLE_ELIMINATION is a cycle: Main feeds the Backdraw by LOSER links and the Backdraw final feeds
   * Main's final by a WINNER link, so the walk from a Backdraw matchUp arrives back in Main. Relabelling
   * Main's positionAssignments by identity then exchanged the two participants' ENTRY positions — who
   * holds which Main draw position — rewriting every Main result they had played before reaching the
   * Backdraw (census DE window 9300175, shrunk: Main 5 and Main 7 swapped participants on a Backdraw
   * flip, and a later re-score was refused over the corrupted draw).
   *
   * In an origin the participants keep their assignments, as they do in the source structure; only
   * the matchUps they RE-ENTER by a WINNER link carry the exchange, by their origin positions — the same
   * exchange the source structure's later rounds receive above.
   */
  const originStructureIds = new Set<string>(
    (drawDefinition.links ?? [])
      .filter((link: DrawLink) => link.linkType === LOSER && link.target.structureId === structure.structureId)
      .map((link: DrawLink) => link.source.structureId)
      .filter((structureId: string) => subsequentStructureIds.includes(structureId)),
  );

  for (const originStructureId of originStructureIds) {
    const origin = (drawDefinition.structures ?? []).find(
      ({ structureId }: Structure) => structureId === originStructureId,
    );
    const { positionAssignments: originAssignments } = getPositionAssignments({ structure: origin });
    const originPosition = (participantId?: string) =>
      participantId
        ? originAssignments?.find((assignment) => assignment.participantId === participantId)?.drawPosition
        : undefined;
    const positionA = originPosition(existingWinnerParticipantId);
    const positionB = originPosition(existingLoserParticipantId);
    const reEntryRounds = (drawDefinition.links ?? [])
      .filter(
        (link: DrawLink) => isRoundWinnerLink(link, drawDefinition) && link.target.structureId === originStructureId,
      )
      .map((link: DrawLink) => link.target.roundNumber ?? 0);
    if (!positionA || !reEntryRounds.length) continue;
    const firstReEntryRound = Math.min(...reEntryRounds);
    const { matchUps: originMatchUps } = getAllStructureMatchUps({ structure: origin, drawDefinition });
    exchangePathPositions({
      matchUps: originMatchUps.filter(
        ({ drawPositions, roundNumber }) =>
          (roundNumber ?? 0) >= firstReEntryRound &&
          (drawPositions?.includes(positionA) || (!!positionB && drawPositions?.includes(positionB))),
      ),
      structureId: originStructureId,
      tournamentRecord,
      drawDefinition,
      positionA,
      positionB,
      event,
    });
  }

  const subsequentStructures = (drawDefinition.structures ?? []).filter(
    ({ structureId }: Structure) =>
      subsequentStructureIds.includes(structureId) && !originStructureIds.has(structureId),
  );

  /**
   * A pure RELABEL. Nothing is placed and nothing is removed.
   *
   * The two participants keep their drawPositions in the structure they played in — a
   * drawPosition's binding to a participant THERE is exactly what a flip does not change — and in
   * every structure downstream the occupant's identity changes. There is no placement decision to
   * make, because the position and its binding already exist; `directLoser` and the rest of the
   * placement machinery decide WHERE a participant goes, which is not a question a swap asks.
   *
   * The one thing that can contradict a relabel is link-defined and is reconciled after the result
   * is applied — see `reconcileFedLoserEligibility`.
   */
  subsequentStructures.forEach((subsequentStructure: Structure) => {
    const { positionAssignments } = getPositionAssignments({ structure: subsequentStructure });
    // Both lookups are guarded on the id being present. When a side holds no participant — which
    // is the normal state after a double exit — the id is undefined, and an unguarded
    // `participantId === undefined` matches the first UNOCCUPIED assignment instead of matching
    // nothing. Measured: a COMPASS back-draw BYE placed by a double-walkover cascade was selected
    // that way and had a participant written onto it, leaving an assignment that was both
    // `bye: true` and assigned — a combination the two flags are meant to exclude.
    const existingWinnerAssignment = existingWinnerParticipantId
      ? positionAssignments?.find(({ participantId }) => participantId === existingWinnerParticipantId)
      : undefined;
    const existingLoserAssignment = existingLoserParticipantId
      ? positionAssignments?.find(({ participantId }) => participantId === existingLoserParticipantId)
      : undefined;

    // A relabel EXCHANGES two identities, so it needs two. When one side holds no participant —
    // the normal state after a double exit — there is nothing to exchange, and writing the missing
    // id would empty an occupied slot rather than swap it. The FINDs were already guarded on the id
    // being present; the WRITES were not, so a missing loser id was written into the winner's
    // assignment, leaving an exit matchUp with a winningSide and nobody on the losing side
    // (EXIT_WITHOUT_LOSER, census seed 9100424).
    // Each write is guarded on the id it WRITES, not merely on the id it looked up. Skipping the
    // whole structure when either is missing is too blunt — it drops a valid half-relabel and leaves
    // a loser absent from a structure that should hold them (DROPPED_PROGRESSION, census seed
    // 9100075).
    if (existingWinnerAssignment && existingLoserParticipantId) {
      existingWinnerAssignment.participantId = existingLoserParticipantId;
    }
    if (existingLoserAssignment && existingWinnerParticipantId) {
      existingLoserAssignment.participantId = existingWinnerParticipantId;
    }
  });

  // apply new winningSide and any score updates
  const scoreResult: any = modifyMatchUpScore({ ...params, context: stack });
  if (scoreResult?.error) return scoreResult;

  /**
   * The arrival this matchUp left onward now names the NEW winner's result.
   *
   * The relabel above puts the new winner in the old winner's seat, keyed by the same side, and the arrival entry there
   * still names this matchUp as its source: who arrived changed, and so did how, but nothing rewrote
   * `previousMatchUpStatus`. A WALKOVER won by side 2 corrected to a RETIRED won by side 1 read WALKOVER onward (census
   * intgate, flag ON: SINGLE_ELIMINATION 16/16 9100138 `Main|2|1`). The same rewrite the same-winner re-score makes
   * (`refreshArrivals`); a carried exit naming this source is the loser's, and `relabelWithoutDirection` settles it.
   */
  const refreshed = refreshArrivalsFrom({
    matchUps: (params.matchUpsMap ?? getMatchUpsMap({ drawDefinition }))?.drawMatchUps,
    matchUpStatus: matchUp?.matchUpStatus,
    matchUpId: matchUp?.matchUpId,
  });
  // rewritten in place, so nothing else announces them
  for (const arrival of refreshed)
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      context: 'refreshArrivalsFrom',
      eventId: event?.eventId,
      matchUp: arrival,
      drawDefinition,
      event,
    });

  /**
   * Reconciled AFTER the result is applied, deliberately.
   *
   * The check is "is the participant now occupying the fed position eligible to be there?", which
   * is a question about STATE. Asking it before the new `winningSide` was written forced the old
   * in-swap version to count wins over PRIOR ROUNDS ONLY, so as not to count the very win being
   * taken away; once the result is applied, the shared predicate over the whole structure is simply
   * correct.
   */
  const reconciliation: any = reconcileFedLoserEligibility({
    loserMatchUpDrawPositionIndex: params.targetData?.targetMatchUps?.loserMatchUpDrawPositionIndex,
    loserTargetLink: params.targetData?.targetLinks?.loserTargetLink,
    loserMatchUp: params.targetData?.targetMatchUps?.loserMatchUp,
    propagateRetirementAsExit: params.propagateRetirementAsExit,
    loserDrawPosition: existingWinnerDrawPosition,
    sourceMatchUpStatus: matchUp?.matchUpStatus,
    inContextDrawMatchUps: params.inContextDrawMatchUps,
    propagateExitStatus: params.propagateExitStatus,
    sourceMatchUpId: inContextMatchUp.matchUpId,
    winningSide: params.winningSide,
    matchUpsMap: params.matchUpsMap,
    tournamentRecord,
    drawDefinition,
    structure,
    event,
  });
  if (reconciliation?.error) return reconciliation;

  // the old loser now holds the old winner's path, and with it any later loss that feeds `FIRST_MATCHUP`
  const pathReconciliation = reconcileRelabelledPathFeeds({
    propagateRetirementAsExit: params.propagateRetirementAsExit,
    propagateExitStatus: params.propagateExitStatus,
    drawPosition: existingLoserDrawPosition,
    flippedRoundNumber: matchUpRoundNumber,
    matchUpsMap: params.matchUpsMap,
    tournamentRecord,
    drawDefinition,
    structure,
    event,
  });
  if (pathReconciliation?.error) return pathReconciliation;

  /**
   * The new loser's carried exit, re-derived from the corrected result.
   *
   * A flip relabels the old loser's place in the target structure onto the new loser, and nothing re-asked what that
   * place should hold for HOW the new loser lost: a default was not carried, and an old walkover carry decided a
   * matchUp nobody walked over. Forward play carries the exit of the result as it now stands, so this applies the
   * relabel rule (`relabelWithoutDirection`) to the flipped matchUp: carry an exit that is now one, withdraw one that
   * no longer is. A change of kind over a recorded result never reaches here: `correctionKindChange` refused it.
   * Not asked when the flipped matchUp's own loser was just PLACED: `directLoser` carried that exit already.
   */
  const relabelled = reconciliation?.context?.progressExitStatus
    ? undefined
    : relabelWithoutDirection({
        propagateRetirementAsExit: params.propagateRetirementAsExit,
        propagateExitStatus: params.propagateExitStatus,
        matchUpId: inContextMatchUp.matchUpId,
        matchUpStatus: matchUp?.matchUpStatus,
        winningSide: params.winningSide,
        matchUpsMap: params.matchUpsMap,
        tournamentRecord,
        drawDefinition,
        event,
      });
  if (relabelled?.error) return relabelled;

  // A placement can land an exit on the target matchUp, and the exit then has to continue. The
  // context is what `setMatchUpStatus` drives its propagation loop from, so it is carried out of
  // here exactly as `attemptToSetWinningSide` carries it out of `directParticipants` — a swap that
  // placed a participant must progress that participant's exit for the same reason an ordinary
  // direction does. A flip can start more than one carry (its own loser's, and a later loss it
  // re-fed); the first is the context, the rest are queued for the same loop.
  const carries = [
    reconciliation?.context?.progressExitStatus && {
      ...reconciliation.context,
      sourceMatchUpStatus: matchUp?.matchUpStatus,
      sourceMatchUpId: inContextMatchUp.matchUpId,
      loserMatchUp: params.targetData?.targetMatchUps?.loserMatchUp,
      matchUpsMap: params.matchUpsMap,
    },
    relabelled?.context?.progressExitStatus && relabelled.context,
    // a placement on the relabelled path carries its own source: the later loss, not the flipped matchUp
    pathReconciliation?.context?.progressExitStatus && pathReconciliation.context,
  ].filter(Boolean);
  if (!carries.length) return scoreResult;
  const [first, ...queued] = carries;
  return { ...scoreResult, context: { ...first, ...(queued.length ? { queuedExitContexts: queued } : {}) } };
}

/**
 * A decided matchUp whose winner the substitution + sort moved to the OTHER side is re-sided: the
 * winningSide, and everything else addressed by side, follows the winner.
 *
 * `drawPositions` is positional — side 1 is the lower position — so substituting one position and
 * re-sorting can swap which side a participant is on without changing who won. The winningSide did
 * not follow: census seed 9100583 (FEED_IN_CHAMPIONSHIP, flag ON) flipped `Consolation r2p2`, and
 * `Consolation r3p1` went from `[3,5]` won by 5 on side 2 to `[5,6]` with winningSide still 2 — now
 * naming 6, a participant who had not won, while 5 sat in the next round. That surfaced six steps
 * later as ERR_EXISTING_POSITION_ASSIGNMENT over a changed draw, and as
 * WINNING_SIDE_ADVANCEMENT_MISMATCH on DOUBLE_ELIMINATION 9305122.
 *
 * Re-sided together, because each is addressed by side and would otherwise contradict the others:
 * `winningSide`, the score (`reverseScore`), `sideExitProvenance` and `sideStatusCodes` (keyed by side) and TEAM
 * `sides`. The keyed facts are re-sided by `swapSideFacts`, the re-keying `setMatchUpDrawPositions` applies when a
 * position write moves the occupant, so the two cannot drift: a reason stays with the participant whose exit it
 * describes.
 */
function followWinnerAcrossResort({
  matchUp,
  structureId,
  drawDefinition,
  winnerDrawPosition,
  existingWinnerDrawPosition,
  existingLoserDrawPosition,
}: {
  existingWinnerDrawPosition?: number;
  existingLoserDrawPosition?: number;
  winnerDrawPosition?: number;
  drawDefinition: DrawDefinition;
  structureId: string;
  matchUp: MatchUp;
}) {
  if (!matchUp.winningSide || winnerDrawPosition === undefined) return;

  let followed: number | undefined = winnerDrawPosition;
  if (winnerDrawPosition === existingWinnerDrawPosition) followed = existingLoserDrawPosition;
  else if (existingLoserDrawPosition && winnerDrawPosition === existingLoserDrawPosition)
    followed = existingWinnerDrawPosition;

  // the followed position's side, read structurally: a lone position's side is not its index
  const followedSide = getDrawPositionSideNumber({
    matchUp: { ...matchUp, sides: undefined },
    drawPosition: followed,
    drawDefinition,
    structureId,
  });
  if (!followedSide || followedSide === matchUp.winningSide) return;

  // a side that names no sideNumber is left as it is: it is not side 2, and swapping must not make it side 1
  const otherSide = (sideNumber: number | undefined) => {
    if (sideNumber === 1) return 2;
    return sideNumber === 2 ? 1 : sideNumber;
  };
  // winningSide, sideExitProvenance and sideStatusCodes: the winner is on the other side, so each moves to it
  swapSideFacts(matchUp, true);

  if (matchUp.score?.sets?.length) {
    const { reversedScore } = reverseScore({ score: matchUp.score });
    // sets that are present read as score strings, never as the generator's refusal
    if (reversedScore) matchUp.score = { ...matchUp.score, ...reversedScore } as Score;
  }

  if (Array.isArray(matchUp.sides)) {
    matchUp.sides = matchUp.sides.map((side) => ({ ...side, sideNumber: otherSide(side.sideNumber) }));
  }
}

/**
 * Exchange two drawPositions in ONE matchUp, re-sorting, and carry a decided matchUp's winner across the re-sort. The
 * write alone, announcing nothing: `exchangePathPositions` announces each matchUp, and outcome v2's reducer folds the
 * same write for a swap it plans (`exchangeDrawPositions`), so the two cannot drift.
 */
export function exchangeMatchUpPositions({
  drawDefinition,
  structureId,
  positionA,
  positionB,
  matchUp,
}: {
  drawDefinition: DrawDefinition;
  positionA?: number;
  positionB?: number;
  structureId: string;
  matchUp: MatchUp;
}): void {
  // read BEFORE the rewrite: which position won, in the array order the winningSide refers to
  const winnerDrawPosition = getWinningSideDrawPosition({
    matchUp: { ...matchUp, sides: undefined },
    drawDefinition,
    structureId,
  });

  // The substitution can leave a position out: the flipped loser has no drawPosition when their
  // side was an empty fed slot, so `[4, 7]` becomes `[7]` once settled, its side read structurally.
  // An array of nothing settles to `[]` (census seed 9100016, FEED_IN_CHAMPIONSHIP_TO_SF).
  const substituted =
    matchUp.drawPositions?.map((drawPosition) => {
      if (drawPosition === positionA) return positionB;
      if (positionB && drawPosition === positionB) return positionA;
      return drawPosition;
    }) ?? [];
  // `normalizeDrawPositions` sorts and compacts. A lone survivor's side is no longer carried by a hole
  // (census 9100555's DE Main final once read a side-2 walkover as won by the empty side 1 when a
  // sort moved the hole); `followWinnerAcrossResort` reads it structurally.
  matchUp.drawPositions = normalizeDrawPositions(substituted);
  followWinnerAcrossResort({
    existingWinnerDrawPosition: positionA,
    drawDefinition,
    structureId,
    existingLoserDrawPosition: positionB,
    winnerDrawPosition,
    matchUp,
  });
}

/**
 * Exchange two drawPositions in the given matchUps, re-sorting only where both positions are present
 * and carrying each decided matchUp's winner across the re-sort. Shared by the source structure's later
 * rounds and by the re-entry matchUps of an origin structure.
 */
function exchangePathPositions({
  matchUps,
  structureId,
  positionA,
  positionB,
  tournamentRecord,
  drawDefinition,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  positionA?: number;
  positionB?: number;
  structureId: string;
  matchUps: MatchUp[];
  event?: Event;
}) {
  const stack = 'swapWinnerLoser';
  matchUps.forEach((matchUp) => {
    exchangeMatchUpPositions({ matchUp, structureId, positionA, positionB, drawDefinition });
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      eventId: event?.eventId,
      context: stack,
      drawDefinition,
      matchUp,
      event,
    });
  });
}

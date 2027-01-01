import { getSideExitProvenance, isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { decorateResult } from '@Functions/global/decorateResult';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { heldByPlayedLine, onlyUnassignedCallOffs } from '@Query/matchUp/tieMatchUpScore/playedLines';
import { isDoubleExit, isExit } from '@Validators/isExit';

// constants and types
import { AWAITING_RESULT, BYE, IN_PROGRESS, INCOMPLETE, SUSPENDED } from '@Constants/matchUpStatusConstants';
import { DrawDefinition, DrawLink, MatchUpStatusUnion } from '@Types/tournamentTypes';
import { DRAW, FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import { TEAM } from '@Constants/matchUpTypes';
import { ResultType } from '@Types/factoryTypes';

type DownstreamArgs = {
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  targetData: ReturnType<typeof positionTargets>;
  relevantLink?: DrawLink;
  advancesBySelection?: boolean;
};

/** one walk: the answers already given, and the first refusal met (a malformed round link downstream) */
/**
 * `carriedExitsAreInert`: the walk asks only whether somebody PLAYED downstream. See `getTargetsDownstream`.
 */
type Walk = {
  seen: Map<string, boolean>;
  refused?: ResultType;
  blockingMatchUpId?: string;
  carriedExitsAreInert?: boolean;
  clearing?: boolean;
  requireForScoring?: boolean;
  releasesUnassignedLines?: boolean;
};

/**
 * Whether anything downstream of the matchUp is active, as a boolean. A downstream structure whose
 * links cannot be read (a malformed round link) reads as ACTIVE here, never as
 * "nothing downstream". A caller that returns results asks `getTargetsDownstream`, which returns that
 * refusal as an error instead.
 */
export function isActiveDownstream(params: DownstreamArgs): boolean {
  return activeBelow(params, { seen: new Map() });
}

/**
 * A matchUp's position targets, and whether anything downstream of it is active, in one call. Either can
 * meet a malformed round link (an error): the matchUp's own, or one in a structure it feeds.
 * Either way that error is the answer.
 */
export function getTargetsDownstream(params: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  /** the cascade converging two exits here: only a result somebody PLAYED downstream is active */
  convergence?: boolean;
  /** A clear withdraws each exit the source produced, including its onward carries. */
  clearing?: boolean;
  requireForScoring?: boolean;
  releasesUnassignedLines?: boolean;
  advancesBySelection?: boolean;
  matchUpId: string;
}): ResultType & {
  targetData?: ReturnType<typeof positionTargets>;
  activeDownstream?: boolean;
  blockingMatchUpId?: string;
} {
  const targetData = positionTargets(params);
  if (targetData.error) return decorateResult({ result: targetData, stack: 'isActiveDownstream' });
  const walk: Walk = {
    seen: new Map(),
    carriedExitsAreInert: !!params.convergence,
    clearing: params.clearing,
    requireForScoring: params.requireForScoring,
    releasesUnassignedLines: params.releasesUnassignedLines,
  };
  const below = { ...params, targetData };
  // Preserve the winner's blocker when both entrants have played on.
  const activeDownstream =
    activeBelow(below, walk) || (!!params.advancesBySelection && luckyLoserActive(below, walk, true));
  if (walk.refused) return walk.refused;
  const { blockingMatchUpId } = walk;
  return { targetData, activeDownstream, ...(blockingMatchUpId ? { blockingMatchUpId } : {}) };
}

/** Turning auto-calc back on resumes a dual's tally, even with TO_BE_PLAYED.
 * Its refusal still describes a change of winner. */
export function resultBlockingClear(blockingMatchUpId: string | undefined, isTeam: boolean, enableAutoCalc?: boolean) {
  return isTeam && enableAutoCalc ? undefined : blockingMatchUpId;
}

// Name the entered result where the walk stops. A carried award or a
// BYE between it and the source is never the match to clear first.
function blocksClear(walk: Walk, matchUp?: HydratedMatchUp): true {
  if (walk.clearing) walk.blockingMatchUpId ??= matchUp?.matchUpId;
  return true;
}

function refuse(walk: Walk, targetData: ResultType): boolean {
  walk.refused ??= decorateResult({ result: targetData, stack: 'isActiveDownstream' });
  return true;
}

/**
 * A MATCHUP REACHED DOWN TWO PATHS IS ASKED ONCE.
 *
 * The walk below follows a matchUp's winner target and its loser target, and in a draw whose
 * structures re-join — DOUBLE_ELIMINATION's final, COMPASS's later directions — the same matchUp is
 * reached down both, and everything below it was walked again each time. Measured 2026-10-01
 * (`pipelineCost.test.ts`): 9,384 recursive calls of `positionTargets` from here, 4% of everything
 * `setMatchUpStatus` spent.
 *
 * A matchUp's answer depends on two things only: WHICH matchUp it is — its targets are derived from
 * the one view the whole walk shares — and the condition of the link it was reached through, which
 * the FIRST_MATCHUP BYE test reads. So the answer is kept for one walk, keyed on both, and never
 * beyond it: the next call takes a new view and a new map.
 */
function visit({ matchUpId, relevantLink, targetData, inContextDrawMatchUps, drawDefinition, walk }: any): boolean {
  const key = `${matchUpId}|${relevantLink?.linkCondition ?? ''}`;
  if (walk.seen.has(key)) return walk.seen.get(key);

  const resolvedTargetData = targetData ?? positionTargets({ matchUpId, inContextDrawMatchUps, drawDefinition });
  const active = !!activeBelow(
    { targetData: resolvedTargetData, inContextDrawMatchUps, drawDefinition, relevantLink },
    walk,
  );
  walk.seen.set(key, active);
  return active;
}

// Only the feeder whose loser took the exit is held. The other feeder
// can still supply the player to whom this match was awarded.
export function awardAgainstLoser(source?: HydratedMatchUp, receiver?: HydratedMatchUp) {
  if (!source?.winningSide || !receiver || receiver.matchUpTieId || receiver.winningSide) return false;
  const loser = source.sides?.find((side) => side.sideNumber !== source.winningSide)?.participantId;
  if (!loser) return false;
  const side = receiver.sides?.find((candidate) => candidate.participantId === loser);
  if (!side) return false;
  if (isExit(receiver.matchUpStatus)) return isRecordedHere(receiver);
  // When another feeder carries in an exit, only the losing team's
  // own seat can identify the award the director entered here.
  if (!isDoubleExit(receiver.matchUpStatus) || !side.sideNumber) return false;
  const receipt = receiver.sideExitProvenance?.[side.sideNumber];
  return receipt?.sourceMatchUpId === receiver.matchUpId && isExit(receipt.matchUpStatus);
}

function lostToPendingAward(walk: Walk, source?: HydratedMatchUp, receiver?: HydratedMatchUp) {
  return (
    !!walk.requireForScoring &&
    !!receiver &&
    !isMatchUpEventType(TEAM)(receiver.matchUpType) &&
    isExit(receiver.matchUpStatus) &&
    awardAgainstLoser(source, receiver)
  );
}

function holdsTeam(walk: Walk, match?: HydratedMatchUp) {
  return heldByPlayedLine(match) && !(walk.releasesUnassignedLines && onlyUnassignedCallOffs(match));
}

// An exit entered between two numbered positions belongs to that match even when
// the winning position has no player yet. A carried exit still belongs to its source.
function enteredOnPositions(walk: Walk, source?: HydratedMatchUp, receiver?: HydratedMatchUp): boolean {
  if (
    walk.requireForScoring !== false ||
    !source?.winningSide ||
    !receiver ||
    source.structureId !== receiver.structureId
  )
    return false;
  const { matchUpStatus, winningSide } = receiver;
  if (!(winningSide && isExit(matchUpStatus)) && !isDoubleExit(matchUpStatus)) return false;
  const from = source.sides?.find((side) => side.sideNumber === source.winningSide)?.drawPosition;
  const positions = receiver.drawPositions?.filter(Boolean);
  return !!from && positions?.length === 2 && positions.includes(from) && !carriedHere(receiver);
}

function activeBelow(params: DownstreamArgs, walk: Walk): boolean {
  // relevantLink is passed in iterative calls (see below)
  const { inContextDrawMatchUps, targetData, drawDefinition, relevantLink } = params;
  if (targetData?.error) return refuse(walk, targetData);

  /**
   * A fed FMLC BYE is inert only when the FED side holds nobody. The BYE matchUp takes one of two
   * shapes: the fed loser was withheld and the fed slot itself is the BYE — inert, nobody went
   * anywhere from it — or the fed loser is PRESENT and the BYE is their opponent, so they advanced
   * through it. The second shape carries this source's loser onward, and what they played there is
   * active. Short-circuiting it let a Main re-score that removed them from the consolation go through
   * while their played consolation match stood — `DRAW_POSITION_UNASSIGNED`, census 9000458 shrunk to
   * five steps.
   *
   * Only the FED side, which is the NUMERICALLY lower drawPosition (`fedDrawPosition` in
   * `reconcileFedLoserEligibility`). The other side of a feed-round BYE matchUp routinely holds a
   * participant ADVANCED from the structure's previous round, who has nothing to do with this source:
   * treating them as fed made a first entry of a Main round-2 result "active" once the consolation
   * had been played around its BYEs.
   */
  const byeMatchUp = targetData?.matchUp;
  const fedPosition = Math.min(...((byeMatchUp?.drawPositions ?? []).filter(Boolean) as number[]));
  const fedSideHoldsParticipant = !!byeMatchUp?.sides?.some(
    (side: HydratedSide) => side?.drawPosition === fedPosition && side?.participant,
  );
  const fmlcBYE =
    relevantLink?.linkCondition === FIRST_MATCHUP && byeMatchUp?.matchUpStatus === BYE && !fedSideHoldsParticipant;
  if (fmlcBYE) {
    // A fed FMLC BYE is normally inert. EXCEPTION: a propagated exit can advance THROUGH
    // this BYE into a downstream walkover that has since been RESOLVED — a real
    // participant fell through into the empty winner slot and advanced. That downstream
    // is genuinely active, so do NOT short-circuit; fall through to the recursion.
    const byeWinnerMatchUp = beyondByes({
      matchUp: targetData?.targetMatchUps?.winnerMatchUp,
      inContextDrawMatchUps,
      drawDefinition,
    });
    // DECIDED, not merely "a resolved exit". This tested `isExit(status)`, which is
    // `[DEFAULTED, WALKOVER, RETIRED]` — so a propagated walkover downstream of the BYE blocked the
    // re-score while a match two participants had actually PLAYED did not. The severity was
    // inverted: the derived outcome protected, the real one not.
    //
    // Measured on FIRST_MATCH_LOSER_CONSOLATION 8/6 seed 20262956: `Consolation|3|1` COMPLETED with
    // `winningSide: 1`, and the short-circuit still returned false — so the dispatch took
    // `noDownstreamDependencies` and `CANNOT_CHANGE_OUTCOME` never got the chance to refuse a Main
    // re-score that un-decided that consolation match, leaving it TO_BE_PLAYED with its 6-3 score.
    const byeWinnerDecided =
      byeWinnerMatchUp?.winningSide &&
      !!byeWinnerMatchUp.sides?.find((s: HydratedSide) => s?.sideNumber === byeWinnerMatchUp.winningSide)?.participant;
    // ...and a double exit two participants EARNED there is as decided as a win, though it has no winningSide (census
    // run-17 baseline, FIRST_MATCH_LOSER_CONSOLATION 8/7 seed 20642361: `Consolation|3|1` RETIRED then DOUBLE_DEFAULT,
    // and a winner change at `Main|2|1` fed its loser into the reservation, leaving it TO_BE_PLAYED with its score)
    if (!byeWinnerDecided && !contestedDoubleExit(byeWinnerMatchUp)) return false;
  }

  const {
    targetMatchUps: { loserMatchUp },
    targetLinks,
  } = targetData;
  const winnerMatchUp = targetData.targetMatchUps.winnerMatchUp ?? drawFedMatchUp(params);
  if (luckyLoserActive(params, walk)) return true;

  const loserTargetData =
    loserMatchUp &&
    positionTargets({
      matchUpId: loserMatchUp.matchUpId,
      inContextDrawMatchUps,
      drawDefinition,
    });
  if (loserTargetData?.error) return refuse(walk, loserTargetData);

  // NOTE: produced WALKOVER, DEFAULTEED fed into consolation structures should NOT be considered active
  // IF: the loserMatchUp has no further downstream matchUps or there is no propagated loserParticipant (e.g. DOUBLE_EXIT)
  const loserExitPropagation = loserTargetData?.targetMatchUps?.loserMatchUp;
  const loserIndex = loserTargetData?.targetMatchUps?.loserMatchUpDrawPositionIndex;
  const propagatedLoserParticipant =
    loserIndex === undefined ? undefined : loserExitPropagation?.sides?.[loserIndex]?.participant;
  const isLoserMatchUpWO = isExit(loserMatchUp?.matchUpStatus);

  /**
   * A PLAYED exit is not a propagated one, and only a propagated one may be treated as inert.
   *
   * `isExit` is a STATUS test: it is true of a walkover a referee recorded exactly as readily as of
   * one the cascade produced. Reading it alone here exempted a consolation matchUp that two
   * participants had actually played — measured on `FIRST_MATCH_LOSER_CONSOLATION` 32/27, seed
   * 9000349: the fed loser and their opponent both present, `winningSide` 2, and NO
   * `sideExitProvenance`, yet `loserMatchUpExit` came out true. `isActiveDownstream` therefore
   * returned false, `resolveAndApplyOutcome` took the `noDownstreamDependencies` branch instead of
   * `winningSideWithDownstreamDependencies`, and a winner-changing re-score of the Main matchUp was
   * ALLOWED — stripping the participant out of a consolation match they had already played and
   * leaving it `EXIT_WITHOUT_LOSER`.
   *
   * `CANNOT_CHANGE_WINNING_SIDE` is the rule that should have refused it, and it is gated on this
   * function. So the guard was not missing; it was never reached.
   *
   * The discriminator is provenance, which the cascade stamps and nothing else does — the same
   * distinction `contestedDoubleExit` below already draws, and the one this file's own comment
   * states: *a status blocks only when it was earned at this matchUp, never when it was propagated
   * into it.*
   */
  //
  // Clearing either feeder can withdraw a carried award. Continue through
  // both links to find results entered below it, including the loser's path.
  const loserMatchUpExit =
    isLoserMatchUpWO &&
    (walk.carriedExitsAreInert || !propagatedLoserParticipant || walk.clearing) &&
    // one entered there while its player waited, which the opponent has since come to and won by, is a result
    carriedHere(loserMatchUp);

  //to identify a propagated exit (WO/DEFAULT) for matches that are WO/DEFAULT, have a winning side,
  //and have only one participant (the WO/DF player).
  const loserMatchUpParticipantsCount = loserMatchUp?.sides?.filter((s: HydratedSide) => s?.participant).length ?? 0;
  const isLoserMatchUpWalkoverWithOnePlayer =
    //this catches downstream matches marked as WO with only one participant
    loserMatchUp?.winningSide && isLoserMatchUpWO && loserMatchUpParticipantsCount === 1;

  const winnerDrawPositionsCount = winnerMatchUp?.drawPositions?.filter(Boolean).length || 0;

  // A propagated exit whose winning side has been RESOLVED — a real participant fell
  // through into the empty winner slot and advanced — is genuinely active and must
  // block. Only a PENDING/produced exit (empty winner slot) is excluded below. This
  // mirrors the winnerAssigned check in isActiveMatchUp.
  // NOTE: a normally scored exit always has a participant on its winning side
  // (checkParticipants requires two participants unless propagateExitStatus), so an
  // exit with an unoccupied winning side can only be a pending propagated exit. The
  // cascade can deposit one on a natural (non-feed) round -- e.g. a COMPASS back draw,
  // where the exit advances through BYEs into a round that halves -- so this must not
  // be conditioned on feedRound.
  /**
   * GENUINELY ACTIVE, not merely ADVANCED ACTIVE.
   *
   * This asked only whether a participant OCCUPIES the winning side. That is true of a walkover the
   * cascade itself produced and handed to whoever happened to be waiting — so a derived result blocked
   * the unwind of the cascade that derived it.
   *
   * The rule, 2026-09-25: *"an advanced propagated WALKOVER where there is no participant that walkedover …
   * should be clearable"*, and on the mechanism: *"I don't think `{ allowChangePropagation: true }`
   * should be relevant … not genuinely blocked by genuinely active (as opposed to advanced active)
   * positions."* A flag is explicitly NOT the mechanism; the distinction is.
   *
   * This file already draws it and already states it — *"a status blocks only when it was earned at
   * this matchUp, never when it was propagated into it"* — and applies it on the LOSER path via
   * `isPropagatedExit` (`loserMatchUpExit`, above). The winner path did not: a presence test where its
   * sibling used a provenance test.
   *
   * ⚠️ NOT SHIPPABLE ON ITS OWN — see `derivedDownstreamNotActive.test.ts`. Permitting the clear
   * exposes an incomplete unwind: the carried walkover's status and codes are reset, but the onward
   * advancement its winner made INSIDE the same structure is not taken back, leaving a participant in
   * a later round having won nothing while `getDrawInconsistencies` still reports `valid: true`.
   * `removeLinkedWinner` handles only ACROSS-link advancement (`if (!winnerTargetLink) return`).
   */
  const winnerSideResolved =
    !!winnerMatchUp?.sides?.find((s: HydratedSide) => s?.sideNumber === winnerMatchUp.winningSide)?.participant &&
    !carriedHere(winnerMatchUp);

  /**
   * An exit RECORDED at the winnerMatchUp is a result against this source's winner, whatever the other
   * side holds.
   *
   * The NOTE above reasons that an exit with an unoccupied side can only be a pending propagated one,
   * because `checkParticipants` wants two participants. With `propagateExitStatus` it does not: a TD
   * may award a walkover to a side still waiting on its feed (G3, `exitAwardable`). That exit names
   * THIS source's winner as the one who walked over, yet `winnerDrawPositionsCount === 2` passed it as
   * inactive, so the source's winner could be flipped under it. Census seed 9000477 (COMPASS 32/29),
   * three steps: `East|1|3` decided, `East|2|2` WALKOVER to the vacant side, `East|1|3` flipped —
   * accepted, and the walkover recorded against one player was then held by the other, while the
   * first stayed in North as its loser (WINNER_NOT_ADVANCED). Provenance is what tells the recorded
   * exit from the produced one; with both positions present `winnerSideResolved` already says so.
   */
  //
  // Recorded BEFORE the opponent arrived, the walkover names only the participant already
  // there. A source that feeds the VACANT, winning side decides nothing but who arrives to take it, and may
  // change freely; only the source the exited participant came from is held. Census arm 9700004 (COMPASS
  // 8/7): a DEFAULTED recorded at `West|2|1` was "active" against `West|1|2`, which feeds its empty side,
  // and the convergence written there was refused after the draw had been mutated.
  // a director's exit recorded before the opponent arrived waits, pending, and names the one participant there
  const pendingRecordedExit =
    !winnerMatchUp?.winningSide && isExit(winnerMatchUp?.matchUpStatus) && isRecordedHere(winnerMatchUp);
  const exitedParticipantId = winnerMatchUp?.sides?.find(
    (side: HydratedSide) =>
      side?.sideNumber && (pendingRecordedExit ? !!side.participant : side.sideNumber !== winnerMatchUp.winningSide),
  )?.participant?.participantId;
  const winningSideOccupied = !!winnerMatchUp?.sides?.find(
    (side: HydratedSide) => side?.sideNumber === winnerMatchUp?.winningSide,
  )?.participant;
  const exitedCameFromSource =
    !!exitedParticipantId &&
    !!targetData?.matchUp?.sides?.some(
      (side: HydratedSide) => side?.participant?.participantId === exitedParticipantId,
    );
  const recordedWinnerExit =
    (!!winnerMatchUp?.winningSide &&
      isExit(winnerMatchUp.matchUpStatus) &&
      !carriedHere(winnerMatchUp) &&
      (winningSideOccupied || exitedCameFromSource)) ||
    (pendingRecordedExit && exitedCameFromSource);

  // if a winnerMatchUp contains a WALKOVER and its source matchUps have no winningSides it cannot be considered active
  // unless one of its downstream matchUps is active
  // a clear takes this match's teams out of the next ones, where a line they played holds them, exit or not
  const held = walk.clearing && [loserMatchUp, winnerMatchUp].find((match) => holdsTeam(walk, match));
  if (held) return blocksClear(walk, held);
  if (contestedDoubleExit(loserMatchUp)) return blocksClear(walk, loserMatchUp);
  if (contestedDoubleExit(winnerMatchUp)) return blocksClear(walk, winnerMatchUp);

  // THE ONE-PLAYER WALKOVER IS A LOSER-SIDE CARVE-OUT, and excuses only the loser target. It negated the whole test, so
  // a source whose loser stood alone in a produced walkover read as inactive whatever its winner had played since.
  // Census 20072949 (DOUBLE_ELIMINATION 8/6, `doubleExitPropagateBye: false`): `Main|2|1`'s loser held
  // `Backdraw|2|1`'s produced WALKOVER alone, so its winner's COMPLETED `Main|3|1` was never asked about; flipping
  // `Main|2|1` was let through to `noDownstreamDependencies`, which unwound the semifinal and was then refused placing
  // the old winner, already in the Backdraw final, as the new loser — after mutating. With the BYE policy on, the loser
  // target is a BYE and the same flip is refused up front.
  const loserSideActive =
    lostToPendingAward(walk, targetData?.matchUp, loserMatchUp) ||
    (!!loserMatchUp?.winningSide && !loserMatchUpExit && !isLoserMatchUpWalkoverWithOnePlayer) ||
    inPlay(walk, loserMatchUp);
  const winnerSideActive =
    (!!winnerMatchUp?.winningSide &&
      winnerDrawPositionsCount === 2 &&
      (!isExit(winnerMatchUp?.matchUpStatus) || winnerSideResolved)) ||
    inPlay(walk, winnerMatchUp);
  if (loserSideActive) return blocksClear(walk, loserMatchUp);
  if (recordedWinnerExit || winnerSideActive || enteredOnPositions(walk, targetData.matchUp, winnerMatchUp))
    return blocksClear(walk, winnerMatchUp);

  // the loser's targets are already in hand — the checks above read them. The walk is a pure read,
  // so an active loser branch answers the question and the winner branch is not walked at all; the
  // winner's targets are otherwise derived only if that matchUp has not been answered in this walk.
  const loserActive =
    loserTargetData &&
    visit({
      relevantLink: targetLinks?.loserTargetLink,
      matchUpId: loserMatchUp.matchUpId,
      targetData: loserTargetData,
      inContextDrawMatchUps,
      drawDefinition,
      walk,
    });
  if (loserActive) return true;

  return (
    !!winnerMatchUp &&
    visit({
      matchUpId: winnerMatchUp.matchUpId,
      inContextDrawMatchUps,
      drawDefinition,
      walk,
    })
  );
}

/**
 * AN EXIT CARRIED HERE, not one recorded here. An exit recorded before the opponent arrives is stamped with provenance
 * naming this matchUp as its own source (`isRecordedHere`), so `isPropagatedExit` alone read it as carried once the
 * opponent had arrived and taken it. The recorded exit then counted as inert, and the result that fed the exited
 * participant could be flipped as if nothing downstream were decided: the writer took that participant back out, found
 * the decided matchUp full and refused `ERR_EXISTING_POSITION_ASSIGNMENT` (found by randomized testing). This is the
 * predicate `getStructureDrawPositionProfiles`, `matchUpActions` and `setMatchUpState` already read.
 */
function carriedHere(matchUp?: HydratedMatchUp): boolean {
  return isPropagatedExit({ matchUp }) && !isRecordedHere(matchUp);
}

/** the statuses of a matchUp whose play has started and has no result yet */
const IN_PLAY_STATUSES: MatchUpStatusUnion[] = [AWAITING_RESULT, IN_PROGRESS, INCOMPLETE, SUSPENDED];

/**
 * A MATCHUP IN PLAY DOWNSTREAM IS ACTIVE, though nothing has been decided there.
 *
 * Every result test in `activeBelow` opens with `winningSide`, so a downstream matchUp being PLAYED — a score, or a
 * status that says play has started — read as inactive. A completed source above it could then be re-scored as
 * unfinished through `noDownstreamDependencies`, which took back the participant it had advanced and wiped the
 * live score: SINGLE_ELIMINATION 4, the final IN_PROGRESS at 3-2, `m-1-1` re-scored IN_PROGRESS 4-3 — accepted,
 * and the final left TO_BE_PLAYED with no score and one side empty.
 *
 * The rule: *"downstream matchUps e.g. "the match it feeds" should be considered active and a source matchUp (a matchUp
 * earler in the dependency chain) should not be able to be re-scored as unfinished! a downstream matchUp
 * AWAITING_RESULT should be considered an active matchUp also"*.
 *
 * In play is a status in `IN_PLAY_STATUSES`, or a score with a value. A matchUp with a `winningSide` is not asked
 * here (the result tests above own it), and neither is a BYE or an exit, whose activity is a matter of provenance
 * (`isPropagatedExit`, `contestedDoubleExit`) rather than of play.
 */
function inPlay(walk: Walk, candidate?: HydratedMatchUp): boolean {
  if (walk.releasesUnassignedLines && onlyUnassignedCallOffs(candidate)) return false;
  if (!candidate || candidate.winningSide) return false;
  const matchUpStatus = candidate.matchUpStatus;
  if (matchUpStatus === BYE || isExit(matchUpStatus) || isDoubleExit(matchUpStatus)) return false;
  return (
    (!!matchUpStatus && IN_PLAY_STATUSES.includes(matchUpStatus)) || checkScoreHasValue({ score: candidate.score })
  );
}

/**
 * A double exit that was EARNED here — not carried here — is active, and `activeBelow`'s result
 * tests (`winnerSideResolved`, the FIRST_MATCHUP BYE's `byeWinnerDecided`) are blind to it BY
 * CONSTRUCTION.
 *
 * `DOUBLE_WALKOVER` and `DOUBLE_DEFAULT` never carry a `winningSide`, because neither side
 * advances. Each of those tests opens with `matchUp?.winningSide`, so no double exit could ever
 * satisfy one however real it was.
 *
 * Two conditions separate a real result from a derived one, and BOTH are needed:
 *
 *  1. **Two occupied sides.** A double exit with one occupant or none is the PENDING shape the
 *     cascade deposits ahead of an arrival. It must stay inert — that is the invariant
 *     `pendingDoubleExitNotActive.test.ts` pins, and widening to it re-blocks everything the
 *     carve-outs in `activeBelow` exist to unblock.
 *  2. **At least one side NOT carried by propagation.** A convergence — two propagated exits
 *     arriving from different sources and collapsing into a double exit — has two occupants who
 *     never played it, and `sideExitProvenance` records BOTH sides as carried. Such a matchUp is
 *     wholly derived from upstream, so unwinding that upstream must remain permitted and this
 *     guard must stay transparent to it. Measured in `pendingDoubleExitNotActive.test.ts`: a
 *     Backdraw convergence with provenance on both sides, alongside a natively-recorded
 *     Consolation double exit with none.
 *
 * The distinction is the general one this guard already needs everywhere: a status blocks only
 * when it was earned at this matchUp, never when it was propagated into it.
 */
function contestedDoubleExit(candidate?: HydratedMatchUp): boolean {
  if (!isDoubleExit(candidate?.matchUpStatus)) return false;
  const occupiedSides = (candidate?.sides ?? []).filter((side) => side?.participant);
  if (occupiedSides.length !== 2) return false;
  const provenance = getSideExitProvenance({ matchUp: candidate });
  return !occupiedSides.every((side: any) => provenance?.[side.sideNumber]);
}

/**
 * The first matchUp at or beyond this one that is not a BYE, following winner targets. A BYE the cascade placed can sit
 * in front of another, and whoever the second carried on played where the chain ends (census run-17 baseline,
 * FIRST_MATCH_LOSER_CONSOLATION 16/11 seed 20653720, `allowChangePropagation`: `Main|2|4`'s double default reserved
 * `Consolation|2|4`, a BYE beside a BYE, which went on into `Consolation|3|2`'s BYE, and the participant opposite it
 * played `Consolation|4|1`; re-scoring the double default to a win fed its loser into the seat and left that matchUp
 * TO_BE_PLAYED with its score).
 */
function beyondByes({
  inContextDrawMatchUps,
  drawDefinition,
  matchUp,
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUp?: HydratedMatchUp;
}): HydratedMatchUp | undefined {
  let current = matchUp;
  // a chain of winner targets is no longer than the draw
  for (let guard = inContextDrawMatchUps?.length ?? 0; current?.matchUpStatus === BYE && guard > 0; guard--) {
    const next = positionTargets({ matchUpId: current.matchUpId, inContextDrawMatchUps, drawDefinition });
    current = next.error ? undefined : next.targetMatchUps?.winnerMatchUp;
  }
  return current;
}

/**
 * A LUCKY LOSER'S MAIN RESULT HOLDS THE RESULT THEY LOST. A lucky loser stands in MAIN because they lost the qualifying
 * matchUp, so their MAIN matchUp is downstream of it exactly as the qualifier's is: clearing or
 * changing the qualifying result takes them back out of MAIN. Asked only of the winner, the clear was let
 * through over a MAIN result the lucky loser had played, and left them there having lost nothing
 * (ADVANCED_ACROSS_LINK_FROM_UNDECIDED), or took them out and left a walkover in MAIN naming nobody
 * (WINNING_SIDE_WITHOUT_PARTICIPANT, EXIT_WITHOUT_LOSER); found by randomized testing. Their MAIN matchUp is asked as a
 * winner's would be, with the qualifying matchUp as its source.
 */
function luckyLoserActive(params: DownstreamArgs, walk: Walk, advancesBySelection = false): boolean {
  const { inContextDrawMatchUps, drawDefinition, targetData } = params;
  const luckyLoserMatchUp = drawFedMatchUp({ targetData, inContextDrawMatchUps, advancesBySelection, loser: true });
  if (!luckyLoserMatchUp) return false;
  const fedTargetData = {
    targetMatchUps: { winnerMatchUp: luckyLoserMatchUp },
    matchUp: targetData.matchUp,
    targetLinks: {},
  };
  return activeBelow({ inContextDrawMatchUps, drawDefinition, targetData: fedTargetData }, walk);
}

/**
 * WHERE A WINNER FED INTO A DRAW STANDS. A link whose target `feedProfile` is DRAW (a qualifying structure's final round
 * into MAIN) names no target matchUp: its winner is placed at a drawPosition chosen when they are placed, so
 * `positionTargets` returns no `winnerMatchUp`, and nothing the qualifier had played in MAIN was asked. Clearing the
 * qualifying result was then let through over a MAIN result the qualifier had played, and left them there having won
 * nothing (ADVANCED_ACROSS_LINK_FROM_UNDECIDED; found by randomized testing). The matchUp asked is the one of the link's
 * target round that holds the source matchUp's winner, as `removeQualifier` finds it; a winner not placed yet stands
 * nowhere and nothing is asked. With `loser`, the one holding its loser placed there as a lucky loser
 * (`luckyLoserActive`).
 */
function drawFedMatchUp({
  inContextDrawMatchUps,
  advancesBySelection,
  targetData,
  loser,
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  targetData: ReturnType<typeof positionTargets>;
  advancesBySelection?: boolean;
  loser?: boolean;
}): HydratedMatchUp | undefined {
  const source = targetData?.matchUp;
  if (!source?.winningSide) return undefined;
  const linked = targetData.targetLinks?.winnerTargetLink?.target;
  // Selection seats the winners in a new order without a fixed winner link.
  // Follow each arrival to the match that holds them, leaving placement alone.
  const selected =
    !linked && advancesBySelection && source.structureId && source.roundNumber
      ? { structureId: source.structureId, roundNumber: source.roundNumber + 1 }
      : undefined;
  const target = linked?.feedProfile === DRAW ? linked : selected;
  if (!target) return undefined;
  const participantId = source.sides?.find(
    (side: HydratedSide) => side?.sideNumber && (side.sideNumber === source.winningSide) !== !!loser,
  )?.participantId;
  if (!participantId) return undefined;
  return (inContextDrawMatchUps ?? []).find(
    (matchUp) =>
      matchUp.structureId === target.structureId &&
      matchUp.roundNumber === target.roundNumber &&
      matchUp.sides?.some((side) => side?.participantId === participantId),
  );
}

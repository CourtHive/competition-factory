import { exitToAwaitedLoser } from '@Query/matchUp/exitToAwaitedLoser';
import { tallyAfterTeamClear, winnerFromLines } from '@Query/matchUp/lineClearBlocked';
import { teamDecisionStands } from '@Query/matchUps/exitScoreLines';
import { feedEligibilityChange, lineFeedEligibilityChange } from '@Mutate/matchUps/matchUpStatus/feedEligibilityGuard';
import { addMatchUpScheduleItems } from '@Mutate/matchUps/schedule/scheduleItems/scheduleItems';
import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { removalMissingDrawPositions } from '@Mutate/matchUps/drawPositions/removeDirectedParticipants';
import { fedLoserPlacementRefusal } from '@Mutate/matchUps/drawPositions/reconcileFedLoserEligibility';
import { assignedSeatsHeld, exitAwardable, lineMissesTeam, lineWinnerSeatEmpty } from '@Helpers/outcome/exitAwardable';
import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { getTargetsDownstream, resultBlockingClear } from '@Query/drawDefinition/isActiveDownstream';
import { isValidMatchUpFormat, isWellFormedMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import { hasPropagatedExitDownstream } from '@Query/drawDefinition/hasPropagatedExitDownstream';
import { getCompetitionPolicy } from '@Query/drawDefinition/competition/getCompetitionPolicy';
import { resolveTieScoreSource } from '@Query/hierarchical/tieFormats/resolveTieScoreSource';
import { getMappedStructureMatchUps, getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { propagatesByeOnDoubleExit } from '@Query/drawDefinition/propagatesByeOnDoubleExit';
import { correctionKindChange } from '@Mutate/matchUps/matchUpStatus/correctionKindGuard';
import { getProjectedDualWinningSide } from '@Query/matchUp/getProjectedDualWinningSide';
import { rosterNeedsShaping, shapedAdHocRoster } from '@Mutate/structures/adHocRoster';
import { projectTeamOutcome } from '@Query/matchUp/tieMatchUpScore/projectTeamOutcome';
import { currentReceiptKey, directLoserSeat } from '@Query/matchUps/exitReceiptSides';
import { declaredWinnerPlayedOn } from '@Query/matchUp/lineTakesPlayedOnDualWinner';
import { DUAL_TALLY_FORMAT } from '@Query/matchUps/roundRobinTally/dualTallyFormat';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { getDrawPositionWinCount } from '@Query/matchUp/getDrawPositionWinCount';
import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { resolveScoringFormat } from '@Query/hierarchical/resolveScoringFormat';
import { buildTargetIndex, type TargetIndex } from '@Query/matchUp/targetIndex';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { ensuredDualSides } from '@Mutate/matchUps/lineUps/ensureSideLineUps';
import { copyTieFormat } from '@Query/hierarchical/tieFormats/copyTieFormat';
import { isDeciderStructure } from '@Query/drawDefinition/deciderStructures';
import { inheritsTieFormat } from '@Mutate/matchUps/score/inheritsTieFormat';
import { getPolicyDefinitions } from '@Query/extensions/getAppliedPolicies';
import { dualKeepsOwnDecision } from '@Query/matchUp/dualKeepsOwnDecision';
import { lastSetFormatIsTimed } from '@Query/matchUp/lastSetFormatisTimed';
import { isUnscoredOutcome } from '@Query/matchUp/getDrawPositionWinCount';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { getMalformedRoundLink } from '@Query/drawDefinition/linkGetter';
import { isDrawnDual } from '@Query/matchUp/tieMatchUpScore/isDrawnDual';
import { isRotatingPartnerDraw } from '@Validators/rotatingPartnerDraw';
import { addGoesTo, hasStoredGoesTo } from '@Query/matchUps/addGoesTo';
import { buildStructuralIndex } from '@Query/matchUps/structuralIndex';
import { isAnyExit, isDoubleExit, isExit } from '@Validators/isExit';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { heldSeatRefusal } from '@Query/matchUp/heldSeatRefusal';
import { resultOppositeABye } from '@Query/matchUp/clearsABye';
import { analyzeMatchUp } from '@Query/matchUp/analyzeMatchUp';
import { teamLevelMatchUps } from '@Acquire/teamLevelMatchUps';
import { isActiveMatchUp } from '@Query/matchUp/activeMatchUp';
import { positionsReadyForResult } from '@Query/matchUp/positionsReadyForResult';
import { teamsSeated, unplayedLine } from '@Query/matchUp/tieMatchUpScore/playedLines';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { isLadder } from '@Query/drawDefinition/isLadder';
import { isLucky } from '@Query/drawDefinition/isLucky';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { findStructure } from '@Acquire/findStructure';
import { canonicalJson } from '@Tools/canonicalJson';
import { unreadableFeed } from './readOutcomeEdges';
import { isObject } from '@Tools/objects';
import { earnedPosition } from './plan/placementClaims';
import { bareResultRequest } from './plan/planShared';
import { holdsReasons } from './reasons';
import { overlap } from '@Tools/arrays';
import {
  getSideExitProvenance,
  carriedExitStatus,
  isPropagatedExit,
  isRecordedHere,
} from '@Helpers/drawTopology/sideExitProvenance';
import {
  relabelledPathFeedChanges,
  relabelledPathFeedRefusal,
} from '@Mutate/matchUps/drawPositions/relabelledPathFeeds';
import {
  missingDrawPositionsRefusal,
  type MissingDrawPositionsParams,
} from '@Query/matchUp/missingDrawPositionsRefusal';

// constants and types
import {
  BYE,
  COMPLETED,
  IN_PROGRESS,
  NOT_PLAYED,
  TO_BE_PLAYED,
  completedMatchUpStatuses,
} from '@Constants/matchUpStatusConstants';
import type { BuildViewArgs, OutcomeRequest, OutcomeScore, OutcomeView, Reservation, ThroughBye } from './types';
import type { ByePassage, ByeWalk, CarryLevel, WinnerLinkSeat, WinnerLoserSeat } from './types';
import { ABANDONED, DOUBLE_DEFAULT, DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import type { PositionTargetsResult } from '@Query/matchUp/positionTargets';
import { getSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';
import type { ErrorType } from '@Constants/errorConditionConstants';
import { TieScoreSourceEnum } from '@Types/tournamentTypes';
import { LINEUPS } from '@Constants/extensionConstants';
import type { MatchUpsMap } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/matchUpTypes';
import {
  DOUBLE_ELIMINATION,
  FIRST_MATCHUP,
  CONTAINER,
  LOSER,
  WINNER,
  WIN_RATIO,
  QUALIFYING,
  DRAW,
} from '@Constants/drawDefinitionConstants';
import type {
  DrawDefinition,
  DrawLink,
  Event,
  MatchUp,
  MatchUpStatusUnion,
  Score,
  SideExitProvenanceEntry,
  Structure,
} from '@Types/tournamentTypes';
import {
  POLICY_TYPE_PROGRESSION,
  POLICY_TYPE_ROUND_ROBIN_TALLY,
  POLICY_TYPE_SCORING,
} from '@Constants/policyConstants';

/**
 * The outcome pipeline, v2: the view.
 *
 * Everything § 2 asks of the draw, answered once and read-only. The questions are asked through the
 * engine's QUERIES (`positionTargets`, `isActiveDownstream`, `hasPropagatedExitDownstream`,
 * `analyzeMatchUp`, …): a function that takes the draw and answers a question is a query and v2
 * calls it; a function that takes params and returns a result is the v1 pipeline and v2 imports
 * none of it. `feedEligibilityChange` is a predicate on the draw and sits on the query side of that
 * line despite its directory.
 *
 * Nothing here writes. v1's `handleTeamAutoCalc` stamps `disableAutoCalc` and ensures line-ups on
 * its way to a refusal; the view projects the dual's winner instead and leaves both to the apply.
 */

const LIVE_OR_UNSET = new Set<string | undefined>([undefined, TO_BE_PLAYED]);

/**
 * The exit statuses carried into a matchUp from ELSEWHERE: an entry this matchUp produced is unwound
 * before it is re-entered (a re-scored double exit makes a single exit, not a convergence), so it is
 * not something a new exit converges with.
 */
function carriedStatuses(
  matchUp?: HydratedMatchUp,
  sourceMatchUpId?: string,
  draw?: DrawContext,
): MatchUpStatusUnion[] {
  return Object.entries(getSideExitProvenance({ matchUp }) ?? {})
    .filter(([, entry]) => entry?.sourceMatchUpId !== sourceMatchUpId)
    .filter(([sideNumber, entry]) => !arrivedByWinning(matchUp, Number(sideNumber), entry, draw))
    .map(([, entry]) => carriedExitStatus(entry))
    .filter((status): status is MatchUpStatusUnion => !!status);
}

type DrawContext = {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  targetIndex?: TargetIndex;
};

/**
 * An entry that records how a side ARRIVED, not an exit standing on it.
 *
 * Records written before arrivals stopped recording a status stamped an arrival with its source's status, so a
 * participant who won a
 * DEFAULTED carried `{ matchUpStatus: DEFAULTED, previousMatchUpStatus: DEFAULTED }` into the next round: the same
 * shape as the exit the loser of that DEFAULTED carries over the loser link. Only the link tells them apart. v1's
 * forward rules read the target's status and never saw the entry; this read did, and planned a convergence where a
 * present participant wins the produced exit (census w2 9100389, DE 8/8, `Main|2|2`). The writer now records an
 * arrival with no `matchUpStatus`, so on a current record `carriedExitStatus` already answers nothing for it; this
 * read remains for records that still carry the old shape.
 */
function arrivedByWinning(
  matchUp: HydratedMatchUp | undefined,
  sideNumber: number,
  entry: SideExitProvenanceEntry | undefined,
  draw?: DrawContext,
): boolean {
  if (!draw || !matchUp || !entry?.sourceMatchUpId || isDoubleExit(entry.previousMatchUpStatus)) return false;
  if (!matchUp.sides?.some((side) => side?.sideNumber === sideNumber && side.participantId)) return false;
  const { targetMatchUps } = positionTargets({ ...draw, matchUpId: entry.sourceMatchUpId, asReferences: true });
  return targetMatchUps?.winnerMatchUp?.matchUpId === matchUp.matchUpId;
}

/**
 * Did `sourceMatchUpId` place a BYE this holder holds? It did when it feeds one of the holder's BYE seats across its
 * loser link: read from the draw, not from the `byeClaims` ledger the double exit used to record there.
 */
function placedTheHoldersBye(matchUp: HydratedMatchUp, sourceMatchUpId: string, draw: DrawContext): boolean {
  const byeSeats = (matchUp.sides ?? []).filter((side) => side?.bye).map((side) => side?.drawPosition);
  if (!byeSeats.length) return false;
  const { loserMatchUp, loserTargetDrawPosition } =
    positionTargets({ ...draw, matchUpId: sourceMatchUpId, asReferences: true })?.targetMatchUps ?? {};
  return loserMatchUp?.structureId === matchUp.structureId && byeSeats.includes(loserTargetDrawPosition);
}

/**
 * The exit an occupant of a BYE-held seat carries, written where they LANDED: since #5331 a carry follows its carrier
 * to their furthest round. When this request withdraws the BYE its double exit placed on the loser target, v1 brings
 * the occupant back and their exit with them (`reconcileCarriesPastByes` re-carries from the origin record), and the
 * arriving loser's exit converges with it — census 20178071 (FEED_IN_CHAMPIONSHIP 8/7, `Consolation|2|2`), where this
 * view, reading the holder alone, had planned the loser's walkover won by the occupant; and census 20057285,
 * where v1 itself lost the carry until the origin record was kept on the holder (`progressExitStatus` RULE 1).
 *
 * Since F2 (census A1, 2026-10-17) v1 also records the carry on the holder itself, beside the BYE, in every round and
 * in either entry order (`recordCarryBesideBye`), so `carriedStatuses` reads it there. A holder the carrier passed
 * before that, BYE first and outside the last round, records only the BYE it placed, and for it the carry is still read
 * where the carrier landed. One carry is one exit: an onward entry from an origin the holder already records is not
 * read twice.
 */
function carriedOnwardFromHolder(
  matchUp?: HydratedMatchUp,
  sourceMatchUpId?: string,
  draw?: DrawContext,
): MatchUpStatusUnion[] {
  if (!draw || !matchUp || !sourceMatchUpId || matchUp.matchUpStatus !== BYE) return [];
  const provenance = getSideExitProvenance({ matchUp }) ?? {};
  if (!placedTheHoldersBye(matchUp, sourceMatchUpId, draw)) return [];
  const recordedHere = new Set(
    Object.values(provenance)
      .filter((entry) => !!entry?.sourceMatchUpId && !!carriedExitStatus(entry))
      .map((entry) => entry?.sourceMatchUpId),
  );
  const statuses: MatchUpStatusUnion[] = [];
  for (const side of matchUp.sides ?? []) {
    if (!side?.participantId) continue;
    const onward = draw.inContextDrawMatchUps.filter(
      (candidate) =>
        candidate.structureId === matchUp.structureId &&
        (candidate.roundNumber ?? 0) > (matchUp.roundNumber ?? 0) &&
        candidate.sides?.some((candidateSide) => candidateSide?.participantId === side.participantId),
    );
    for (const candidate of onward) {
      const sideNumber = candidate.sides?.find((s) => s?.participantId === side.participantId)?.sideNumber;
      const entry = sideNumber ? getSideExitProvenance({ matchUp: candidate })?.[sideNumber] : undefined;
      const status = carriedExitStatus(entry);
      if (status && entry?.sourceMatchUpId !== sourceMatchUpId && !recordedHere.has(entry?.sourceMatchUpId))
        statuses.push(status);
    }
  }
  return statuses;
}

/** an exit standing on a matchUp, other than one this matchUp produced itself */
/**
 * An exit HELD beside a BYE one round back, reached through that BYE in the structure's LAST round. v1 carries an
 * arriving exit past a BYE, and in the last round, with nowhere further, records it beside the BYE
 * (`recordCarryBesideBye`, which since F2 records it beside a BYE in every round); the settle step then converges it
 * with the exit the feeding BYE matchUp holds (RULE 4).
 * So that held exit stands for the arrival to meet (census run-17 baseline, DOUBLE_ELIMINATION 8/5 seeds 20622028 and
 * 20630577, policy off: `Backdraw|2|1`'s double walkover relayed past `Backdraw|3|1`'s BYE, and the Main final's walkover
 * loser reaching `Backdraw|4|1` converged with it, where v2 had planned a walkover awarded to the BYE's seat).
 */
function heldBesideFeederBye(
  matchUp?: HydratedMatchUp,
  sourceMatchUpId?: string,
  draw?: DrawContext,
): MatchUpStatusUnion[] {
  if (!draw || !matchUp || matchUp.matchUpStatus !== BYE) return [];
  const structureMatchUps = draw.inContextDrawMatchUps.filter(
    (candidate) => candidate.structureId === matchUp.structureId,
  );
  if (structureMatchUps.some((candidate) => (candidate.roundNumber ?? 0) > (matchUp.roundNumber ?? 0))) return [];
  return (
    structureMatchUps
      // the copy carries the stored `winnerMatchUpId`, or the one the view derived on a draw storing none; a feeder
      // still without one (`hasStoredGoesTo` asks whether a structure stores ANY edge) is read from its links
      .filter(
        (feeder) =>
          feeder.matchUpStatus === BYE &&
          (feeder.winnerMatchUpId ?? winnerTargetOf(feeder.matchUpId, draw)) === matchUp.matchUpId,
      )
      .flatMap((feeder) => Object.values(getSideExitProvenance({ matchUp: feeder }) ?? {}))
      .filter((entry) => entry?.sourceMatchUpId !== sourceMatchUpId)
      .map((entry) => carriedExitStatus(entry))
      .filter((status): status is MatchUpStatusUnion => !!status)
  );
}

const winnerTargetOf = (matchUpId: string, draw: DrawContext): string | undefined =>
  positionTargets({ ...draw, matchUpId, asReferences: true })?.targetMatchUps?.winnerMatchUp?.matchUpId;

function standingExits(matchUp?: HydratedMatchUp, sourceMatchUpId?: string, draw?: DrawContext): MatchUpStatusUnion[] {
  const carried = [
    ...carriedStatuses(matchUp, sourceMatchUpId, draw),
    ...carriedOnwardFromHolder(matchUp, sourceMatchUpId, draw),
    ...heldBesideFeederBye(matchUp, sourceMatchUpId, draw),
  ];
  if (carried.length) return carried;
  // the status is this matchUp's own product when an exit entry came from it: judged on EXIT entries
  // only, since a BYE claim on the other side is not an exit (seed 6341103: a BYE claim on side 1 and
  // this matchUp's earlier DEFAULTED on side 2 made the old every-entry test false)
  const own = Object.values(getSideExitProvenance({ matchUp }) ?? {}).some(
    (entry) => entry?.sourceMatchUpId === sourceMatchUpId && !!carriedExitStatus(entry),
  );
  return isExit(matchUp?.matchUpStatus) && !own ? [matchUp?.matchUpStatus as MatchUpStatusUnion] : [];
}

/**
 * An exit decided this matchUp for the seat still awaiting its second participant, and a
 * result recorded below it would be taken back by a convergence there. The arrival carrying an exit of their own takes
 * that seat and carries the exit on from its winner matchUp, as past a BYE. Asked as v1's \`carryPastDecidedMatchUp\`
 * asks it: a single exit won by an empty side, a winner matchUp to go on to, and active downstream read as a
 * convergence reads it.
 */
function decidedForArrival({
  inContextDrawMatchUps,
  drawDefinition,
  matchUp,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUp?: HydratedMatchUp;
}): boolean {
  if (!matchUp || !isExit(matchUp.matchUpStatus) || !matchUp.winningSide) return false;
  if (matchUp.sides?.find((side) => side?.sideNumber === matchUp.winningSide)?.participantId) return false;
  const downstream = getTargetsDownstream({
    matchUpId: matchUp.matchUpId,
    inContextDrawMatchUps,
    convergence: true,
    drawDefinition,
  });
  return !downstream.error && !!downstream.activeDownstream && !!downstream.targetData?.targetMatchUps?.winnerMatchUp;
}

/** an exit carried in from this source stands on a side of the matchUp */
function carriesExitFrom(matchUp?: HydratedMatchUp, sourceMatchUpId?: string): boolean {
  return Object.values(getSideExitProvenance({ matchUp }) ?? {}).some(
    (entry) => entry?.sourceMatchUpId === sourceMatchUpId && !!carriedExitStatus(entry),
  );
}

// A self receipt records a director's decision. A result produced
// by an upstream exit cannot change that donor's choice on re-entry.
function ownsLinkedLoser(source: MatchUp, target: HydratedMatchUp, matches?: HydratedMatchUp[]) {
  if (Object.values(source.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId !== source.matchUpId)) return false;
  const held = matches?.find((m) => m.matchUpId === source.matchUpId);
  const loser = held?.sides?.find((s) => s.sideNumber === 3 - source.winningSide!)?.participantId;
  return !!loser && target.sides?.some((s) => s.participantId === loser);
}

// Retract only the losing path when the winner can stand independently.
// A winner link can meet the loser again, and a further exit can carry a
// claim of its own. A conflicting score cannot certify a standing advance.
function plannedCarry(repeat: OutcomeView['repeatedCarry'], targets?: PositionTargetsResult, team?: boolean) {
  if (!repeat?.corrected) return repeat;
  if (targets?.targetLinks?.winnerTargetLink) return;
  const matchUp = targets?.targetMatchUps?.winnerMatchUp;
  if (!matchUp) return repeat;
  // A TEAM correction never re-enters the winner. Its next dual can
  // have an independent result, including its own walkover.
  if (isAnyExit(matchUp.matchUpStatus)) return team ? repeat : undefined;
  if (!matchUp.winningSide || !matchUp.score?.sets?.length) return repeat;
  const { calculatedWinningSide } = analyzeMatchUp({ matchUp });
  return !calculatedWinningSide || calculatedWinningSide === matchUp.winningSide ? repeat : undefined;
}

// A repeated exit can change its own carry without changing the winner.
// Read the receipt, including a carry that passed through a BYE. A final
// sends both players to its Decider on loss count alone.
function repeatedCarry(
  request: OutcomeRequest,
  source: MatchUp,
  matches: HydratedMatchUp[] | undefined,
  draw: DrawDefinition,
  team: boolean,
) {
  const { matchUpStatus, winningSide, flags } = request;
  if (!winningSide || source.winningSide !== winningSide) return;
  const previous = source.matchUpStatus;
  if (previous !== WALKOVER && previous !== DEFAULTED && previous !== RETIRED) return;
  const retirement = matchUpStatus === RETIRED && flags.propagateExitStatus && flags.propagateRetirementAsExit;
  const played = matchUpStatus === undefined || matchUpStatus === COMPLETED;
  const correcting = previous !== RETIRED && (played || (team ? matchUpStatus === RETIRED && !retirement : retirement));
  // A dual played to the same winner retracts its former exit. Repeating
  // the exit or carrying a new one is a different call.
  if (team && (!correcting || flags.enableAutoCalc)) return;
  if (!correcting && previous !== matchUpStatus) return;
  if (
    !source.loserMatchUpId ||
    source.loserMatchUpId === source.winnerMatchUpId ||
    source.collectionId ||
    flags.propagatingExit
  )
    return;
  const target = matches?.find((m) => m.matchUpId === source.loserMatchUpId);
  if (!target) return;
  if (draw.drawType !== DOUBLE_ELIMINATION && !ownsLinkedLoser(source, target, matches)) return;
  const receipt = Object.values(target.sideExitProvenance ?? {}).find((r) => r.sourceMatchUpId === source.matchUpId);
  const label = previous === RETIRED ? WALKOVER : previous;
  if (receipt && (carriedExitStatus(receipt) !== label || receipt.previousMatchUpStatus !== previous)) return;
  const carried =
    carriesExitFrom(target, source.matchUpId) ||
    (target.matchUpStatus === BYE &&
      !!matches?.some((m) => m.structureId === target.structureId && carriesExitFrom(m, source.matchUpId)));
  // A played result cancels the old exit even if propagation was declined or
  // omitted. The same proof lets the downstream guard check the old award.
  if (correcting) return carried ? { carried, next: !!retirement, corrected: true as const } : undefined;
  const eligible = matchUpStatus !== RETIRED || flags.propagateRetirementAsExit;
  if (!eligible && !carried) return;
  const explicit = flags.preserveExitDecision ? undefined : flags.propagateExitStatus;
  // A retirement that was already carried stands until explicitly withdrawn.
  const next = explicit !== false && (carried || (explicit === true && eligible));
  return { carried, next };
}

/**
 * the loser's matchUp holds the carry THIS matchUp made there and nothing else: the carried exit, awarded to the
 * side opposite the carrier (somebody, or nobody yet), this matchUp's entry its only provenance, no loser link out of it
 * (the carrier carried nothing further), and nothing played on from it (the next matchUp, where the awardee may stand,
 * to be played with no result). v1's `relabelsTheCarry` rewrites it in place and the same exit entered again leaves it;
 * a carry the awardee has played on from stands as it was (`withdrawable`), read as a result of its own.
 */
function carryHeld(
  matchUp: HydratedMatchUp | undefined,
  carrierDrawPosition: number | undefined,
  sourceMatchUpId: string | undefined,
  draw: DrawContext,
): boolean {
  if (!matchUp || !carrierDrawPosition || !sourceMatchUpId) return false;
  if (!isExit(matchUp.matchUpStatus) || !matchUp.winningSide || matchUp.loserMatchUpId) return false;
  if (carriedStatuses(matchUp, sourceMatchUpId, draw).length) return false;
  const carrierSide = matchUp.sides?.find((side) => side.drawPosition === carrierDrawPosition)?.sideNumber;
  if ((carrierSide !== 1 && carrierSide !== 2) || matchUp.winningSide !== 3 - carrierSide) return false;
  const provenance = getSideExitProvenance({ matchUp }) ?? {};
  const entries = Object.values(provenance).filter(Boolean);
  if (entries.length !== 1 || provenance[carrierSide]?.sourceMatchUpId !== sourceMatchUpId) return false;
  if (!carriedExitStatus(provenance[carrierSide])) return false;
  const next = draw.inContextDrawMatchUps.find((candidate) => candidate.matchUpId === matchUp.winnerMatchUpId);
  return (
    !next || (next.matchUpStatus === TO_BE_PLAYED && !next.winningSide && !checkScoreHasValue({ score: next.score }))
  );
}

function carriesExit(matchUp?: HydratedMatchUp, draw?: DrawContext): boolean {
  return carriedStatuses(matchUp, undefined, draw).length > 0;
}

function winnerTarget(
  winnerMatchUp?: HydratedMatchUp,
  sourceMatchUpId?: string,
  draw?: DrawContext,
): OutcomeView['targets']['winner'] {
  if (!winnerMatchUp) return undefined;
  return {
    structureId: winnerMatchUp.structureId,
    roundNumber: winnerMatchUp.roundNumber,
    roundPosition: winnerMatchUp.roundPosition,
    matchUpStatus: winnerMatchUp.matchUpStatus,
    carriesExit: carriesExit(winnerMatchUp, draw),
    carriedStatuses: standingExits(winnerMatchUp, sourceMatchUpId, draw),
    holdsResult: !!winnerMatchUp.winningSide || !!winnerMatchUp.score?.sets?.length,
    hasBye: !!winnerMatchUp.sides?.some((side) => side?.bye),
    drawPositions: (winnerMatchUp.drawPositions ?? []).filter(
      (position): position is number => typeof position === 'number',
    ),
  };
}

/**
 * THE MATCHUP A PARTICIPANT PLACED OPPOSITE A BYE GOES ON INTO (a loser fed onto the seat, or a winner into a BYE-held
 * target), as v1 sends them (`advanceIntoWinnerMatchUp`): their position joins
 * the BYE matchUp's winner matchUp in the same structure. Planned only for a clean arrival there: the next matchUp is
 * `TO_BE_PLAYED`, holds no BYE, exit, carry, provenance or result, has no earlier advance of the BYE's position to
 * replace, and does not then feed a FIRST_MATCHUP reservation. Undefined otherwise (a cascade v1 runs).
 */
function throughBye(
  byeMatchUp: HydratedMatchUp | undefined,
  drawPosition: number | undefined,
  draw: DrawContext,
): ThroughBye | undefined {
  if (!byeMatchUp || !drawPosition || byeMatchUp.matchUpStatus !== BYE) return undefined;
  const { targetMatchUps, targetLinks } = positionTargets({ ...draw, matchUpId: byeMatchUp.matchUpId }) ?? {};
  const next = targetMatchUps?.winnerMatchUp;
  if (!next || targetLinks?.winnerTargetLink || next.structureId !== byeMatchUp.structureId) return undefined;
  const target = winnerTarget(next, byeMatchUp.matchUpId, draw);
  if (
    !target ||
    target.matchUpStatus !== TO_BE_PLAYED ||
    target.hasBye ||
    target.carriesExit ||
    target.carriedStatuses.length ||
    target.holdsResult ||
    Object.keys(next.sideExitProvenance ?? {}).length
  )
    return undefined;
  // the loser's own position may stand there already, advanced structurally while their seat was empty: they occupy
  // it, and v1 announces the matchUp. The BYE's position standing there is an earlier advance v1 replaces: not planned
  const byePositions = (byeMatchUp.drawPositions ?? []).filter((position) => position && position !== drawPosition);
  if (target.drawPositions.some((position) => byePositions.includes(position))) return undefined;
  const drawPositions = [...new Set([...target.drawPositions, drawPosition])].sort((a, b) => a - b);
  if (drawPositions.length > 2) return undefined;
  if (drawPositions.length === 2) {
    const onward = positionTargets({ ...draw, matchUpId: next.matchUpId, asReferences: true })?.targetLinks
      ?.loserTargetLink;
    if (onward?.linkCondition === FIRST_MATCHUP) return undefined;
  }
  return { matchUpId: next.matchUpId, drawPositions };
}

/**
 * RULE 1 again: a carrier placed opposite a BYE whose matchUp beyond is no clean landing (`throughBye`). v1
 * re-propagates the exit onto the nearest later matchUp of the structure holding the carrier (`findAdvancementMatchUp`):
 * where that is a BYE-held matchUp too, the carry is recorded beside that BYE and goes on again; where the BYE matchUp
 * is the structure's last round, there is nowhere further and the carry stops. Read where every BYE-held matchUp passed
 * already holds the carrier's position (advanced structurally while their seat was empty) opposite a BYE, and the
 * passage ends in the last round or in a clean matchUp (`throughBye`'s terms). A BYE matchUp whose winner crosses a link
 * (DOUBLE_ELIMINATION's Backdraw final) is v1's.
 */
function byePassage(
  byeMatchUp: HydratedMatchUp | undefined,
  drawPosition: number | undefined,
  draw: DrawContext,
): ByePassage | undefined {
  if (!byeMatchUp || !drawPosition || byeMatchUp.matchUpStatus !== BYE) return undefined;
  const byes: string[] = [];
  let current = byeMatchUp;
  while (byes.length < SETTLE_PASS_LIMITS.exitLevels) {
    const nextId = positionTargets({ ...draw, matchUpId: current.matchUpId, asReferences: true })?.targetMatchUps
      ?.winnerMatchUp?.matchUpId;
    if (!nextId) return { byes };
    const next = draw.inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === nextId);
    // the carrier's seat is free, so their position holds nobody wherever it stands: a BYE beside it there makes that
    // matchUp a BYE, which holds no winner. Across a winner link (the Backdraw final's) no matchUp beyond holds that
    // position, and `throughBye` refuses the link
    const carrierSide = next?.sides?.find((side) => side.drawPosition === drawPosition);
    const passed = !!carrierSide && next?.sides?.some((side) => side.sideNumber !== carrierSide.sideNumber && side.bye);
    if (!next || !passed) {
      const through = throughBye(current, drawPosition, draw);
      return through ? { byes, through } : undefined;
    }
    byes.push(next.matchUpId);
    current = next;
  }
  return undefined;
}

/**
 * THE LEVELS A CARRIED EXIT GOES ON TO (`propagateExitFrom`). From the matchUp the exit lands in, the carrier is
 * that matchUp's loser, and v1's nested write directs them across its loser link (`directLoser`), carrying the exit
 * again. Each level is read from the draw as the call found it: the link targets of the landing (`positionTargets`),
 * the seat it feeds and the matchUp holding it. Only for a call that may carry. Past a BYE opposite the seat (RULE 1) the
 * walk goes on from the matchUp beyond it (`throughBye`). It stops where nothing is linked on, at a BYE it cannot pass,
 * and at v1's bound (`SETTLE_PASS_LIMITS.exitLevels`), where it
 * says so: v1 refuses there (`SETTLE_BOUND_REACHED`), and v2 abstains.
 */
function carryLevels(
  draw: DrawContext,
  matchUpsMap: MatchUpsMap,
  landingMatchUpId?: string,
): OutcomeView['targets']['carryLevels'] {
  const levels: CarryLevel[] = [];
  let fromMatchUpId = landingMatchUpId;
  for (let level = 0; fromMatchUpId; level += 1) {
    if (level >= SETTLE_PASS_LIMITS.exitLevels) return { levels, bounded: true };
    const { targetMatchUps, targetLinks } = positionTargets({ ...draw, matchUpId: fromMatchUpId }) ?? {};
    const next = targetMatchUps?.loserMatchUp;
    const drawPosition = targetMatchUps?.loserTargetDrawPosition;
    if (!next || !drawPosition) break;
    const seat = loserTargetSeat(draw.drawDefinition, next.structureId, drawPosition, next.drawPositions);
    // a BYE opposite the seat (RULE 1): the carrier goes on past it into the matchUp beyond, where the exit lands
    const through = seat?.opponentBye ? throughBye(next, drawPosition, draw) : undefined;
    // no clean matchUp beyond that BYE: RULE 1 again through the BYEs past it, or the carry stops
    const passage = seat?.opponentBye && !through ? byePassage(next, drawPosition, draw) : undefined;
    levels.push({
      directLoserSeat: directLoserSeat(
        draw.inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === fromMatchUpId),
        next,
        targetLinks?.loserTargetLink,
        drawPosition,
        true,
      ),
      linkCondition: targetLinks?.loserTargetLink?.linkCondition,
      record: storedSideRecord(matchUpsMap, next.matchUpId),
      carriesExit: carriesExit(next, draw),
      matchUpStatus: next.matchUpStatus,
      structureId: next.structureId,
      matchUpId: next.matchUpId,
      hasResult: hasResult(next),
      fromMatchUpId,
      drawPosition,
      seat,
      ...(through ? { through } : {}),
      ...(passage ? { passage } : {}),
      // a single exit standing there that links its loser on: where the carry converges, that double exit's seats
      ...(next.loserMatchUpId && isExit(next.matchUpStatus)
        ? { walk: walkSeats(draw, positionTargets({ ...draw, matchUpId: next.matchUpId })) }
        : {}),
    });
    // a passage's landing links nothing on in any draw that holds one: the walk ends with it
    if (!seat || passage || (seat.opponentBye && !through)) break;
    fromMatchUpId = through?.matchUpId ?? next.matchUpId;
  }
  return { levels, bounded: false };
}

/** the seat `matchUpId`'s loser link feeds (`positionTargets`), and the matchUp holding it, read before the call writes */
function winnerLoserSeat(
  draw: DrawContext,
  request: OutcomeRequest,
  matchUpId?: string,
): OutcomeView['targets']['winnerLoserSeat'] {
  // read only for a double exit's call: its produced exit is the only one that leaves the seat unfillable
  if (!matchUpId || !isDoubleExit(request.matchUpStatus)) return undefined;
  return loserSeatOf(draw, matchUpId);
}

/** the seat a waiting exit's loser is sent to as the winner arriving opposite is awarded it (`waitingExitArrival`) */
function waitingLoserSeat(
  draw: DrawContext,
  request: OutcomeRequest,
  next?: HydratedMatchUp,
): OutcomeView['targets']['waitingLoserSeat'] {
  if (!next?.loserMatchUpId || next.winningSide) return undefined;
  if (isDoubleExit(request.matchUpStatus)) return undefined;
  if (next.matchUpStatus !== WALKOVER && next.matchUpStatus !== DEFAULTED) return undefined;
  const seat = loserSeatOf(draw, next.matchUpId);
  if (!seat) return undefined;
  // the seat's receipt key, for the exit the loser carries across under `propagateExitStatus`
  const { targetMatchUps, targetLinks } = positionTargets({ ...draw, matchUpId: next.matchUpId }) ?? {};
  const direct = directLoserSeat(
    next,
    targetMatchUps?.loserMatchUp,
    targetLinks?.loserTargetLink,
    seat.drawPosition,
    true,
  );
  return { ...seat, direct };
}

/**
 * A stored double exit left by a call that is not one (`removeDoubleExit`): the call's matchUp and each matchUp on
 * its winner path, in its structure, to the final, with the seat each one's loser link feeds. v1's unwind visits each
 * of those seats. Undefined otherwise.
 */
export function unwindLoserSeats(
  draw: DrawContext,
  request: Pick<OutcomeRequest, 'matchUpStatus'>,
  matchUp: MatchUp,
): OutcomeView['targets']['unwindLoserSeats'] {
  if (!isDoubleExit(matchUp.matchUpStatus) || matchUp.matchUpStatus === request.matchUpStatus) return undefined;
  const byId = new Map(draw.inContextDrawMatchUps.map((entry) => [entry.matchUpId, entry]));
  const levels: { matchUpId: string; loserSeat?: WinnerLoserSeat }[] = [];
  let entry = byId.get(matchUp.matchUpId);
  const structureId = entry?.structureId;
  while (entry && entry.structureId === structureId && levels.length <= byId.size) {
    levels.push({
      matchUpId: entry.matchUpId,
      loserSeat: entry.loserMatchUpId ? loserSeatOf(draw, entry.matchUpId) : undefined,
    });
    entry = entry.winnerMatchUpId ? byId.get(entry.winnerMatchUpId) : undefined;
  }
  // the matchUp the final's winner link leads into (DOUBLE_ELIMINATION's Decider): v1's walk crosses the link and
  // writes it back to be played as it writes the path; one level, its own seat read as any level's
  if (entry) {
    levels.push({
      matchUpId: entry.matchUpId,
      loserSeat: entry.loserMatchUpId ? loserSeatOf(draw, entry.matchUpId) : undefined,
    });
  }
  // A clear or correction can reach a closed final over its winner link, then the Decider over both links.
  if (
    (request.matchUpStatus === TO_BE_PLAYED || isDoubleExit(entry?.matchUpStatus)) &&
    entry?.winnerMatchUpId &&
    entry.winnerMatchUpId === entry.loserMatchUpId
  ) {
    const decider = byId.get(entry.winnerMatchUpId);
    if (decider && !decider.winnerMatchUpId && !decider.loserMatchUpId) levels.push({ matchUpId: decider.matchUpId });
  }
  return levels;
}

export function loserSeatOf(draw: DrawContext, matchUpId: string, depth = 0): WinnerLoserSeat | undefined {
  const targets = positionTargets({ ...draw, matchUpId });
  const { targetMatchUps, targetLinks } = targets;
  const matchUp = targetMatchUps?.loserMatchUp;
  const drawPosition = targetMatchUps?.loserTargetDrawPosition;
  if (!matchUp || !drawPosition) return undefined;
  // a BYE there that links its own loser on: an unwind taking it back cascades to that seat (`handleLoserMatchUpRemoval`)
  const beyond =
    matchUp.loserMatchUpId && depth < SETTLE_PASS_LIMITS.exitLevels
      ? loserSeatOf(draw, matchUp.matchUpId, depth + 1)
      : undefined;
  const seat = loserTargetSeat(draw.drawDefinition, matchUp.structureId, drawPosition, matchUp.drawPositions);
  const standingBye = inactiveStandingBye(draw, matchUp, drawPosition, seat);
  // Two BYEs can also make the next match a BYE. Read its own loser
  // link so a clear can take back just the reservation that it made.
  const advancedLoser =
    seat?.opponentBye && seat.byeFromPropagation && !depth && matchUp.winnerMatchUpId
      ? loserSeatOf(draw, matchUp.winnerMatchUpId, depth + 1)
      : undefined;
  return {
    ...(advancedLoser && { advancedLoser }),
    ...(beyond ? { beyond } : {}),
    ...(depth && seat?.bye && sharedLoserBye(draw, targets.matchUp, targets) ? { sharedBye: true } : {}),
    seat: seat && { ...seat, ...(standingBye ? { standingBye } : {}) },
    foreignProducedSeat: foreignProducedSeat(draw, matchUp),
    drawPositions: (matchUp.drawPositions ?? []).filter((position): position is number => !!position),
    linkCondition: targetLinks?.loserTargetLink?.linkCondition,
    matchUpStatus: matchUp.matchUpStatus,
    structureId: matchUp.structureId,
    matchUpId: matchUp.matchUpId,
    hasResult: hasResult(matchUp),
    drawPosition,
  };
}

/** Keep the caller's selected link/seat; read its occupancy after preceding writes. */
export function currentLinkedSeat(draw: DrawContext, matchUpsMap: MatchUpsMap, selected: WinnerLoserSeat) {
  const matchUp = draw.inContextDrawMatchUps.find((entry) => entry.matchUpId === selected.matchUpId);
  if (!matchUp || matchUp.structureId !== selected.structureId) return undefined;
  const seat = loserTargetSeat(draw.drawDefinition, selected.structureId, selected.drawPosition, matchUp.drawPositions);
  if (!seat) return undefined;
  return {
    seat: {
      ...selected,
      seat,
      drawPositions: (matchUp.drawPositions ?? []).filter((position): position is number => !!position),
      matchUpStatus: matchUp.matchUpStatus,
      hasResult: hasResult(matchUp),
    },
    levels: matchUp.loserMatchUpId ? carryLevels(draw, matchUpsMap, matchUp.matchUpId) : undefined,
  };
}

/**
 * A double exit's call: the levels a BYE it places goes on to across loser links, from the loser matchUp (its own
 * seat's, or under `doubleExitPropagateBye: false` the produced exit's there) and from the matchUp holding the seat its
 * produced exit leaves unfillable. A BYE matchUp's loser is the BYE, so v1 places a BYE on its loser seat too
 * (`advanceDrawPosition`), level by level, walked as a carried exit's levels are (`carryLevels`, bounded alike)
 */
function byeLevels(
  draw: DrawContext,
  matchUpsMap: MatchUpsMap,
  request: OutcomeRequest,
  targetData?: PositionTargetsResult,
): OutcomeView['targets']['byeLevels'] {
  if (!isDoubleExit(request.matchUpStatus)) return undefined;
  const loserMatchUp = targetData?.targetMatchUps?.loserMatchUp;
  const winnerMatchUpId = targetData?.targetMatchUps?.winnerMatchUp?.matchUpId;
  const unfillable = winnerMatchUpId
    ? positionTargets({ ...draw, matchUpId: winnerMatchUpId })?.targetMatchUps?.loserMatchUp
    : undefined;
  return {
    own: loserMatchUp?.loserMatchUpId ? carryLevels(draw, matchUpsMap, loserMatchUp.matchUpId) : undefined,
    unfillable: unfillable?.loserMatchUpId ? carryLevels(draw, matchUpsMap, unfillable.matchUpId) : undefined,
  };
}

type WalkContext = {
  draw: DrawContext;
  byId: Map<string, HydratedMatchUp>;
  /** `${structureId}|${drawPosition}` of every position holding a BYE, as the walk leaves them */
  byes: Set<string>;
  /** positions holding a participant */
  held: Set<string>;
  /** each matchUp's positions and status, as the walk leaves them */
  positions: Map<string, number[]>;
  statuses: Map<string, string | undefined>;
  steps: number;
};

const seatKey = (structureId: string | undefined, drawPosition: number) => `${structureId}|${drawPosition}`;

/** a matchUp the walk may write: holding no result, score, codes or provenance, to be played or a BYE */
function walkable(context: WalkContext, matchUp: HydratedMatchUp): boolean {
  const status = context.statuses.get(matchUp.matchUpId);
  return (
    (status === TO_BE_PLAYED || status === BYE) &&
    !hasResult(matchUp) &&
    !holdsReasons(matchUp) &&
    !Object.keys(matchUp.sideExitProvenance ?? {}).length
  );
}

/**
 * THE BYE WALK (the BYE chain): v1's `assignDrawPositionBye` recursion on a copy of the draw. A seat given a
 * BYE makes the furthest matchUp of its structure holding its position a BYE (`setMatchUpStatusBYE`); the position beside
 * it there goes on (`advanceDrawPosition`), or, holding none past its first round, the BYE goes to that matchUp's loser
 * seat (`assignByeToLoserTarget`). Undefined where it meets what that plain recursion does not cover: a matchUp holding a
 * result, a participant displaced, a fed loser seat, a winner link or a link condition, an advance that makes a matchUp
 * to be played a BYE, or a walk longer than v1's own bound allows.
 */
function placeWalkBye(
  context: WalkContext,
  structureId: string,
  drawPosition: number,
  named: boolean,
  walk: ByeWalk,
): boolean {
  context.steps += 1;
  if (context.steps > SETTLE_PASS_LIMITS.exitLevels * 8) return false;
  const key = seatKey(structureId, drawPosition);
  if (context.byes.has(key)) return true;
  const holding = context.draw.inContextDrawMatchUps.filter(
    (matchUp) =>
      matchUp.structureId === structureId && context.positions.get(matchUp.matchUpId)?.includes(drawPosition),
  );
  if (!holding.length) return false;
  const furthest = holding.reduce((a, b) => ((b.roundNumber ?? 0) > (a.roundNumber ?? 0) ? b : a));
  const initial = holding.reduce((a, b) => ((b.roundNumber ?? 0) < (a.roundNumber ?? 0) ? b : a));
  // a participant here is a carrier the BYE displaces: their landing waits for an opponent, with no award to withdraw,
  // and v1 takes their carry back (`withdrawDisplacedCarry`)
  if (context.held.has(key) || !walkable(context, furthest)) return false;
  context.byes.add(key);
  context.statuses.set(furthest.matchUpId, BYE);
  walk.writes.push({ kind: 'bye', matchUpId: furthest.matchUpId, named });
  walk.matchUpIds.push(furthest.matchUpId);
  const other = context.positions.get(furthest.matchUpId)?.find((position) => position !== drawPosition);
  let placed = true;
  if (other) placed = advanceWalkPosition(context, furthest, other, walk);
  else if ((furthest.roundNumber ?? 0) > (initial.roundNumber ?? 0))
    placed = walkByeToLoserSeat(context, furthest, named, walk);
  // v1 announces a structure's assignments as each placement returns: the deepest first
  walk.assigns.push({ structureId, drawPosition, matchUpId: initial.matchUpId, named });
  return placed;
}

/**
 * `advanceDrawPosition`: the position into the next matchUp of the structure, and the BYE beside it (the walk advances
 * only out of a matchUp whose other side is a BYE) to the seat its loser link feeds
 */
function advanceWalkPosition(
  context: WalkContext,
  matchUp: HydratedMatchUp,
  drawPosition: number,
  walk: ByeWalk,
): boolean {
  const { targetMatchUps, targetLinks } = positionTargets({ ...context.draw, matchUpId: matchUp.matchUpId }) ?? {};
  if (targetLinks?.winnerTargetLink) return false;
  const next = targetMatchUps?.winnerMatchUp && context.byId.get(targetMatchUps.winnerMatchUp.matchUpId);
  if (next && next.structureId === matchUp.structureId && !advanceWalkWinner(context, next, drawPosition, walk))
    return false;
  const loserMatchUp = targetMatchUps?.loserMatchUp;
  const loserPosition = targetMatchUps?.loserTargetDrawPosition;
  if (!targetLinks?.loserTargetLink || !loserMatchUp || !loserPosition) return true;
  if (loserMatchUp.structureId === matchUp.structureId) return true;
  // a fed seat (`assignFedDrawPositionBye`) or a conditioned link: v1's
  if (targetLinks.loserTargetLink.linkCondition || loserMatchUp.roundNumber !== 1) return false;
  return placeWalkBye(context, loserMatchUp.structureId, loserPosition, false, walk);
}

/** `advanceWinner`: the position joins the next matchUp; beside a BYE there it goes on again */
function advanceWalkWinner(context: WalkContext, next: HydratedMatchUp, drawPosition: number, walk: ByeWalk): boolean {
  if (!walkable(context, next)) return false;
  const existing = context.positions.get(next.matchUpId) ?? [];
  if (!existing.includes(drawPosition) && existing.length >= 2) return false;
  const paired = existing.find((position) => position !== drawPosition);
  const isBye = context.byes.has(seatKey(next.structureId, drawPosition));
  const pairedIsBye = !!paired && context.byes.has(seatKey(next.structureId, paired));
  const byeHeld = isBye || pairedIsBye;
  // a matchUp to be played made a BYE by the advance: v1's
  if (byeHeld !== (context.statuses.get(next.matchUpId) === BYE)) return false;
  const drawPositions = [...new Set([...existing, drawPosition])].sort((a, b) => a - b);
  context.positions.set(next.matchUpId, drawPositions);
  walk.writes.push({ kind: 'advance', matchUpId: next.matchUpId, drawPositions });
  walk.matchUpIds.push(next.matchUpId);
  if (!byeHeld) return true;
  const advancing = pairedIsBye ? drawPosition : paired;
  if (advancing) return advanceWalkPosition(context, next, advancing, walk);
  return walkByeToLoserSeat(context, next, false, walk);
}

/** `assignByeToLoserTarget`: a BYE matchUp past its first round sends its BYE to the seat its loser link feeds */
function walkByeToLoserSeat(context: WalkContext, matchUp: HydratedMatchUp, named: boolean, walk: ByeWalk): boolean {
  const { targetMatchUps, targetLinks } = positionTargets({ ...context.draw, matchUpId: matchUp.matchUpId }) ?? {};
  const link = targetLinks?.loserTargetLink;
  const loserMatchUp = targetMatchUps?.loserMatchUp && context.byId.get(targetMatchUps.loserMatchUp.matchUpId);
  if (!link || !loserMatchUp?.drawPositions) return true;
  if (link.linkCondition || loserMatchUp.feedRound) return false;
  const sideNumber = 2 - ((matchUp.roundPosition ?? 0) % 2);
  const drawPosition = loserMatchUp.sides?.find((side) => side.sideNumber === sideNumber)?.drawPosition;
  if (!drawPosition) return false;
  return placeWalkBye(context, loserMatchUp.structureId, drawPosition, named, walk);
}

/**
 * A double exit's call (the BYE chain): the walk from its own loser seat (the event named, `handleLoserMatchUp`)
 * and then from the seat its produced exit leaves unfillable (no event), on the draw the first leaves
 */
function byeWalk(
  draw: DrawContext,
  request: OutcomeRequest,
  targetData?: PositionTargetsResult,
): OutcomeView['targets']['byeWalk'] {
  return isDoubleExit(request.matchUpStatus) ? walkSeats(draw, targetData) : undefined;
}

/**
 * A carry whose first landing holds a single carried exit and links its loser on (the BYE walk): where the
 * arriving exit converges there, the double exit places its BYEs as an entered one does. The walk from the landing's own
 * loser seat (a carrier there displaced, `withdrawDisplacedCarry`) and from the seat its produced exit leaves unfillable
 */
function landingWalk(
  draw: DrawContext,
  request: OutcomeRequest,
  targetData?: PositionTargetsResult,
): OutcomeView['targets']['landingWalk'] {
  if (!carriesOn(request, targetData)) return undefined;
  const landing = targetData?.targetMatchUps?.loserMatchUp;
  if (!landing?.loserMatchUpId || !isExit(landing.matchUpStatus)) return undefined;
  return walkSeats(draw, positionTargets({ ...draw, matchUpId: landing.matchUpId }));
}

function walkSeats(
  draw: DrawContext,
  targetData?: PositionTargetsResult,
): { own?: ByeWalk; unfillable?: ByeWalk } | undefined {
  const loserMatchUp = targetData?.targetMatchUps?.loserMatchUp;
  const ownPosition = targetData?.targetMatchUps?.loserTargetDrawPosition;
  const winnerMatchUpId = targetData?.targetMatchUps?.winnerMatchUp?.matchUpId;
  const unfillable = winnerMatchUpId ? loserSeatOf(draw, winnerMatchUpId) : undefined;
  if (!loserMatchUp && !unfillable) return undefined;
  const context: WalkContext = {
    byId: new Map(draw.inContextDrawMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp])),
    positions: new Map(
      draw.inContextDrawMatchUps.map((matchUp) => [
        matchUp.matchUpId,
        (matchUp.drawPositions ?? []).filter((position): position is number => !!position),
      ]),
    ),
    statuses: new Map(draw.inContextDrawMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp.matchUpStatus])),
    byes: new Set(),
    held: new Set(),
    steps: 0,
    draw,
  };
  for (const structure of draw.drawDefinition.structures ?? []) {
    for (const assignment of positionAssignmentsOf(structure) ?? []) {
      const key = seatKey(structure.structureId, assignment.drawPosition);
      if (assignment.bye) context.byes.add(key);
      if (assignment.participantId) context.held.add(key);
    }
  }
  const walked = (structureId: string, drawPosition: number, named: boolean): ByeWalk | undefined => {
    const walk: ByeWalk = { assigns: [], writes: [], matchUpIds: [] };
    return placeWalkBye(context, structureId, drawPosition, named, walk) ? walk : undefined;
  };
  const ownLink = targetData?.targetLinks?.loserTargetLink;
  // behind FIRST_MATCHUP too: nobody loses a double exit, and v1 places the BYE whatever the condition says
  const own =
    loserMatchUp && ownPosition && (!ownLink?.linkCondition || ownLink.linkCondition === FIRST_MATCHUP)
      ? walked(loserMatchUp.structureId, ownPosition, true)
      : undefined;
  if (loserMatchUp && !own) return undefined;
  const conditioned = unfillable?.linkCondition && unfillable.linkCondition !== FIRST_MATCHUP;
  const second =
    unfillable && !conditioned ? walked(unfillable.structureId, unfillable.drawPosition, false) : undefined;
  return { own, ...(second ? { unfillable: second } : {}) };
}

/**
 * A double exit's call whose next matchUp holds an exit: where they converge, the double exit there produces on into
 * the matchUp after it, whose loser seat nobody will fill. That seat (as `winnerLoserSeat` reads one) and the levels a BYE
 * placed there goes on to
 */
function onwardLoserSeat(
  draw: DrawContext,
  matchUpsMap: MatchUpsMap,
  request: OutcomeRequest,
  targetData?: PositionTargetsResult,
): OutcomeView['targets']['onwardLoserSeat'] {
  const winnerMatchUp = targetData?.targetMatchUps?.winnerMatchUp;
  if (!isDoubleExit(request.matchUpStatus) || !isExit(winnerMatchUp?.matchUpStatus)) return undefined;
  const onwardId = winnerMatchUp?.winnerMatchUpId;
  const seat = onwardId ? winnerLoserSeat(draw, request, onwardId) : undefined;
  if (!seat) return undefined;
  const linked = draw.inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === seat.matchUpId)?.loserMatchUpId;
  return { ...seat, levels: linked ? carryLevels(draw, matchUpsMap, seat.matchUpId) : undefined };
}

/**
 * A double exit's call whose loser seat lands on a pending exit (1b): where they converge, the double exit there produces
 * on into the matchUp after it, whose own loser seat takes a BYE (F3, DEA:1050–1063). That seat (as `winnerLoserSeat`
 * reads one) and the levels a BYE placed there goes on to
 */
function convergedLoserSeat(
  draw: DrawContext,
  matchUpsMap: MatchUpsMap,
  request: OutcomeRequest,
  targetData?: PositionTargetsResult,
): OutcomeView['targets']['convergedLoserSeat'] {
  const loserMatchUp = targetData?.targetMatchUps?.loserMatchUp;
  if (!isDoubleExit(request.matchUpStatus) || !isExit(loserMatchUp?.matchUpStatus)) return undefined;
  const onwardId = loserMatchUp?.winnerMatchUpId;
  const onward = onwardId ? draw.inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === onwardId) : undefined;
  if (!onward?.loserMatchUpId) return undefined;
  const seat = winnerLoserSeat(draw, request, onward.matchUpId);
  if (!seat) return undefined;
  const linked = draw.inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === seat.matchUpId)?.loserMatchUpId;
  return { ...seat, levels: linked ? carryLevels(draw, matchUpsMap, seat.matchUpId) : undefined };
}

// A completed dual can resolve an exit already waiting at its loser link.
// In that case the losing team of the receiving dual carries the exit.
function waitingAwardLevels(
  team: boolean,
  request: OutcomeRequest,
  draw: DrawContext,
  matchUpsMap: MatchUpsMap,
  targetData?: PositionTargetsResult,
) {
  if (!team || !request.flags.propagateExitStatus) return;
  const waiting = targetData?.targetMatchUps?.loserMatchUp;
  if (!waiting?.loserMatchUpId || waiting.winningSide) return;
  if (waiting.matchUpStatus !== WALKOVER && waiting.matchUpStatus !== DEFAULTED) return;
  return carryLevels(draw, matchUpsMap, waiting.matchUpId);
}

/** a call that may carry an exit across a loser link (`propagateExitStatus`, an exit status, a loser matchUp) */
function carriesOn(request: OutcomeRequest, targetData?: PositionTargetsResult): boolean {
  return (
    !!request.flags.propagateExitStatus && isExit(request.matchUpStatus) && !!targetData?.targetMatchUps?.loserMatchUp
  );
}

/** where a carried exit lands: the loser's matchUp, or past a BYE opposite the seat, the matchUp beyond it */
function carryLanding(
  drawDefinition: DrawDefinition,
  targetData: PositionTargetsResult | undefined,
  draw: DrawContext,
): string | undefined {
  const loserMatchUp = targetData?.targetMatchUps?.loserMatchUp;
  const drawPosition = targetData?.targetMatchUps?.loserTargetDrawPosition;
  const seat = loserTargetSeat(drawDefinition, loserMatchUp?.structureId, drawPosition, loserMatchUp?.drawPositions);
  if (!seat?.opponentBye) return loserMatchUp?.matchUpId;
  const through = throughBye(loserMatchUp, drawPosition, draw) ?? byePassage(loserMatchUp, drawPosition, draw)?.through;
  return through?.matchUpId;
}

/** a carried exit's loser placed opposite a BYE with no clean matchUp beyond it: the BYEs passed after it */
function loserByePassage(
  request: OutcomeRequest,
  drawDefinition: DrawDefinition,
  targetData: PositionTargetsResult | undefined,
  draw: DrawContext,
): ByePassage | undefined {
  if (!carriesOn(request, targetData)) return undefined;
  return loserByeTraversal(drawDefinition, targetData, draw);
}

/** The same structural BYE passage, without requiring a carried exit (C20). */
function loserByeTraversal(
  drawDefinition: DrawDefinition,
  targetData: PositionTargetsResult | undefined,
  draw: DrawContext,
): ByePassage | undefined {
  const loserMatchUp = targetData?.targetMatchUps?.loserMatchUp;
  const drawPosition = targetData?.targetMatchUps?.loserTargetDrawPosition;
  const seat = loserTargetSeat(drawDefinition, loserMatchUp?.structureId, drawPosition, loserMatchUp?.drawPositions);
  if (!seat?.opponentBye || throughBye(loserMatchUp, drawPosition, draw)) return undefined;
  return byePassage(loserMatchUp, drawPosition, draw);
}

/** the drawPosition a side of the matchUp holds */
function sideDrawPosition(matchUp: HydratedMatchUp | undefined, sideNumber: 1 | 2): number | undefined {
  return matchUp?.sides?.find((side) => side.sideNumber === sideNumber)?.drawPosition;
}

/**
 * A swap's relabel in its own structure, as v1's `swapWinnerLoser` finds it: the later-round matchUps holding the old
 * winner's position or the old loser's, from the stored map. Only built for a call that may swap (a winner changing with
 * `allowChangePropagation`).
 */
function swapPath({
  inContextDrawMatchUps,
  inContextMatchUp,
  loserTargetLink,
  drawDefinition,
  matchUpsMap,
  structure,
  matchUp,
  request,
  event,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  inContextMatchUp?: HydratedMatchUp;
  loserTargetLink?: DrawLink;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  structure?: Structure;
  request: OutcomeRequest;
  matchUp: MatchUp;
  event?: Event;
}): OutcomeView['targets']['swap'] {
  const winningSide = matchUp.winningSide;
  if (!request.flags.allowChangePropagation || !request.winningSide || !winningSide) return undefined;
  if (request.winningSide === winningSide || !inContextMatchUp?.structureId) return undefined;
  const positionA = sideDrawPosition(inContextMatchUp, winningSide as 1 | 2);
  const positionB = sideDrawPosition(inContextMatchUp, (3 - winningSide) as 1 | 2);
  if (!positionA) return undefined;
  const structureId = inContextMatchUp.structureId;
  const roundNumber = inContextMatchUp.roundNumber ?? 0;
  const path = (matchUpsMap.mappedMatchUps[structureId]?.matchUps ?? []).filter(
    (candidate) =>
      (candidate.roundNumber ?? 0) > roundNumber &&
      (candidate.drawPositions?.includes(positionA) || (!!positionB && candidate.drawPositions?.includes(positionB))),
  );
  return {
    ...swapRelabels({
      inContextDrawMatchUps,
      feedEligibility: () =>
        !!structure &&
        swapFeedEligibility({
          inContextDrawMatchUps,
          inContextMatchUp,
          loserTargetLink,
          drawDefinition,
          positionA,
          positionB,
          structure,
          matchUp,
          request,
          event,
        }),
      winningSide: winningSide as 1 | 2,
      inContextMatchUp,
      drawDefinition,
      structureId,
    }),
    positionA,
    positionB,
    pathMatchUpIds: path.map(({ matchUpId }) => matchUpId),
    pathCarriesExit: path.some(
      (candidate) =>
        isAnyExit(candidate.matchUpStatus) || Object.values(candidate.sideExitProvenance ?? {}).some(Boolean),
    ),
    linkedOut: (drawDefinition.links ?? []).some((link) => link.source?.structureId === structureId),
  };
}

/**
 * Whether a swap the call asks for meets an active fed seat across a FIRST_MATCHUP link: v1's two refusals, asked in
 * v1's order before `swapWinnerLoser` writes anything, read on the view's own base (no hydration). Only asked for a call
 * that may swap; both return at once unless a FIRST_MATCHUP feed is in reach.
 */
function swapMeetsActivePosition({
  inContextDrawMatchUps,
  inContextMatchUp,
  loserTargetLink,
  drawDefinition,
  loserMatchUp,
  structure,
  matchUp,
  request,
  event,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  inContextMatchUp?: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  loserTargetLink?: DrawLink;
  loserMatchUp?: MatchUp;
  structure?: Structure;
  request: OutcomeRequest;
  matchUp: MatchUp;
  event?: Event;
}): boolean {
  const winningSide = matchUp.winningSide;
  if (!request.flags.allowChangePropagation || !request.winningSide || !winningSide || !structure) return false;
  if (request.winningSide === winningSide || !inContextMatchUp) return false;
  const existingWinnerDrawPosition = sideDrawPosition(inContextMatchUp, winningSide as 1 | 2);
  const existingLoserDrawPosition = sideDrawPosition(inContextMatchUp, (3 - winningSide) as 1 | 2);
  const flippedRoundNumber = inContextMatchUp.roundNumber;
  const placement = fedLoserPlacementRefusal({
    loserTargetLink,
    loserMatchUp,
    prospectiveLoserDrawPosition: existingWinnerDrawPosition as number,
    departingLoserDrawPosition: existingLoserDrawPosition as number,
    inContextDrawMatchUps,
    flippedRoundNumber,
    drawDefinition,
    structure,
    event,
  });
  if (placement?.error) return true;
  const pathFeed = relabelledPathFeedRefusal({
    matchUpStatus: request.matchUpStatus,
    existingWinnerDrawPosition,
    existingLoserDrawPosition,
    inContextDrawMatchUps,
    score: request.score as Score | undefined,
    flippedRoundNumber,
    fromIndex: true,
    drawDefinition,
    structure,
    matchUp,
    event,
  });
  return !!pathFeed?.error;
}

/**
 * A swap can exchange occupants directly if eligibility stays unchanged.
 * A single later loss can be reseated separately. A change on the original
 * match or several affected feeders still needs a wider reconciliation.
 */
function swapFeedEligibility({
  inContextDrawMatchUps,
  inContextMatchUp,
  loserTargetLink,
  drawDefinition,
  positionA,
  positionB,
  structure,
  matchUp,
  request,
  event,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  inContextMatchUp: HydratedMatchUp;
  loserTargetLink?: DrawLink;
  drawDefinition: DrawDefinition;
  positionA: number;
  positionB?: number;
  structure: Structure;
  request: OutcomeRequest;
  matchUp: MatchUp;
  event?: Event;
}): boolean | { feederId: string; eligibleAfter: boolean } {
  const flippedRoundNumber = inContextMatchUp.roundNumber ?? 0;
  let directLoss: boolean | undefined;
  if (loserTargetLink?.linkCondition === FIRST_MATCHUP) {
    const before = teamLevelMatchUps(
      inContextDrawMatchUps.filter(
        (candidate) =>
          candidate.structureId === structure.structureId && (candidate.roundNumber ?? 0) < flippedRoundNumber,
      ),
    );
    const eligibleNew = getDrawPositionWinCount({ sourceMatchUps: before, drawPosition: positionA }) === 0;
    const oldLoserId = inContextMatchUp.sides?.find((side) => side.drawPosition === positionB)?.participantId;
    const { structure: target } = findStructure({ drawDefinition, structureId: loserTargetLink.target?.structureId });
    const oldLoserSeated = !!oldLoserId && !!positionAssignmentsOf(target)?.some((a) => a.participantId === oldLoserId);
    if (eligibleNew !== oldLoserSeated) {
      if (inContextMatchUp.tieMatchUps || inContextMatchUp.collectionId) return false;
      directLoss = eligibleNew;
    }
  }
  const changes = relabelledPathFeedChanges({
    existingWinnerDrawPosition: positionA,
    existingLoserDrawPosition: positionB,
    matchUpStatus: request.matchUpStatus,
    score: request.score as Score | undefined,
    inContextDrawMatchUps,
    flippedRoundNumber,
    fromIndex: true,
    drawDefinition,
    structure,
    matchUp,
    event,
  });
  if (directLoss !== undefined)
    return changes.length ? false : { feederId: inContextMatchUp.matchUpId, eligibleAfter: directLoss };
  if (changes.length !== 1) return !changes.length;
  const [{ feed, eligibleAfter }] = changes;
  return { feederId: feed.inContextMatchUp.matchUpId, eligibleAfter };
}

/**
 * The structures downstream of a matchUp, as v1's `getDownstreamStructureIds` walks them: the targets of its structure's
 * links from its round on, then every link out of each structure reached; the source structure itself is never one. The
 * links walked are returned too, so their conditions can be asked.
 */
function downstreamOf(drawDefinition: DrawDefinition, structureId: string, roundNumber: number) {
  const links = drawDefinition.links ?? [];
  const reached = new Set<string>();
  const walked = links.filter(
    (link) => link.source?.structureId === structureId && (link.source?.roundNumber ?? 0) >= roundNumber,
  );
  const queue = walked.map((link) => link.target?.structureId);
  while (queue.length) {
    const next = queue.shift();
    if (!next || next === structureId || reached.has(next)) continue;
    reached.add(next);
    for (const link of links)
      if (link.source?.structureId === next) {
        walked.push(link);
        queue.push(link.target?.structureId);
      }
  }
  return { reached, walked };
}

/**
 * A swap's relabel downstream, as v1's `swapWinnerLoser` makes it: in each structure downstream of the matchUp, the seat
 * the old winner holds takes the old loser and the reverse, each guarded on the id it writes; a structure upstream (a
 * consolation's Main) is not touched. Undefined, so the swap is v1's, where a walked link carries a condition (a
 * FIRST_MATCHUP feed v1 reconciles after the flip) or a loser link feeds this structure FROM a downstream one (an origin,
 * whose re-entries v1 exchanges by origin positions). A WINNER link back into this structure (DOUBLE_ELIMINATION's
 * Backdraw champion into the Main final) re-enters on the participant's own position here, which the path exchange covers.
 */
function swapRelabels({
  inContextDrawMatchUps,
  inContextMatchUp,
  drawDefinition,
  structureId,
  winningSide,
  feedEligibility,
}: {
  inContextMatchUp: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  structureId: string;
  winningSide: 1 | 2;
  inContextDrawMatchUps: HydratedMatchUp[];
  feedEligibility: () => ReturnType<typeof swapFeedEligibility>;
}): Pick<NonNullable<OutcomeView['targets']['swap']>, 'relabels' | 'changedFeed'> {
  const { reached, walked } = downstreamOf(drawDefinition, structureId, inContextMatchUp.roundNumber ?? 0);
  const conditioned = walked.filter((link) => link.linkCondition);
  // v1 reconciles the source structure's own FIRST_MATCHUP feeds after the flip; a condition anywhere else is v1's
  if (conditioned.some((link) => link.source?.structureId !== structureId || link.linkCondition !== FIRST_MATCHUP))
    return {};
  const eligibility = !conditioned.length || feedEligibility();
  if (!eligibility) return {};
  const origin = (drawDefinition.links ?? []).some(
    (link) =>
      link.linkType === LOSER && link.target?.structureId === structureId && reached.has(link.source?.structureId),
  );
  if (origin) {
    // Both players are out here if the old winner subsequently lost before any outgoing feed.
    // Their original places in the structure that sent them here must stay put.
    if (inContextMatchUp.matchUpType === TEAM || inContextMatchUp.collectionId) return {};
    const position = sideDrawPosition(inContextMatchUp, winningSide);
    if (!position) return {};
    const lossRound = inContextDrawMatchUps.find(
      (match) =>
        match.structureId === structureId &&
        (match.roundNumber ?? 0) > (inContextMatchUp.roundNumber ?? 0) &&
        match.drawPositions?.includes(position) &&
        (isDoubleExit(match.matchUpStatus) ||
          (match.winningSide && sideDrawPosition(match, match.winningSide === 1 ? 2 : 1) === position)),
    )?.roundNumber;
    if (!lossRound) return {};
    const feeds = walked.filter((link) => link.source?.structureId === structureId);
    if (feeds.every((link) => link.linkType === WINNER && (link.source?.roundNumber ?? 0) >= lossRound))
      return { relabels: [] };
    return {};
  }
  const winnerId = inContextMatchUp.sides?.find((side) => side.sideNumber === winningSide)?.participantId;
  const loserId = inContextMatchUp.sides?.find((side) => side.sideNumber === 3 - winningSide)?.participantId;
  const relabels: { structureId: string; drawPosition: number; participantId: string }[] = [];
  for (const structure of drawDefinition.structures ?? []) {
    if (!reached.has(structure.structureId)) continue;
    for (const assignment of positionAssignmentsOf(structure) ?? []) {
      const held = assignment.participantId;
      if (!held || (held !== winnerId && held !== loserId)) continue;
      const participantId = held === winnerId ? loserId : winnerId;
      if (participantId)
        relabels.push({ structureId: structure.structureId, drawPosition: assignment.drawPosition, participantId });
    }
  }
  return eligibility === true ? { relabels } : { changedFeed: { ...eligibility, relabels } };
}

// Two matches can feed the same loser seat when neither advances a winner.
// The claim can come directly from a double exit or through its linked BYE.
export function sharedLoserBye(
  draw: DrawContext,
  source: HydratedMatchUp | undefined,
  targets?: PositionTargetsResult,
) {
  if (!source || source.winnerMatchUpId || source.tieMatchUps || source.collectionId) return false;
  const throughBye = source.matchUpStatus === BYE;
  if (!throughBye && !isDoubleExit(source.matchUpStatus)) return false;
  const { loserMatchUp, loserTargetDrawPosition } = targets?.targetMatchUps ?? {};
  if (!loserMatchUp || !loserTargetDrawPosition || loserMatchUp.matchUpStatus !== BYE) return false;
  return draw.inContextDrawMatchUps.some((peer) => {
    if (
      peer.matchUpId === source.matchUpId ||
      peer.loserMatchUpId !== loserMatchUp.matchUpId ||
      peer.winnerMatchUpId ||
      peer.winningSide
    )
      return false;
    if (throughBye ? peer.matchUpStatus !== BYE : !isDoubleExit(peer.matchUpStatus)) return false;
    const { targetMatchUps } = positionTargets({
      ...draw,
      matchUpId: peer.matchUpId,
      inContextMatchUp: peer,
      asReferences: true,
    });
    return (
      targetMatchUps?.loserMatchUp?.structureId === loserMatchUp.structureId &&
      targetMatchUps?.loserTargetDrawPosition === loserTargetDrawPosition
    );
  });
}

/** whether a stored matchUp holds reasons and exit provenance */
function storedSideRecord(matchUpsMap: MatchUpsMap, matchUpId?: string): OutcomeView['targets']['loserMatchUpRecord'] {
  const stored = matchUpId ? matchUpsMap.drawMatchUps.find((m) => m.matchUpId === matchUpId) : undefined;
  if (!stored) return undefined;
  return {
    reasons: holdsReasons(stored),
    provenance: Object.values(stored.sideExitProvenance ?? {}).some(Boolean),
  };
}

/** Bind an empty produced reservation by its live provenance source's canonical LOSER mapping. */
function foreignProducedSeat(draw: DrawContext, relay: HydratedMatchUp): WinnerLoserSeat['foreignProducedSeat'] {
  if (relay.matchUpStatus !== BYE) return undefined;
  const [entry, ...more] = Object.values(relay.sideExitProvenance ?? {});
  if (!entry || more.length || !isDoubleExit(entry.previousMatchUpStatus)) return undefined;
  const source = draw.inContextDrawMatchUps.find((matchUp) => matchUp.matchUpId === entry.sourceMatchUpId);
  if (!source || source.winningSide || source.matchUpStatus !== entry.previousMatchUpStatus) return undefined;
  const { targetMatchUps, targetLinks } = positionTargets({ ...draw, matchUpId: source.matchUpId }) ?? {};
  const target = targetMatchUps?.loserMatchUp;
  const drawPosition = targetMatchUps?.loserTargetDrawPosition;
  if (!target || !drawPosition) return undefined;
  return {
    sourceMatchUpId: source.matchUpId,
    matchUpId: target.matchUpId,
    structureId: target.structureId,
    drawPosition,
    linkCondition: targetLinks?.loserTargetLink?.linkCondition,
  };
}

/** Original assignment identity plus canonical activity, read only for the standing-BYE candidate. */
function inactiveStandingBye(
  draw: DrawContext,
  matchUp: HydratedMatchUp,
  drawPosition: number,
  seat: OutcomeView['targets']['loserTargetSeat'],
): NonNullable<WinnerLoserSeat['seat']>['standingBye'] {
  if (!seat?.free || seat.byeFromPropagation || matchUp.matchUpStatus !== BYE || !matchUp.structureId) return undefined;
  const opponents = (matchUp.drawPositions ?? []).filter((position) => position && position !== drawPosition);
  if (opponents.length !== 1 || !opponents[0]) return undefined;
  const opponentDrawPosition = opponents[0];
  const { structure } = findStructure({ drawDefinition: draw.drawDefinition, structureId: matchUp.structureId });
  const assignments = positionAssignmentsOf(structure) ?? [];
  const requested = assignments.find((assignment) => assignment.drawPosition === drawPosition);
  // v1 deletes these fields even when falsy; withdrawBye does not, so retain only their absent-value shape.
  if (!requested || requested.participantId !== undefined || requested.qualifier !== undefined) return undefined;
  const opponent = assignments.find((assignment) => assignment.drawPosition === opponentDrawPosition);
  if (!opponent?.bye || !opponent.byeFromPropagation || opponent.participantId || opponent.qualifier) return undefined;
  if ((draw.drawDefinition.links ?? []).some((link) => link.source?.structureId === matchUp.structureId))
    return undefined;
  // The supplied index avoids hydration. This query supplies no tournament records; its dependency read is params-only.
  const { activeDrawPositions } = getStructureDrawPositionProfiles({ ...draw, structureId: matchUp.structureId });
  if (!Array.isArray(activeDrawPositions) || activeDrawPositions.includes(drawPosition)) return undefined;
  return { opponentDrawPosition };
}

/** the stored assignment a loser link feeds: free (no participant, no BYE, or no assignment stored), or what holds it */
function loserTargetSeat(
  drawDefinition: DrawDefinition,
  structureId?: string,
  drawPosition?: number,
  matchUpDrawPositions: (number | undefined)[] = [],
): OutcomeView['targets']['loserTargetSeat'] {
  if (!structureId || !drawPosition) return undefined;
  const { structure } = findStructure({ drawDefinition, structureId });
  const assignments = positionAssignmentsOf(structure) ?? [];
  // a seat the target matchUp lists with no stored assignment is free: the placement adds its assignment
  const listed = matchUpDrawPositions.includes(drawPosition);
  const assignment =
    assignments.find((a) => a.drawPosition === drawPosition) ?? (listed ? { drawPosition } : undefined);
  if (!assignment) return undefined;
  const opponents = matchUpDrawPositions.filter((position) => position && position !== drawPosition);
  return {
    free: !assignment.participantId && !assignment.bye && !assignment.qualifier,
    opponentBye: assignments.some((a) => a.bye && opponents.includes(a.drawPosition)),
    bye: !!assignment.bye,
    ...(assignment.byeFromPropagation ? { byeFromPropagation: true } : {}),
    opponentHeld: assignments.some((a) => (a.participantId || a.bye) && opponents.includes(a.drawPosition)),
    participantId: assignment.participantId,
  };
}

/**
 * BATCH 1 (A1): the position a winner takes into the matchUp across a winner link (DOUBLE_ELIMINATION's backdraw into
 * the Main final), read as v1 picks it (`directWinnerViaLink`). Read only where the winner already holds a position in
 * the target structure, outside the target matchUp, and no seat of that matchUp is unfilled: v1 then joins that
 * position to the matchUp (`assignMatchUpDrawPosition`). An unfilled seat is assigned instead, and a winner seeded in
 * the source structure is seeded again in the target: neither is read.
 */
function winnerLinkPosition(
  draw: DrawContext,
  targetData: PositionTargetsResult | undefined,
  winningDrawPosition: number | undefined,
  requireForScoring: boolean,
): number | undefined {
  const { drawDefinition } = draw;
  const link = targetData?.targetLinks?.winnerTargetLink;
  const winnerMatchUp = targetData?.targetMatchUps?.winnerMatchUp;
  const sourceStructureId = link?.source?.structureId;
  const structureId = link?.target?.structureId;
  if (!link || !winnerMatchUp || !winningDrawPosition || !sourceStructureId || !structureId) return undefined;
  if (structureId === sourceStructureId || winnerMatchUp.structureId !== structureId) return undefined;
  const { structure: source } = findStructure({ drawDefinition, structureId: sourceStructureId });
  const { structure: target } = findStructure({ drawDefinition, structureId });
  const participantId = (positionAssignmentsOf(source) ?? []).find(
    (assignment) => assignment.drawPosition === winningDrawPosition,
  )?.participantId;
  if (!participantId) return undefined;
  if (source?.seedAssignments?.some((assignment) => assignment.participantId === participantId)) return undefined;
  const assignments = positionAssignmentsOf(target) ?? [];
  const positions = winnerMatchUp.drawPositions ?? [];
  const held = assignments.find((assignment) => assignment.participantId === participantId)?.drawPosition;
  if (!held || positions.includes(held)) return undefined;
  // A numbered winner that came through the other feeder already owns
  // its position. The returning winner joins it on their own number.
  const unfilled = assignments.some((a) => {
    if (!positions.includes(a.drawPosition) || a.participantId || a.bye || a.qualifier) return false;
    return requireForScoring || !earnedPosition(draw, winnerMatchUp, a.drawPosition);
  });
  return unfilled ? undefined : held;
}

/**
 * BATCH 1 (A2): the seat a winner is assigned across a winner link (DOUBLE_ELIMINATION's Main final into its Decider),
 * read as v1 picks it (`directWinnerViaLink`): the linked side's own position when the link feeds round 1 and it is
 * unfilled, otherwise the last unfilled position of the target matchUp. Read only where the winner holds no position
 * in the target structure and carries no seeding from the source structure.
 */
function winnerLinkSeat(
  drawDefinition: DrawDefinition,
  targetData: PositionTargetsResult | undefined,
  winningDrawPosition?: number,
): WinnerLinkSeat | undefined {
  const link = targetData?.targetLinks?.winnerTargetLink;
  const winnerMatchUp = targetData?.targetMatchUps?.winnerMatchUp;
  const sourceStructureId = link?.source?.structureId;
  const structureId = link?.target?.structureId;
  if (!link || !winnerMatchUp || !winningDrawPosition || !sourceStructureId || !structureId) return undefined;
  if (structureId === sourceStructureId || winnerMatchUp.structureId !== structureId) return undefined;
  const { structure: source } = findStructure({ drawDefinition, structureId: sourceStructureId });
  const { structure: target } = findStructure({ drawDefinition, structureId });
  const participantId = (positionAssignmentsOf(source) ?? []).find(
    (assignment) => assignment.drawPosition === winningDrawPosition,
  )?.participantId;
  if (!participantId) return undefined;
  if (source?.seedAssignments?.some((assignment) => assignment.participantId === participantId)) return undefined;
  const assignments = positionAssignmentsOf(target) ?? [];
  if (assignments.some((assignment) => assignment.participantId === participantId)) return undefined;
  const positions = winnerMatchUp.drawPositions ?? [];
  const unfilled = assignments
    .filter((a) => positions.includes(a.drawPosition) && !a.participantId && !a.bye && !a.qualifier)
    .map((a) => a.drawPosition);
  const index = targetData?.targetMatchUps?.winnerMatchUpDrawPositionIndex;
  const sidePosition =
    typeof index === 'number'
      ? getSideDrawPosition({ sideNumber: index + 1, structureId, matchUp: winnerMatchUp, drawDefinition })
      : undefined;
  const drawPosition =
    link.target.roundNumber === 1 && sidePosition && unfilled.includes(sidePosition) ? sidePosition : unfilled.at(-1);
  return drawPosition ? { structureId, drawPosition, participantId, unfilled: unfilled.length } : undefined;
}

/** this matchUp's round and position, and how many matchUps its round and the next hold in its structure */
function sourcePlace(inContextDrawMatchUps: HydratedMatchUp[], inContextMatchUp?: HydratedMatchUp) {
  const inStructure = inContextDrawMatchUps.filter(
    (m) => m.structureId === inContextMatchUp?.structureId && !m.collectionId,
  );
  const round = inContextMatchUp?.roundNumber;
  return {
    structureId: inContextMatchUp?.structureId,
    roundNumber: round,
    roundPosition: inContextMatchUp?.roundPosition,
    roundMatchUpCount: round ? inStructure.filter((m) => m.roundNumber === round).length : 0,
    nextRoundMatchUpCount: round ? inStructure.filter((m) => m.roundNumber === round + 1).length : 0,
  };
}

/** the losses each side's participant holds across the draw, this matchUp and `excludeMatchUpId` left out */
function priorLosses(
  inContextDrawMatchUps: HydratedMatchUp[],
  inContextMatchUp?: HydratedMatchUp,
  excludeMatchUpId?: string,
): { 1: number; 2: number } {
  const losses = (sideNumber: number) => {
    const participantId = inContextMatchUp?.sides?.find((side) => side.sideNumber === sideNumber)?.participantId;
    if (!participantId) return 0;
    return inContextDrawMatchUps.filter(
      (m) =>
        m.matchUpId !== inContextMatchUp?.matchUpId &&
        m.matchUpId !== excludeMatchUpId &&
        !m.collectionId &&
        !!m.winningSide &&
        (m.sides ?? []).some((side) => side.participantId === participantId && side.sideNumber !== m.winningSide),
    ).length;
  };
  return { 1: losses(1), 2: losses(2) };
}

/** the wins each side's drawPosition holds in this matchUp's structure, the matchUp itself left out */
function priorWins(
  inContextDrawMatchUps: HydratedMatchUp[],
  inContextMatchUp?: HydratedMatchUp,
  beforeThisRound = false,
): { 1: number; 2: number } {
  const sourceMatchUps = teamLevelMatchUps(inContextDrawMatchUps).filter(
    (m) =>
      m.structureId === inContextMatchUp?.structureId &&
      m.matchUpId !== inContextMatchUp?.matchUpId &&
      (!beforeThisRound || (m.roundNumber ?? 0) < (inContextMatchUp?.roundNumber ?? 0)),
  );
  const wins = (sideNumber: number) => {
    const drawPosition = inContextMatchUp?.sides?.find((side) => side.sideNumber === sideNumber)?.drawPosition;
    return drawPosition ? getDrawPositionWinCount({ sourceMatchUps, drawPosition }) : 0;
  };
  return { 1: wins(1), 2: wins(2) };
}

/** a lucky draw's round with an odd number of matchUps feeds nobody forward (`checkIsPreFeedRound`) */
/** a result of its own: what a relabel's carry may not overwrite */
function hasResult(matchUp?: HydratedMatchUp): boolean {
  if (!matchUp) return false;
  return (
    !!checkScoreHasValue({ score: matchUp.score }) ||
    !!matchUp.winningSide ||
    matchUp.matchUpStatus === COMPLETED ||
    isAnyExit(matchUp.matchUpStatus)
  );
}

// Advancement marks the selected loser's assignment. The winners
// went with that player, in an order chosen at the same time.
function selectedFromRound(structure: Structure | undefined, matchUp: MatchUp, matchUpTieId?: string): boolean {
  const { roundNumber, winningSide } = matchUp;
  return (
    !matchUpTieId &&
    !!winningSide &&
    !!roundNumber &&
    !!positionAssignmentsOf(structure)?.some((assignment) =>
      assignment.extensions?.some(
        ({ name, value }) => name === 'luckyAdvancement' && isObject(value) && value.fromRoundNumber === roundNumber,
      ),
    )
  );
}

export function luckyPreFeed(drawDefinition: DrawDefinition, matchUp: MatchUp, structure?: Structure): boolean {
  const structureMatchUps = matchUpsOf(structure);
  if (!isLuckyBasedDraw(drawDefinition?.drawType) || !matchUp.roundNumber || !structureMatchUps) return false;
  return structureMatchUps.filter((m) => m.roundNumber === matchUp.roundNumber).length % 2 !== 0;
}

// a TEAM line's format is its collection's, which only the hydrated matchUp carries — see `resolveScoringFormat`
function resolveFormat(
  request: OutcomeRequest,
  matchUp: MatchUp,
  structure: Structure | undefined,
  drawDefinition: DrawDefinition,
  event: Event | undefined,
  inContextMatchUp?: HydratedMatchUp,
): string | undefined {
  return resolveScoringFormat({
    incoming: request.matchUpFormat,
    inContextMatchUp,
    drawDefinition,
    structure,
    matchUp,
    event,
  });
}

/**
 * § 2 row 4, as v1's `checkMatchUpFormatApplication` decides it (#5608, scoring engine spec § 16 decision 19): a
 * format that is not well-formed is refused; one well-formed but refused for NEW use is refused only
 * when it would change the format the matchUp plays under. A score sent back with the stored format is not a new use.
 */
function formatRecognizedFor(incoming: string | undefined, stored: string | undefined): boolean {
  if (!incoming) return true;
  if (!isWellFormedMatchUpFormat({ matchUpFormat: incoming })) return false;
  return incoming === stored || isValidMatchUpFormat({ matchUpFormat: incoming });
}

/** the format the matchUp plays under, by v1's chain: matchUp, structure, draw, event */
function appliedFormat(
  matchUp: MatchUp,
  structure: Structure | undefined,
  drawDefinition: DrawDefinition,
  event: Event | undefined,
): string | undefined {
  return matchUp.matchUpFormat ?? structure?.matchUpFormat ?? drawDefinition.matchUpFormat ?? event?.matchUpFormat;
}

/**
 * THE DRAW THE VIEW DECIDES ON (§ 3.1.1): the structural index, never a hydration. A draw the index does
 * not cover yet (TEAM) is hydrated as before; another view of the same draw in the same call reuses the first's.
 */
function drawToDecideOn(
  { tournamentRecord, drawDefinition, event, ...args }: BuildViewArgs & { drawDefinition: DrawDefinition },
  matchUpsMap: MatchUpsMap,
): { inContextDrawMatchUps?: HydratedMatchUp[]; structural: boolean } {
  if (args.inContextDrawMatchUps)
    return { inContextDrawMatchUps: args.inContextDrawMatchUps, structural: !!args.structural };
  const index = buildStructuralIndex({ tournamentRecord, drawDefinition, event, team: true });
  if (!index.unsupported) return { inContextDrawMatchUps: index.matchUps, structural: true };
  const hydrated = getAllDrawMatchUps({ tournamentRecord, inContext: true, drawDefinition, matchUpsMap, event });
  return { inContextDrawMatchUps: hydrated.matchUps, structural: false };
}

/**
 * THE FIRST_MATCHUP RESERVATION a winner's arrival makes, as v1's `propagateConsolationBye` decides it once the winner is
 * placed: the winner's target, holding two drawPositions with the arrival, no BYE among them and no result, whose loser
 * link is FIRST_MATCHUP and whose first-round feeders all hold a scored win (this call's result among them, when it is a
 * scored win), reserves its loser's seat with a BYE. A seat already a BYE needs nothing; a
 * seat holding somebody, a consolation matchUp whose other seat is held (the BYE would advance them) or that holds
 * provenance, and a stale reservation to withdraw, are not planned: `abstain`. Undefined on a draw with no such link.
 */
function firstMatchReservations({
  positionBySide,
  sourceMatchUpId,
  winnerMatchUp,
  sourceScored,
  matchUpsMap,
  draw,
}: {
  positionBySide: { 1?: number; 2?: number };
  winnerMatchUp?: HydratedMatchUp;
  sourceMatchUpId: string;
  sourceScored: boolean;
  matchUpsMap: MatchUpsMap;
  draw: DrawContext;
}): OutcomeView['targets']['reservations'] {
  const { drawDefinition, inContextDrawMatchUps, targetIndex } = draw;
  if (!(drawDefinition.links ?? []).some((link) => link.linkCondition === FIRST_MATCHUP)) return undefined;
  const none: Reservation = { kind: 'none' };
  if (!winnerMatchUp || winnerMatchUp.winningSide) return { 1: none, 2: none };
  const targetData = positionTargets({
    matchUpId: winnerMatchUp.matchUpId,
    inContextDrawMatchUps,
    drawDefinition,
    targetIndex,
  });
  const { loserMatchUp, loserTargetDrawPosition } = targetData?.targetMatchUps ?? {};
  const loserLink = targetData?.targetLinks?.loserTargetLink;
  if (loserLink?.linkCondition !== FIRST_MATCHUP || !loserMatchUp || loserTargetDrawPosition === undefined)
    return { 1: none, 2: none };
  const { structure } = findStructure({ drawDefinition, structureId: winnerMatchUp.structureId });
  const sourceAssignments = positionAssignmentsOf(structure) ?? [];
  const loserAssignments =
    getPositionAssignments({ drawDefinition, structureId: loserMatchUp.structureId }).positionAssignments ?? [];
  const seat = loserAssignments.find((assignment) => assignment.drawPosition === loserTargetDrawPosition);
  const otherHeld = (loserMatchUp.drawPositions ?? [])
    .filter((position) => position && position !== loserTargetDrawPosition)
    .some((position) => {
      const assignment = loserAssignments.find((candidate) => candidate.drawPosition === position);
      return !!assignment?.participantId || !!assignment?.bye;
    });
  const holdsProvenance = !!Object.keys(loserMatchUp.sideExitProvenance ?? {}).length;
  const structureMatchUps: MatchUp[] = getMappedStructureMatchUps({
    matchUpsMap,
    structureId: winnerMatchUp.structureId,
  });
  const firstRound = structureMatchUps.filter((matchUp) => matchUp.roundNumber === 1);

  const forSide = (sideNumber: 1 | 2): Reservation => {
    const updated = [
      ...new Set([...(winnerMatchUp.drawPositions ?? []), positionBySide[sideNumber]].filter(Boolean)),
    ] as number[];
    if (updated.length !== 2) return none;
    if (sourceAssignments.some((assignment) => assignment.bye && updated.includes(assignment.drawPosition)))
      return none;
    const won = firstRound
      .filter((feeder) => overlap(feeder.drawPositions ?? [], updated))
      .every(
        (feeder) =>
          (feeder.matchUpId === sourceMatchUpId && sourceScored) ||
          (!!feeder.winningSide && !isUnscoredOutcome({ matchUpStatus: feeder.matchUpStatus, score: feeder.score })),
      );
    if (!won) return seat?.bye && seat.byeFromPropagation ? { kind: 'abstain' } : none;
    if (seat?.bye) return none;
    if (seat?.participantId || otherHeld || holdsProvenance) return { kind: 'abstain' };
    return {
      kind: 'reserve',
      structureId: loserMatchUp.structureId,
      drawPosition: loserTargetDrawPosition,
      matchUpId: loserMatchUp.matchUpId,
      drawPositions: (loserMatchUp.drawPositions ?? []).filter(Boolean) as number[],
    };
  };
  return { 1: forSide(1), 2: forSide(2) };
}

/**
 * The participant-results tally belonging to the score writer. A line's writer is its dual's, and a container
 * selects the immediate child holding that actual target. Read in stored order, as getAllStructureMatchUps does;
 * the draw-wide hydration groups by status and cannot supply assignment reconstruction order.
 *
 * The planner supplies the written result and projected lines. Calculation and assignment writes remain shared
 * with v1; no extra hydration or second tally writer is introduced here.
 */
function tallyGroup({
  inContextDrawMatchUps,
  inContextMatchUp,
  drawDefinition,
  matchUpsMap,
  matchUp,
  args,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  inContextMatchUp?: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  args: BuildViewArgs;
  matchUp: MatchUp;
}): OutcomeView['group'] {
  const dualId = matchUp.collectionId ? inContextMatchUp?.matchUpTieId : undefined;
  const anchor = dualId ? inContextDrawMatchUps.find((candidate) => candidate.matchUpId === dualId) : inContextMatchUp;
  const written = dualId ? matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === dualId) : matchUp;
  const structureId = anchor?.containerStructureId ?? anchor?.structureId;
  if (!structureId || !anchor || !written || written.collectionId) return undefined;
  // v1's `updateTallyIfNeeded`: a LADDER's positionAssignments are its standing, never tallied by a score
  if (isLadder(drawDefinition.drawType)) return undefined;
  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return undefined;
  const roundRobin = structure.structureType === CONTAINER;
  const adHoc = isAdHoc({ structure });
  if (!roundRobin && !adHoc && !isLucky({ drawDefinition, structure })) return undefined;
  const selected = roundRobin
    ? (structuresOf(structure)?.find((child) =>
        matchUpsOf(child)?.some((candidate) => candidate.matchUpId === written.matchUpId),
      ) ?? structure)
    : structure;
  // v1 classifies the actual score writer by its stored type before resolving its target.
  const team = written.matchUpType === TEAM;
  const stored: MatchUp[] = getMappedStructureMatchUps({ matchUpsMap, structureId: selected.structureId });
  const ordered = team ? stored : [...stored, ...stored.flatMap((candidate) => candidate.tieMatchUps ?? [])];
  const byId = new Map(inContextDrawMatchUps.map((candidate) => [candidate.matchUpId, candidate]));
  const matchUps = ordered.map((candidate) => {
    const entry = byId.get(candidate.matchUpId);
    if (!team || !entry || entry.tieFormat?.scoreSource === TieScoreSourceEnum.REPORTED) return entry;
    // The group holds the positions. Its matches inherit the format
    // through the container, just as they do when queried in context.
    const { tieFormat } = resolveTieFormat({
      matchUp: candidate,
      structure,
      drawDefinition,
      event: args.event,
    });
    // A hand-scored team match needs its format to count games, even
    // when a line on a different match triggered the group tally.
    return tieFormat ? { ...entry, tieFormat } : entry;
  });
  if (matchUps.some((candidate) => !candidate)) return undefined;
  const inputs = (matchUps as HydratedMatchUp[]).filter((candidate) => !team || candidate.matchUpType === TEAM);
  // an ad hoc structure's list is its roster (`isAdHocRoster`): tallied as it stands, never rebuilt. One stored before
  // 8.0.0 is brought into shape by its first score or clear, in the same write: the shaped list goes with the tally
  const shaped = adHoc && rosterNeedsShaping({ drawDefinition, structure: selected });
  const roster = shaped ? shapedAdHocRoster({ drawDefinition, structure: selected }) : undefined;
  const positionAssignments = roster ?? positionAssignmentsOf(selected);
  if (!positionAssignments) return undefined;
  const { tournamentRecord, event, request } = args;
  const { policyDefinitions } = getPolicyDefinitions({
    policyTypes: [POLICY_TYPE_ROUND_ROBIN_TALLY],
    tournamentRecord,
    drawDefinition,
    event,
  });
  return {
    containerStructureId: structureId,
    structureId: selected.structureId,
    matchUps: inputs,
    positionAssignments,
    matchUpFormat: team
      ? DUAL_TALLY_FORMAT
      : (request.matchUpFormat ??
        written.matchUpFormat ??
        structure.matchUpFormat ??
        drawDefinition.matchUpFormat ??
        event?.matchUpFormat),
    policyDefinitions,
    ...(adHoc ? { adHoc: true } : {}),
    ...(roster ? { roster } : {}),
  };
}

/** Keep the scheduling module's complete refusal before any outcome writes. */
function scheduleRefusal({
  tournamentRecord,
  drawDefinition,
  request,
}: Pick<BuildViewArgs, 'tournamentRecord' | 'drawDefinition' | 'request'>): OutcomeView['scheduleRefusal'] {
  const schedule = request.carries?.schedule;
  if (!schedule || !drawDefinition || !tournamentRecord || !request.matchUpId) return undefined;
  const check: Record<string, unknown> = addMatchUpScheduleItems({
    validateOnly: true,
    matchUpId: request.matchUpId,
    tournamentRecord,
    drawDefinition,
    schedule,
  });
  if (!check.error) return undefined;
  const { error, info, context, stack: _stack, ...extra } = check;
  return {
    error: error as ErrorType,
    ...(info ? { info: info as string } : {}),
    ...(context ? { context: context as Record<string, unknown> } : {}),
    ...(Object.keys(extra).length ? { extra } : {}),
  };
}

/** § 2 row 24: v1's `missingDrawPositionsRefusal`, asked with the call's values as `setMatchUpState` passes them */
function missingDrawPositions({
  activeDownstream,
  request,
  ...rest
}: {
  inContextMatchUp?: HydratedMatchUp;
  tournamentRecord?: BuildViewArgs['tournamentRecord'];
  drawDefinition: DrawDefinition;
  request: OutcomeRequest;
  activeDownstream: boolean;
  structure?: Structure;
  matchUp: MatchUp;
  event?: Event;
}): boolean {
  const params = {
    ...rest,
    allowChangePropagation: request.flags.allowChangePropagation,
    propagateExitStatus: request.flags.propagateExitStatus,
    matchUpStatus: request.matchUpStatus,
    matchUpFormat: request.matchUpFormat,
    winningSide: request.winningSide,
    matchUpId: request.matchUpId as string,
    score: request.score,
  } as MissingDrawPositionsParams;
  return !!missingDrawPositionsRefusal({ params, activeDownstream });
}

function qualifyingTarget(structure?: Structure, match?: HydratedMatchUp, link?: DrawLink) {
  if (structure?.stage !== QUALIFYING || match?.finishingRound !== 1) return;
  const target = link?.target;
  if (target?.feedProfile !== DRAW) return { unlinked: true };
  if (!target.structureId || !target.roundNumber) return;
  return { round: { structureId: target.structureId, roundNumber: target.roundNumber } };
}

/**
 * The matchUp's targets, and whether anything is played on beyond them. Another winner takes the old result back
 * first, as a clear does, and nobody entered an award which only its exit made.
 */
function downstreamTargets(
  { request, clearingDirection }: BuildViewArgs,
  { matchUpStatus, winningSide, tieMatchUps }: MatchUp,
  walked: Parameters<typeof getTargetsDownstream>[0],
  keepCalledOffLines: boolean,
) {
  const call = { ...walked, releasesUnassignedLines: !keepCalledOffLines && !isDoubleExit(request.matchUpStatus) };
  const asked = getTargetsDownstream({ ...call, clearing: clearingDirection || isClearOutcome(request) });
  const own = walked.matchUpId === request.matchUpId;
  const decided = own && !!winningSide && !!request.winningSide;
  // a team's exit entered again, saying whether it is carried
  const repeats =
    !!tieMatchUps &&
    matchUpStatus === request.matchUpStatus &&
    isExit(matchUpStatus) &&
    typeof request.flags.propagateExitStatus === 'boolean';
  const replaces = decided && (winningSide !== request.winningSide || repeats);
  const asClear = () => getTargetsDownstream({ ...call, clearing: true });
  const active = replaces && asked.activeDownstream ? asClear() : asked;
  // The clear walk skips derived awards. Reuse it for a replacement,
  // or ask it only when a refusal actually needs the entered match.
  return {
    ...asked,
    activeDownstream: active.activeDownstream,
    blockingResult: active.activeDownstream ? () => active.blockingMatchUpId ?? asClear().blockingMatchUpId : undefined,
  };
}

// Only the submitted match checks positions. A carry may arrive in a structure still being filled.
function positionRequirement(submitted: boolean, check: Parameters<typeof positionsReadyForResult>[0]) {
  return submitted && !positionsReadyForResult(check) ? { positionsIncomplete: true } : undefined;
}

function submittedScoreWinner(request: OutcomeRequest, incomingFormat?: string) {
  return request.score && incomingFormat
    ? analyzeMatchUp({
        matchUp: { score: request.score, matchUpFormat: incomingFormat },
        matchUpFormat: incomingFormat,
      }).calculatedWinningSide
    : undefined;
}

export function buildOutcomeView(
  args: BuildViewArgs,
  { submitted = false, keepCalledOffLines = false } = {},
): OutcomeView {
  const { tournamentRecord, drawDefinition, event, request, policyDefinitions } = args;
  const empty: OutcomeView = {
    hasDrawDefinition: !!drawDefinition,
    // before the matchUp is found only well-formedness is asked: v1 refuses a matchUp not found before a new use
    formatRecognized: !request.matchUpFormat || isWellFormedMatchUpFormat({ matchUpFormat: request.matchUpFormat }),
    drawType: drawDefinition?.drawType,
    found: false,
    isTeam: false,
    existing: {
      validWinningScore: false,
      scoreHasValue: false,
      scoredTime: false,
      carriedExit: false,
      hasSideExitProvenance: false,
    },
    propagatedExitStands: false,
    activeDownstream: false,
    participants: { required: false, count: 0, exitAwardable: false, requireForScoring: true },
    draw: {
      isAdHoc: false,
      teamRoundRobin: false,
      includesBye: false,
      timedTie: false,
      tallied: false,
      storesEdges: true,
    },
    targets: {
      luckyPreFeed: false,
      sideParticipantIds: {},
      sideDrawPositions: {},
      priorWins: { 1: 0, 2: 0 },
      priorWinsBefore: { 1: 0, 2: 0 },
      priorLosses: { 1: 0, 2: 0 },
      loserMatchUpHasResult: false,
      loserMatchUpCarriesExit: false,
      loserMatchUpCarriedStatuses: [],
      loserMatchUpCarriesSourceExit: false,
      loserMatchUpCarryHeld: false,
      loserMatchUpDecidedForArrival: false,
      source: { roundMatchUpCount: 0, nextRoundMatchUpCount: 0 },
    },
  };
  if (!drawDefinition || !request.matchUpId) return empty;

  const matchUpsMap = args.matchUpsMap ?? getMatchUpsMap({ drawDefinition });
  const { inContextDrawMatchUps: base, structural } = drawToDecideOn({ ...args, drawDefinition }, matchUpsMap);
  const { inContextDrawMatchUps, storesEdges, storedView, derived, goesTo } = decisionIndex(
    drawDefinition,
    matchUpsMap,
    base,
  );
  const matchUp = matchUpsMap.drawMatchUps.find((m) => m.matchUpId === request.matchUpId);
  const inContextMatchUp = inContextDrawMatchUps?.find((m) => m.matchUpId === request.matchUpId);
  if (!matchUp || !inContextDrawMatchUps) return empty;
  const targetIndex = buildTargetIndex(inContextDrawMatchUps);
  const draw: DrawContext = { inContextDrawMatchUps, drawDefinition, targetIndex };

  const { structure, containingStructure } = findStructure({
    drawDefinition,
    structureId: inContextMatchUp?.structureId,
  });
  const isTeam = isMatchUpEventType(TEAM)(matchUp.matchUpType);
  const matchUpTieId = inContextMatchUp?.matchUpTieId;
  // the STORED result is judged under the STORED format; what the call would decide, under the
  // format the call would apply (row 9's second and third conditions resolve differently)
  const storedFormat = resolveFormat(
    { flags: request.flags },
    matchUp,
    structure,
    drawDefinition,
    event,
    inContextMatchUp,
  );
  const incomingFormat = resolveFormat(request, matchUp, structure, drawDefinition, event, inContextMatchUp);

  const validWinningScore =
    matchUp.matchUpStatus === COMPLETED &&
    !!matchUp.winningSide &&
    !!analyzeMatchUp({ matchUp, matchUpFormat: storedFormat }).validMatchUpOutcome;
  const impliedWinningSide = submittedScoreWinner(request, incomingFormat);

  // a malformed round link, the matchUp's own or downstream, is an error in v1: § 2 row 21
  const appliedPolicies =
    getAppliedPolicies({
      policyTypes: [POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING],
      tournamentRecord,
      drawDefinition,
      event,
    })?.appliedPolicies ?? {};
  if (isObject(policyDefinitions)) Object.assign(appliedPolicies, policyDefinitions);
  const requireForScoring = appliedPolicies?.[POLICY_TYPE_SCORING]?.requireParticipantsForScoring !== false;

  const selectionMade = selectedFromRound(structure, matchUp, matchUpTieId);
  const targets = downstreamTargets(
    args,
    matchUp,
    {
      matchUpId: matchUpTieId || request.matchUpId,
      // A correction can withdraw its winner privately before putting the
      // same winner back. Only the submitted change can displace them.
      advancesBySelection: submitted && matchUp.winningSide !== request.winningSide && selectionMade,
      inContextDrawMatchUps,
      requireForScoring,
      drawDefinition,
    },
    keepCalledOffLines,
  );
  const targetData = targets.targetData;
  const preFeed = luckyPreFeed(drawDefinition, matchUp, structure);
  const qualifying = qualifyingTarget(structure, inContextMatchUp, targetData?.targetLinks?.winnerTargetLink);
  const drawView = {
    activeDownstream: targets.activeDownstream,
    inContextDrawMatchUps,
    inContextMatchUp,
    matchUpTieId,
    matchUpsMap: storedView,
    targetData,
    structure,
    matchUp,
    drawDefinition,
  };
  // and a malformed link anywhere in the draw, which the cascade could otherwise meet only after it had written
  const malformed = targets.error ? targets : getMalformedRoundLink(drawDefinition);
  const invalid = malformed?.error ? malformed : derived;
  const unreadableLink = invalid?.error
    ? { error: invalid.error, info: invalid.info, context: invalid.context }
    : goesTo &&
      unreadableFeed(matchUpTieId ?? request.matchUpId, drawDefinition, targetIndex, matchUpsMap.drawMatchUps, goesTo);
  const propagatedExitStands = !unreadableLink && !!hasPropagatedExitDownstream(drawView);
  const activeDownstream = !!targets.activeDownstream;

  const assignedDrawPositions = inContextMatchUp?.drawPositions?.filter(Boolean);
  const count = inContextMatchUp?.sides?.map((side) => side.participantId).filter(Boolean).length ?? 0;
  const allAssignments =
    getPositionAssignments({ structureId: structure?.structureId, drawDefinition }).positionAssignments ?? [];
  // the same participants clause v1 asks (`checkParticipants`): a TEAM dual is read against the assignments too
  const required =
    count === 2 ||
    (!!matchUp.collectionId && isAdHoc({ structure }) && count >= 1) ||
    assignedSeatsHeld({ assignedDrawPositions, positionAssignments: allAssignments, matchUp });

  const feed = feedEligibilityChange({
    inContextDrawMatchUps,
    drawDefinition,
    matchUpStatus: request.matchUpStatus,
    winningSide: request.winningSide,
    structure,
    matchUp,
    score: request.score,
  });

  const repeat = repeatedCarry(request, matchUp, inContextDrawMatchUps, drawDefinition, isTeam);
  // The same earned-result proof protects a switch in carry policy.
  const kind = request.flags.propagatingExit
    ? undefined
    : correctionKindChange({
        repeat,
        propagateRetirementAsExit: request.flags.propagateRetirementAsExit,
        propagateExitStatus: request.flags.propagateExitStatus,
        loserTargetLink: targetData?.targetLinks?.loserTargetLink,
        matchUpStatus: request.matchUpStatus,
        winningSide: request.winningSide,
        inContextDrawMatchUps,
        inContextMatchUp,
        drawDefinition,
        matchUp,
      });

  const { line, lineFeed } = lineViewOf({
    inContextDrawMatchUps,
    drawDefinition,
    matchUpTieId,
    matchUpsMap,
    structure,
    request,
    matchUp,
    event,
  });

  const { releasedExit, dualProjection } = teamResults(
    request,
    inContextMatchUp,
    { drawDefinition, matchUpsMap, structure, event },
    submitted,
    requireForScoring,
    isTeam ? (matchUp as HydratedMatchUp) : undefined,
  );

  return {
    ...empty,
    drawDefinition,
    retainedReceiptKey: (entry, side) => {
      const stored = matchUpsMap.mappedMatchUps[entry.structureId]?.matchUps?.find(
        (m) => m.matchUpId === entry.matchUpId,
      );
      const key = stored && currentReceiptKey(stored, entry, drawDefinition, side);
      return key?.startsWith('["') ? key : undefined;
    },
    inContextDrawMatchUps,
    structural,
    formatRecognized: formatRecognizedFor(
      request.matchUpFormat,
      appliedFormat(matchUp, structure, drawDefinition, event),
    ),
    found: true,
    isTeam,
    ...(args.teamsAsPlayers && { teamsAsPlayers: true as const }),
    ...dualCallFields({
      request,
      matchUp,
      matchUpTieId,
      isTeam,
      inContextMatchUp,
      matchUpsMap,
      drawDefinition,
      structure,
      event,
    }),
    matchUpTieId,
    isDeciderMatchUp: isDeciderStructure({ drawDefinition, structureId: structure?.structureId }),
    existing: {
      matchUpStatus: matchUp.matchUpStatus,
      matchUpStatusCode: matchUp.matchUpStatusCode,
      sideStatusCodes: matchUp.sideStatusCodes,
      winningSide: matchUp.winningSide,
      score: matchUp.score,
      scoreHasValue: !!checkScoreHasValue({ score: matchUp.score }),
      scoredTime: !!matchUp.schedule?.scoredTime,
      roundPosition: matchUp.roundPosition,
      collectionId: matchUp.collectionId,
      matchUpFormat: storedFormat,
      ownMatchUpFormat: matchUp.matchUpFormat,
      validWinningScore: !LIVE_OR_UNSET.has(matchUp.matchUpStatus) && validWinningScore,
      carriedExit: isPropagatedExit({ matchUp }) && !isRecordedHere(matchUp),
      hasSideExitProvenance: Object.values(matchUp.sideExitProvenance ?? {}).some(Boolean),
    },
    impliedWinningSide,
    blockingResult: targets.blockingResult,
    ...onwardDependencies(line, propagatedExitStands, activeDownstream, targets.blockingMatchUpId, isTeam, request),
    ...(unreadableLink ? { unreadableLink } : {}),
    resultOppositeABye: resultOppositeABye({
      dualMatchUp: matchUpTieId
        ? inContextDrawMatchUps?.find((candidate) => candidate.matchUpId === matchUpTieId)
        : undefined,
      matchUpStatus: request.matchUpStatus,
      winningSide: request.winningSide,
      score: request.score,
      inContextMatchUp,
    }),
    participants: {
      required: !!required,
      count,
      ...pendingAward(draw, request, count, requireForScoring, {
        matchUp,
        inContextMatchUp,
        positionAssignments: allAssignments,
        winningSide: request.winningSide,
      }),
      requireForScoring,
      ...positionRequirement(submitted, {
        structure: containingStructure ?? structure,
        scoring: policyDefinitions?.scoring,
        inherited: appliedPolicies.scoring,
      }),
    },
    feedEligibilityBlockedBy: feed?.sourceRoundMatchUpId ?? lineFeed?.sourceRoundMatchUpId,
    correctionKindBlockedBy: kind?.blockingMatchUpId,
    repeatedCarry: plannedCarry(repeat, targetData, isTeam),
    reopenedTally: (target) => {
      const structure = drawDefinition.structures?.find((s) => s.structureId === target.structureId);
      const context = { drawDefinition, matchUpsMap, structure, event };
      const { scoreReported, sides, tieFormat } = dualRewrite({ ...context, dualMatchUp: target });
      if (scoreReported || target.disableAutoCalc || target._disableAutoCalc) return;
      const tally = projectTeamOutcome({ ...context, matchUp: target }, {});
      if (!tally.score?.sets?.length || (tally.missingTeams && tally.projectedWinningSide)) return;
      return { score: tally.score, sides, tieFormat, winningSide: tally.projectedWinningSide };
    },
    swapMeetsActivePosition: swapMeetsActivePosition({
      loserTargetLink: targetData?.targetLinks?.loserTargetLink,
      loserMatchUp: targetData?.targetMatchUps?.loserMatchUp,
      inContextDrawMatchUps,
      inContextMatchUp,
      drawDefinition,
      structure,
      matchUp,
      request,
      event,
    }),
    scheduleRefusal: scheduleRefusal({ tournamentRecord, drawDefinition, request }),
    // § 2 row 24: v1's own rule (`missingDrawPositionsRefusal`), asked of the call as v1 asks it
    missingDrawPositions: missingDrawPositions({
      tournamentRecord,
      inContextMatchUp,
      activeDownstream,
      drawDefinition,
      structure,
      matchUp,
      request,
      event,
    }),
    // § 2 row 24's removal clause, read where `removeDirectedParticipants` reads it: the targets' copy of the matchUp
    // (the dual's for a line), whose `drawPositions` are undefined until a feeder decides
    removalMissingDrawPositions: removalMissingDrawPositions({ structure, targetData }),
    // § 2 row 31: v1's own rule (`heldSeatRefusal`), asked of the call as v1 asks it
    heldSeat: heldSeatRefusal({
      params: {
        propagateRetirementAsExit: request.flags.propagateRetirementAsExit,
        allowChangePropagation: request.flags.allowChangePropagation,
        propagateExitStatus: request.flags.propagateExitStatus,
        matchUpStatus: request.matchUpStatus,
        winningSide: dualProjection ? dualProjection.projectedWinningSide : request.winningSide,
        projectedWinningSide: line?.projectedWinningSide,
        autoCalcDisabled: line?.autoCalcDisabled,
        inContextDrawMatchUps,
        tournamentRecord,
        inContextMatchUp,
        drawDefinition,
        targetData,
        structure,
        matchUp,
        event,
      },
      activeDownstream,
    }),
    declaredWinnerPlayedOn:
      line &&
      !line.dualLineDecided &&
      declaredWinnerPlayedOn(
        line.dualWinningSide,
        line.projectedWinningSide,
        activeDownstream,
        targetData,
        drawDefinition,
        inContextDrawMatchUps,
      ),
    line,
    dualProjection,
    releasedExit,
    newExitScore: scoreOnChangedExit(request, inContextMatchUp, { drawDefinition, matchUpsMap, structure, event }),
    targets: {
      winnerMatchUpId: targetData?.targetMatchUps?.winnerMatchUp?.matchUpId,
      loserMatchUpId: targetData?.targetMatchUps?.loserMatchUp?.matchUpId,
      luckyPreFeed: preFeed,
      selectionMade,
      sharedLoserBye: preFeed && !isTeam && !matchUpTieId && sharedLoserBye(draw, inContextMatchUp, targetData),
      sideParticipantIds: {
        1: inContextMatchUp?.sides?.find((side) => side.sideNumber === 1)?.participantId,
        2: inContextMatchUp?.sides?.find((side) => side.sideNumber === 2)?.participantId,
      },
      sideDrawPositions: {
        1: inContextMatchUp?.sides?.find((side) => side.sideNumber === 1)?.drawPosition,
        2: inContextMatchUp?.sides?.find((side) => side.sideNumber === 2)?.drawPosition,
      },
      // a winner link out of the structure, with or without a winner matchUp (a qualifying final places its winner by
      // position in the main structure): a final whose winner goes nowhere has none
      winnerLink: !!targetData?.targetLinks?.winnerTargetLink,
      qualifierRound: qualifying?.round,
      directLoserSeat:
        carriesOn(request, targetData) || isDoubleExit(request.matchUpStatus)
          ? directLoserSeat(
              inContextMatchUp,
              targetData?.targetMatchUps?.loserMatchUp,
              targetData?.targetLinks?.loserTargetLink,
              targetData?.targetMatchUps?.loserTargetDrawPosition,
              true,
            )
          : undefined,
      loserLink: targetData?.targetLinks?.loserTargetLink
        ? {
            linkCondition: targetData.targetLinks.loserTargetLink.linkCondition,
            targetRoundNumber: targetData.targetLinks.loserTargetLink.target?.roundNumber,
          }
        : undefined,
      byeTarget: !!targetData?.targetMatchUps?.byeMatchUp,
      loserMatchUpRoundNumber: targetData?.targetMatchUps?.loserMatchUp?.roundNumber,
      loserStructureId: targetData?.targetMatchUps?.loserMatchUp?.structureId,
      loserTargetDrawPosition: targetData?.targetMatchUps?.loserTargetDrawPosition,
      loserTargetSeat: loserTargetSeat(
        drawDefinition,
        targetData?.targetMatchUps?.loserMatchUp?.structureId,
        targetData?.targetMatchUps?.loserTargetDrawPosition,
        targetData?.targetMatchUps?.loserMatchUp?.drawPositions,
      ),
      loserThroughBye: throughBye(
        targetData?.targetMatchUps?.loserMatchUp,
        targetData?.targetMatchUps?.loserTargetDrawPosition,
        draw,
      ),
      loserByePassage: loserByePassage(request, drawDefinition, targetData, draw),
      loserByeTraversal: loserByeTraversal(drawDefinition, targetData, draw),
      winnerLoserSeat: winnerLoserSeat(draw, request, targetData?.targetMatchUps?.winnerMatchUp?.matchUpId),
      waitingLoserSeat: waitingLoserSeat(draw, request, targetData?.targetMatchUps?.winnerMatchUp),
      unwindLoserSeats: unwindLoserSeats(draw, request, matchUp),
      byeLevels: byeLevels(draw, matchUpsMap, request, targetData),
      byeWalk: byeWalk(draw, request, targetData),
      landingWalk: landingWalk(draw, request, targetData),
      onwardLoserSeat: onwardLoserSeat(draw, matchUpsMap, request, targetData),
      convergedLoserSeat: convergedLoserSeat(draw, matchUpsMap, request, targetData),
      carryLevels: carriesOn(request, targetData)
        ? carryLevels(draw, matchUpsMap, carryLanding(drawDefinition, targetData, draw))
        : waitingAwardLevels(isTeam, request, draw, matchUpsMap, targetData),
      seededParticipantIds: (structure?.seedAssignments ?? []).flatMap(({ participantId }) =>
        participantId ? [participantId] : [],
      ),
      loserMatchUpStatus: targetData?.targetMatchUps?.loserMatchUp?.matchUpStatus,
      loserMatchUpHasResult: hasResult(targetData?.targetMatchUps?.loserMatchUp),
      loserMatchUpRecord: storedSideRecord(matchUpsMap, targetData?.targetMatchUps?.loserMatchUp?.matchUpId),
      swap: swapPath({
        loserTargetLink: targetData?.targetLinks?.loserTargetLink,
        inContextDrawMatchUps,
        inContextMatchUp,
        drawDefinition,
        matchUpsMap,
        structure,
        matchUp,
        request,
        event,
      }),
      winner: winnerTarget(targetData?.targetMatchUps?.winnerMatchUp, request.matchUpId, draw),
      winnerLinkPositions: {
        1: winnerLinkPosition(draw, targetData, sideDrawPosition(inContextMatchUp, 1), requireForScoring),
        2: winnerLinkPosition(draw, targetData, sideDrawPosition(inContextMatchUp, 2), requireForScoring),
      },
      winnerLinkSeats: {
        1: winnerLinkSeat(drawDefinition, targetData, sideDrawPosition(inContextMatchUp, 1)),
        2: winnerLinkSeat(drawDefinition, targetData, sideDrawPosition(inContextMatchUp, 2)),
      },
      winnerThroughBye: {
        1: throughBye(targetData?.targetMatchUps?.winnerMatchUp, sideDrawPosition(inContextMatchUp, 1), draw),
        2: throughBye(targetData?.targetMatchUps?.winnerMatchUp, sideDrawPosition(inContextMatchUp, 2), draw),
      },
      reservations: firstMatchReservations({
        winnerMatchUp: targetData?.targetMatchUps?.winnerMatchUp,
        positionBySide: {
          1: inContextMatchUp?.sides?.find((side) => side.sideNumber === 1)?.drawPosition,
          2: inContextMatchUp?.sides?.find((side) => side.sideNumber === 2)?.drawPosition,
        },
        sourceMatchUpId: request.matchUpId,
        sourceScored:
          !!request.winningSide && !isUnscoredOutcome({ matchUpStatus: request.matchUpStatus, score: request.score }),
        matchUpsMap,
        draw,
      }),
      source: sourcePlace(inContextDrawMatchUps, inContextMatchUp),
      loserMatchUpCarriesExit: carriesExit(targetData?.targetMatchUps?.loserMatchUp, draw),
      loserMatchUpCarriedStatuses: standingExits(targetData?.targetMatchUps?.loserMatchUp, request.matchUpId, draw),
      loserMatchUpCarriesSourceExit: carriesExitFrom(targetData?.targetMatchUps?.loserMatchUp, request.matchUpId),
      loserMatchUpCarryHeld: carryHeld(
        targetData?.targetMatchUps?.loserMatchUp,
        targetData?.targetMatchUps?.loserTargetDrawPosition,
        request.matchUpId,
        draw,
      ),
      loserMatchUpDecidedForArrival: decidedForArrival({
        matchUp: targetData?.targetMatchUps?.loserMatchUp,
        inContextDrawMatchUps,
        drawDefinition,
      }),
      loserMatchUpDrawPositions: (targetData?.targetMatchUps?.loserMatchUp?.drawPositions ?? []).filter(
        (position): position is number => typeof position === 'number',
      ),
      priorWins: priorWins(inContextDrawMatchUps, inContextMatchUp),
      priorWinsBefore: priorWins(inContextDrawMatchUps, inContextMatchUp, true),
      priorLosses: priorLosses(
        inContextDrawMatchUps,
        inContextMatchUp,
        targetData?.targetMatchUps?.winnerMatchUp?.matchUpId,
      ),
    },
    group: tallyGroup({ inContextDrawMatchUps, inContextMatchUp, drawDefinition, matchUpsMap, matchUp, args }),
    draw: {
      // v1's `updateTallyIfNeeded`, on the structure it reads: the container a round-robin group sits in
      tallied:
        !isLadder(drawDefinition?.drawType) &&
        (!!inContextMatchUp?.containerStructureId ||
          !!isAdHoc({ structure }) ||
          !!isLucky({ drawDefinition, structure })),
      luckyBased: isLuckyBasedDraw(drawDefinition?.drawType),
      // v1 propagates a BYE into a first-match feed a loser can no longer reach (`propagateUnfillableLoserBye`), set
      // going by a winner filling the round that feeds it
      storesEdges,
      isAdHoc: !!isAdHoc({ structure }),
      perMatchUpCompetition:
        getCompetitionPolicy({ tournamentRecord, drawDefinition, event }).competitionPolicy?.processingGranularity ===
        'PER_MATCHUP',
      propagatesByeOnDoubleExit: propagatesByeOnDoubleExit(appliedPolicies),
      autoPlacesQualifiers: !!appliedPolicies?.[POLICY_TYPE_PROGRESSION]?.autoPlaceQualifiers,
      autoRemovesQualifiers: !!appliedPolicies?.[POLICY_TYPE_PROGRESSION]?.autoRemoveQualifiers,
      autoReplacesQualifiers: !!appliedPolicies?.[POLICY_TYPE_PROGRESSION]?.autoReplaceQualifiers,
      unlinkedQualifierRemoval:
        !!qualifying?.unlinked &&
        !!matchUp.winningSide &&
        !!appliedPolicies?.[POLICY_TYPE_PROGRESSION]?.autoRemoveQualifiers,
      incompleteAssignmentCodes: appliedPolicies?.[POLICY_TYPE_SCORING]?.processCodes?.incompleteAssignmentsOnDefault,
      teamRoundRobin: !!(matchUp.tieMatchUps && !matchUp.roundPosition && inContextMatchUp?.containerStructureId),
      includesBye: !!matchUp.drawPositions?.some((position) =>
        allAssignments.some((assignment) => assignment.bye && assignment.drawPosition === position),
      ),
      rotatingPartners: isRotatingPartnerDraw(drawDefinition, event),
      winRatio: structure?.finishingPosition === WIN_RATIO,
      standsAlone: !drawDefinition.links?.length && drawDefinition.structures?.length === 1,
      timedTie: !!(inContextMatchUp?.collectionId && lastSetFormatIsTimed({ ...inContextMatchUp })),
    },
  };
}

/** a line of a dual: what the dual projects once this line is written, and the row 12 question its tally asks */
function lineViewOf({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpTieId,
  matchUpsMap,
  structure,
  request,
  matchUp,
  event,
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpTieId?: string;
  matchUpsMap?: MatchUpsMap;
  structure?: Structure;
  request: OutcomeRequest;
  matchUp: MatchUp;
  event?: Event;
}) {
  let line: OutcomeView['line'];
  let lineFeed: ReturnType<typeof lineFeedEligibilityChange>;
  if (matchUpTieId) {
    // the dual from the call's one hydration, not a second in-context read (§ 3.6): the projection works on a copy
    const dualMatchUp = inContextDrawMatchUps?.find((candidate) => candidate.matchUpId === matchUpTieId);
    if (dualMatchUp) {
      const tieFormat = resolveTieFormat({ matchUp: dualMatchUp, drawDefinition, structure, event })?.tieFormat;
      // a reported score is the team match's own: its lines do not change it, as with automatic scoring off
      const scoreSource = resolveTieScoreSource({ matchUp: dualMatchUp, drawDefinition, structure, event });
      const autoCalcDisabled =
        !!(dualMatchUp.disableAutoCalc ?? dualMatchUp._disableAutoCalc) || scoreSource === TieScoreSourceEnum.REPORTED;
      // Only a line left unplayed discards its sets. With a winner the
      // line is completed and its games count, including on a replacement.
      // A held team decision reads the submitted line for its receipt.
      const discardSet =
        !autoCalcDisabled &&
        request.matchUpStatus === NOT_PLAYED &&
        !request.winningSide &&
        request.score?.sets?.length &&
        !teamDecisionStands(dualMatchUp.matchUpStatus);
      const { projectedWinningSide, projectedScore, projectedTieMatchUps, projectsByeWinner } =
        getProjectedDualWinningSide({
          matchUpStatus: request.matchUpStatus,
          winningSide: request.winningSide,
          score: discardSet ? undefined : request.score,
          drawDefinition,
          dualMatchUp,
          matchUpsMap,
          tieFormat,
          structure,
          matchUp,
          event,
        });
      // v1's own read (`resolveTieMatchUpContext`): a dual decided by its own exit or call keeps its winner while its
      // lines project none, and that winner is the projected one (class 4)
      const { keepsDecision: keepsDualDecision, lineDecided: dualLineDecided } = dualKeepsOwnDecision({
        projectedWinningSide,
        autoCalcDisabled,
        drawDefinition,
        dualMatchUp,
        matchUpsMap,
        tieFormat,
        structure,
        event,
      });
      // A held team decision also keeps the loser's feed eligibility unchanged.
      const exitStands = !autoCalcDisabled && teamDecisionStands(dualMatchUp.matchUpStatus);
      if (!exitStands)
        lineFeed = lineFeedEligibilityChange({
          inContextDrawMatchUps,
          projectedWinningSide,
          autoCalcDisabled,
          projectedScore,
          drawDefinition,
          dualMatchUp,
          structure,
        });
      line = {
        projectsByeWinner: !autoCalcDisabled && projectsByeWinner,
        winnerSeatEmpty: lineWinnerSeatEmpty({ dualMatchUp, winningSide: request.winningSide }),
        missesTeam: lineMissesTeam(dualMatchUp),
        teamsSeated: teamsSeated(dualMatchUp),
        withoutTeams: [1, 2].every((winningSide) => lineWinnerSeatEmpty({ dualMatchUp, winningSide })),
        projectedWinningSide: exitStands || keepsDualDecision ? dualMatchUp.winningSide : projectedWinningSide,
        dualMatchUpId: matchUpTieId,
        dualMatchUpStatus: dualMatchUp.matchUpStatus,
        dualWinningSide: dualMatchUp.winningSide,
        teamDecisionStands: exitStands,
        scoreAtExit: exitStands
          ? (tieMatchUps) =>
              projectTeamOutcome(
                {
                  matchUp: { ...dualMatchUp, tieMatchUps },
                  drawDefinition,
                  structure,
                  event,
                  matchUpsMap,
                },
                {},
              ).score
          : undefined,
        keepsDualDecision: exitStands || keepsDualDecision,
        dualLineDecided: !exitStands && dualLineDecided,
        projectedScore,
        projectedTieMatchUps,
        projectedStatus: projectedDualStatus({
          dualMatchUp,
          projectedWinningSide,
          projectedScore,
          projectedTieMatchUps,
          structure,
        }),
        autoCalcDisabled,
        talliedByScore:
          !!tieFormat?.winCriteria?.aggregateValue ||
          !!tieFormat?.collectionDefinitions?.some(
            (collection: { scoreValue?: number; setValue?: number }) => collection.scoreValue || collection.setValue,
          ),
        dualRewrite: lineDualRewrite(
          { dualMatchUp, matchUpsMap, drawDefinition, structure, event },
          request,
          projectedWinningSide,
        ),
      };
    }
  }
  return { line, lineFeed };
}

// A line under a held decision moves neither team. Only the team call has onward dependencies.
function onwardDependencies(
  line: OutcomeView['line'],
  propagatedExitStands: boolean,
  activeDownstream: boolean,
  blockingMatchUpId: string | undefined,
  isTeam: boolean,
  request: OutcomeRequest,
) {
  if (line?.teamDecisionStands) return { propagatedExitStands: false, activeDownstream: false };
  return {
    propagatedExitStands,
    activeDownstream,
    clearBlockedBy: resultBlockingClear(blockingMatchUpId, isTeam, request.flags.enableAutoCalc),
  };
}

// An exit that replaces a different team decision starts with the standing
// lines. A walkover or cancellation has its own blank-score rules.
function scoreOnChangedExit(
  request: OutcomeRequest,
  matchUp: HydratedMatchUp | undefined,
  context: Omit<Parameters<typeof dualRewrite>[0], 'dualMatchUp'>,
) {
  const status = request.matchUpStatus;
  if (!matchUp?.tieMatchUps || request.score || request.flags.disableAutoCalc || status === matchUp.matchUpStatus)
    return;
  if (status !== DEFAULTED && status !== RETIRED && status !== DOUBLE_DEFAULT && status !== ABANDONED) return;
  return tallyAfterTeamClear({ ...context, matchUp })?.score;
}

// A scored line entered by hand may lack the names automatic scoring
// requires. Leave the existing handling of such switches alone.
function canRestoreLines(dual: HydratedMatchUp, structure?: Structure): boolean {
  return !dual.tieMatchUps?.some((line) => {
    if (!line.winningSide || unplayedLine(line)) return false;
    const named = line.sides?.filter((side) => side.participantId).length ?? 0;
    return !named || (named === 1 && !isAdHoc({ structure }) && !isExit(line.matchUpStatus));
  });
}

// Only the submitted clear substitutes the result earned on the lines.
// A temporary clear inside a correction must remain a bare clear.
function teamResults(
  request: OutcomeRequest,
  inContextMatchUp: HydratedMatchUp | undefined,
  context: Omit<Parameters<typeof dualRewrite>[0], 'dualMatchUp'>,
  submitted: boolean,
  requireForScoring: boolean,
  team?: HydratedMatchUp,
) {
  const releasedExit = resultAfterClear(request, inContextMatchUp, context, submitted);
  let dualProjection: OutcomeView['dualProjection'];
  if (team && request.flags.enableAutoCalc) {
    dualProjection = projectTeamOutcome({ matchUp: team, ...context }, request);
    if (submitted && request.matchUpStatus === NOT_PLAYED) dualProjection.submittedScore = request.score;
    // Enabling without a result releases the hand decision just as a clear
    // with enable would. A standing line can leave an active 0-0 tally.
    const enableOnly =
      submitted &&
      !request.flags.disableAutoCalc &&
      !request.matchUpStatus &&
      !request.winningSide &&
      bareResultRequest(request) &&
      !!inContextMatchUp &&
      (!requireForScoring || canRestoreLines(inContextMatchUp, context.structure));
    if (enableOnly) {
      const status = projectedDualStatus({
        dualMatchUp: { ...inContextMatchUp, matchUpStatus: TO_BE_PLAYED, winningSide: undefined },
        projectedWinningSide: dualProjection.projectedWinningSide,
        projectedTieMatchUps: inContextMatchUp.tieMatchUps,
        projectedScore: dualProjection.score,
        structure: context.structure,
      });
      dualProjection.switchStatus = status;
      // A cancellation or dead rubber alone leaves no score. A line
      // advanced by a bye can already have given the dual a 0-0 tally.
      if (status === TO_BE_PLAYED && !team.tieMatchUps?.some((line) => line.matchUpStatus === BYE)) {
        dualProjection.score = undefined;
        dualProjection.unscored = true;
      }
    } else if (!releasedExit && dualProjection.score)
      dualProjection.onClear = resultAfterClear(request, inContextMatchUp, context, submitted, dualProjection);
  }
  return { releasedExit, dualProjection };
}

// The same projection also determines whether the team clear is offered.
function resultAfterClear(
  request: OutcomeRequest,
  dualMatchUp: HydratedMatchUp | undefined,
  context: Omit<Parameters<typeof dualRewrite>[0], 'dualMatchUp'>,
  submitted: boolean,
  projection?: OutcomeView['dualProjection'],
): OutcomeView['releasedExit'] {
  if (
    !submitted ||
    !dualMatchUp?.tieMatchUps ||
    !isClearOutcome(request) ||
    request.flags.resetScorecard ||
    request.flags.disableAutoCalc
  )
    return;
  const { structure } = context;
  // When the clear restores automatic scoring, the standing lines count
  // even if the previous decision was entered by hand.
  const tally = projection ?? tallyAfterTeamClear({ ...context, matchUp: dualMatchUp });
  if (!tally?.score || tally.missingTeams) return;
  const matchUpStatus = projectedDualStatus({
    dualMatchUp,
    structure,
    projectedScore: tally.score,
    projectedWinningSide: tally.projectedWinningSide,
    projectedTieMatchUps: dualMatchUp.tieMatchUps,
  });
  return {
    result: { matchUpStatus, winningSide: tally.projectedWinningSide, score: tally.score },
    line: { dualMatchUpId: dualMatchUp.matchUpId, dualRewrite: dualRewrite({ ...context, dualMatchUp }) },
  };
}

function projectedDualStatus({
  projectedTieMatchUps,
  projectedWinningSide,
  projectedScore,
  dualMatchUp,
  structure,
}: {
  projectedTieMatchUps?: HydratedMatchUp['tieMatchUps'];
  projectedWinningSide?: number;
  projectedScore?: OutcomeScore;
  dualMatchUp: HydratedMatchUp;
  structure?: Structure;
}): MatchUpStatusUnion {
  if (projectedWinningSide) return COMPLETED;
  // a round robin tie whose lines all finished level is a draw, as v1 derives it (`isDrawnDual`)
  const set = projectedScore?.sets?.[0];
  if (isDrawnDual({ tieMatchUps: projectedTieMatchUps, winningSide: projectedWinningSide, structure, set }))
    return COMPLETED;
  const active = isActiveMatchUp({
    matchUpStatus: dualMatchUp.matchUpStatus,
    tieMatchUps: projectedTieMatchUps,
    winningSide: dualMatchUp.winningSide,
    score: projectedScore,
  });
  return active ? IN_PROGRESS : TO_BE_PLAYED;
}

/**
 * a dual's own call: the sides v1's `ensureSideLineUps` writes before its result (`handleTeamAutoCalc`'s `apply`),
 * where they change the stored ones
 */
function dualCallFields({
  inContextMatchUp,
  matchUpTieId,
  matchUp,
  request,
  isTeam,
  ...args
}: Omit<Parameters<typeof dualRewrite>[0], 'dualMatchUp'> & {
  inContextMatchUp?: HydratedMatchUp;
  matchUpTieId?: string;
  matchUp: MatchUp;
  request: OutcomeRequest;
  isTeam: boolean;
}): Pick<OutcomeView, 'dualSides' | 'clearsInheritedTieFormat' | 'teamWinnerFromLines'> {
  if (!isTeam) return {};
  const teamWinnerFromLines = winnerFromLines({ matchUp, ...args });
  if (!request.flags.enableAutoCalc && matchUp.matchUpStatus !== BYE && isClearOutcome(request, matchUpTieId)) {
    const { drawDefinition, structure, event } = args;
    const inherited = inheritsTieFormat({ matchUp, drawDefinition, structure, event });
    return { teamWinnerFromLines, ...(inherited && { clearsInheritedTieFormat: true }) };
  }
  return {
    teamWinnerFromLines,
    ...(inContextMatchUp && { dualSides: dualRewrite({ dualMatchUp: inContextMatchUp, ...args }).sides }),
  };
}

/**
 * What `updateTieMatchUpScore` rewrites on the stored dual before its tally, each only where it changes the stored
 * value: the sides `ensureSideLineUps` writes (`ensuredDualSides`, the one rule), and the tieFormat it copies on
 * (`copyTieFormat` of the resolved one); and whether the tieFormat's score is REPORTED, which returns before any tally.
 * Each is read with the function v1 calls.
 */
function dualRewrite({
  drawDefinition,
  matchUpsMap,
  dualMatchUp,
  structure,
  event,
}: {
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  dualMatchUp: HydratedMatchUp;
  structure?: Structure;
  event?: Event;
}): NonNullable<OutcomeView['line']>['dualRewrite'] {
  const stored = matchUpsMap?.drawMatchUps?.find((candidate) => candidate.matchUpId === dualMatchUp.matchUpId);
  if (!stored) return { scoreReported: true };
  const scoreReported =
    resolveTieScoreSource({ drawDefinition, structure, matchUp: stored, event }) === TieScoreSourceEnum.REPORTED;
  const tieFormat = copyTieFormat(resolveTieFormat({ drawDefinition, structure, matchUp: stored, event })?.tieFormat);
  const sides = ensuredDualSides({
    lineUps: firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }),
    contextSides: dualMatchUp.sides,
    rawSides: stored.sides,
  });
  // an absent value has no canonical form: it equals only another absent one
  const same = (a: unknown, b: unknown) =>
    a === undefined || b === undefined ? a === b : canonicalJson(a) === canonicalJson(b);
  return {
    // ensureSideLineUps writes even value-equal sides: own undefined keys and its notice remain observable.
    ...(sides ? { sides } : {}),
    ...(same(tieFormat, stored.tieFormat) ? {} : { tieFormat }),
    sidesInContext: dualMatchUp.sides,
    scoreReported,
    ...(inheritsTieFormat({ matchUp: stored, drawDefinition, structure, event }) && {
      inheritsTieFormat: true as const,
    }),
  };
}

/** Undoing a decided dual first tallies with the line cleared, before entering its new result. */
function initialEmptyDualTally({
  dualMatchUp,
  request,
  projectedWinningSide,
  drawDefinition,
  structure,
  event,
}: {
  dualMatchUp: HydratedMatchUp;
  request: OutcomeRequest;
  projectedWinningSide?: number;
  drawDefinition: DrawDefinition;
  structure?: Structure;
  event?: Event;
}): { clearsInitialScore: true; clearsTieFormatId?: true } | undefined {
  if (
    !dualMatchUp.winningSide ||
    dualMatchUp.winningSide === projectedWinningSide ||
    checkScoreHasValue({ score: request.score }) ||
    (!!request.matchUpStatus && completedMatchUpStatuses.includes(request.matchUpStatus))
  )
    return undefined;
  const otherResult = dualMatchUp.tieMatchUps?.some(
    (line) =>
      line.matchUpId !== request.matchUpId &&
      (line.winningSide ||
        (line.matchUpStatus && completedMatchUpStatuses.includes(line.matchUpStatus)) ||
        (line.score?.sets?.length && (line.score.sets[0].side1Score || line.score.sets[0].side2Score))),
  );
  if (otherResult) return undefined;
  const resolved = resolveTieFormat({ matchUp: dualMatchUp, drawDefinition, structure, event })?.tieFormat;
  const inherited = resolveTieFormat({ drawDefinition, structure, event })?.tieFormat;
  return {
    clearsInitialScore: true,
    ...(resolved && inherited && JSON.stringify(resolved) === JSON.stringify(inherited)
      ? { clearsTieFormatId: true as const }
      : {}),
  };
}

function lineDualRewrite(
  args: Parameters<typeof dualRewrite>[0],
  request: OutcomeRequest,
  projectedWinningSide?: number,
): NonNullable<OutcomeView['line']>['dualRewrite'] {
  const rewrite = dualRewrite(args);
  // An unplayed line with no line-ups should not pin the teams' current positions to the dual.
  const bareCallOff =
    teamsSeated(args.dualMatchUp) &&
    !request.winningSide &&
    unplayedLine(request) &&
    !rewrite.sides?.some((side) => (side as { lineUp?: unknown }).lineUp);
  if (isClearOutcome(request) || bareCallOff) delete rewrite.sides;
  return {
    ...rewrite,
    ...initialEmptyDualTally({ ...args, request, projectedWinningSide }),
  };
}

function decisionIndex(drawDefinition: DrawDefinition, matchUpsMap: MatchUpsMap, base?: HydratedMatchUp[]) {
  const storesEdges = hasStoredGoesTo({ drawDefinition });
  // A caller may supply the index. Keep derived IDs local to this decision.
  const inContextDrawMatchUps = storesEdges ? base : base?.map((entry) => ({ ...entry }));
  // Row 10 reads the stored map. Give it the same relationships the planner reads on the private index.
  const derived =
    storesEdges || !inContextDrawMatchUps
      ? undefined
      : addGoesTo({ inContextDrawMatchUps, drawDefinition, matchUpsMap, inContextOnly: true });
  const goesTo = derived?.goesToMap;
  const storedView = goesTo
    ? {
        ...matchUpsMap,
        drawMatchUps: matchUpsMap.drawMatchUps.map((stored) => ({
          ...stored,
          winnerMatchUpId: stored.winnerMatchUpId ?? goesTo.winnerMatchUpIds[stored.matchUpId],
          loserMatchUpId: stored.loserMatchUpId ?? goesTo.loserMatchUpIds[stored.matchUpId],
        })),
      }
    : matchUpsMap;
  return { inContextDrawMatchUps, storesEdges, storedView, derived, goesTo };
}

function pendingAward(
  draw: DrawContext,
  request: OutcomeRequest,
  count: number,
  requireForScoring: boolean,
  seat: Parameters<typeof exitAwardable>[0],
) {
  if (exitAwardable(seat)) return { exitAwardable: true };
  if (!requireForScoring || count !== 1 || (request.matchUpStatus !== WALKOVER && request.matchUpStatus !== DEFAULTED))
    return { exitAwardable: false };
  const awaitsLoser = exitToAwaitedLoser({
    ...seat,
    drawDefinition: draw.drawDefinition,
    inContextDrawMatchUps: draw.inContextDrawMatchUps,
  });
  return awaitsLoser ? { exitAwardable: true, awaitsLoser } : { exitAwardable: false };
}

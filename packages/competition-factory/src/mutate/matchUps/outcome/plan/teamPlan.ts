import { canonicalJson } from '@Tools/canonicalJson';
import { inheritsTieFormat } from '@Mutate/matchUps/score/inheritsTieFormat';
import { exitScoreLines } from '@Query/matchUps/exitScoreLines';
import { linesHoldResult } from '@Query/matchUp/tieMatchUpScore/linesHoldResult';
import { findStructure } from '@Acquire/findStructure';
import {
  heldByPlayedLine,
  linesInPlay,
  onlyUnassignedCallOffs,
  unplayedLine,
} from '@Query/matchUp/tieMatchUpScore/playedLines';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { removeLineUpSubstitutions } from '@Mutate/drawDefinitions/removeLineUpSubstitutions';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { byeMatchUpsHoldingResults } from '@Mutate/matchUps/matchUpStatus/reconcileByeResults';
import {
  byeDualsHoldingLineResults,
  departedTeamDuals,
  dualTeams,
  linesHoldingResults,
} from '@Mutate/matchUps/score/clearDualLineResults';
import { ensuredDualSides } from '@Mutate/matchUps/lineUps/ensureSideLineUps';
import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import { planWinnerLineUp } from '@Mutate/matchUps/lineUps/planWinnerLineUp';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { isDoubleExit, isExit } from '@Validators/isExit';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { linkedArrivalSeat } from './linkedWinner';

import {
  APPLY_VALUES,
  CLEAR_SCORE,
  DOUBLE_EXIT,
  LINE_SCORE,
  REMOVE_DIRECTED,
  entersDrawnResult,
  deciderSeats,
  indexed,
  heldByeLoser,
  loserByeArrival,
  producedLoserArrival,
  sideOf,
  storedLoserId,
} from './planShared';

// constants and types
import { holdsPosition } from './placementClaims';
import type { DrawDefinition, Event, MatchUp, Score, Side } from '@Types/tournamentTypes';
import { LINEUPS } from '@Constants/extensionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { WorkingView } from '../overlay';
import type { LineUp } from '@Types/factoryTypes';
import { TEAM } from '@Constants/matchUpTypes';
import type { OutcomeOp } from '../ops';
import {
  BYE,
  COMPLETED,
  DEAD_RUBBER,
  DEFAULTED,
  IN_PROGRESS,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import type {
  AbstainReason,
  DirectionPlan,
  DualCall,
  MatchUpWrite,
  OutcomeRequest,
  OutcomeView,
  PlanArgs,
  Route,
} from '../types';

/**
 * The TEAM shapes: what keeps a dual or line v1's, a dual's own call, its tally after a line's result, and the
 * line-ups a decided dual carries or a loser's assignment writes.
 */

/**
 * a TEAM call is v1's but for its owned shape: a line's first result (scored, a winner alone, a single exit:
 * WALKOVER, DEFAULTED, RETIRED, or a double exit written as it stands), whose dual's tally follows from it. v1 writes the
 * line, then `updateTieMatchUpScore` writes the dual through `modifyMatchUpScore`: the sides it
 * ensures and the tieFormat it copies on (`line.dualRewrite`, where they change: on a dual's first line, or a record
 * that stored neither), its tally and the status it derives from it; a dual already decided keeps its winner and is
 * directed no further. A line that decides its dual is planned with the dual's own call. A line's result removed, or a
 * line cleared, or its result corrected, is planned where its dual's winner does not change and the dual still holds a
 * line's result: the line rewritten, the dual's tally re-read (it directs nothing: `removalReason` is not asked, nor is
 * it a re-entered or changed winner). A line that un-decides its dual (`line-score`) is planned with the dual's own
 * removal (`undecidingLineOps`). A REPORTED score stays on its existing path.
 * A line in a round robin takes its dual's group tally (`groupTally`), and one that
 * ends level there is planned as any other line's result (`entersDrawnResult`).
 */
export function teamReason({
  drawDefinition,
  request,
  outerDual,
  route,
  write,
  view,
  dual,
}: {
  drawDefinition?: DrawDefinition;
  request: OutcomeRequest;
  view: OutcomeView;
  write?: MatchUpWrite;
  dual?: DualCall;
  outerDual?: true;
  route?: Route;
}): AbstainReason | undefined {
  // A deciding line cannot supply the lineup for a second linked landing.
  if (outerDual) {
    if (route === 'winner' && view.targets.winnerLink && write && linkedArrivalSeat(view, write)?.next) return 'team';
    return undefined;
  }
  if (!view.isTeam && !view.line && !view.matchUpTieId && !view.existing.collectionId) return undefined;
  if (view.isTeam && !view.line) return dualCallReason(view, route, request, drawDefinition);
  const { line } = view;
  // a line's result with a winner, or its double exit (written as it stands, `only-score`, its dual tallied without it)
  if (!line || view.isTeam) return 'team';
  if (line.autoCalcDisabled) return manualLineReason(view, request, route, dual);
  if (recordsLineAlone(view)) return undefined;
  // a line's result removed, or a line cleared: v1 clears it and re-reads its dual's tally (`removeDirectedParticipants`)
  const removing = route === REMOVE_DIRECTED || route === CLEAR_SCORE;
  // a line that un-decides its dual: the dual's own removal is planned with it (`undecidingLineOps`)
  const undeciding = route === LINE_SCORE && !!dual;
  // a line that ends level in a round robin: written as it stands, its dual and its group tallied with it
  const drawn = entersDrawnResult(view, route, write);
  // an unfinished score, a double exit, or a result that leaves its dual's winner to stand
  const rewriting = route === APPLY_VALUES || route === 'only-score' || isDoubleExit(request.matchUpStatus);
  if (!removing && !undeciding && !drawn && route !== 'winner' && !rewriting) return 'team';
  if (line.dualRewrite.scoreReported || !line.projectedScore) return 'team';
  // the double exit it already holds, entered again
  if (route === 'noop' && isDoubleExit(view.existing.matchUpStatus)) return undefined;
  // a line given a winner whose own sides do not both hold a participant (no line-up assigned): v1 refuses it before
  // its first write (`directParticipants` → `attemptToModifyScore`'s `validToScore`, MISSING_ASSIGNMENTS)
  if (route === 'winner' && !lineValidToScore(view, request)) return 'team';
  // a round robin's group tally is re-read from the dual the line writes (`groupTally`, the group read off the dual)
  if (view.draw.tallied && !view.group) return 'team';

  // A winner entered directly on the dual stands until the lines decide.
  // A changed decision needs the dual's own direction plan, beyond a tally alone.
  if (line.dualWinningSide && line.projectedWinningSide !== line.dualWinningSide && !dual) return 'team';
  // a line's double exit names no winner, so it is never routed `line-score` (`only-score`): on a dual decided by its
  // own call, whose lines project no winner, v1 takes the dual's winner back out of the next dual before it writes the
  // line (`attemptToSetMatchUpStatus`'s `scoreModification`, `removeDirectedParticipants`). Where the dual directed
  // nobody (a round robin's, a final's: no next dual, no loser link) nothing is taken back, and the tally is all
  const directed = !!(view.targets.winnerMatchUpId || view.targets.loserMatchUpId);
  if (directed && isDoubleExit(request.matchUpStatus) && line.dualWinningSide && !line.projectedWinningSide && !dual)
    return 'team';
  if (line.dualWinningSide) return undefined;
  return projectedDualReason(line, !!view.group, dual);
}

// The line belongs to this match, but only a change to the exit can release the team result.
export const recordsLineAlone = ({ line }: OutcomeView) => !!line?.teamDecisionStands;

/** Only lines counted at the decision can change its points, by correction, completion or removal. */
export function calledOffPointsOps(view: OutcomeView, drawDefinition: DrawDefinition, lineId: string): OutcomeOp[] {
  const { line } = view;
  if (!line?.teamDecisionStands) return [];
  const { dualMatchUpId: matchUpId, dualMatchUpStatus: matchUpStatus, projectedTieMatchUps } = line;
  const stored = storedDual(drawDefinition, matchUpId);
  if (!stored || !matchUpStatus || !projectedTieMatchUps) return [];
  const previous = exitScoreLines(stored);
  const held = stored.score?.sets?.[0];
  const clean = Object.hasOwn(stored, 'tieFormat') && stored.tieFormat === undefined;
  if (!held || matchUpStatus === WALKOVER) {
    return clean ? [{ op: 'setMatchUpResult', matchUpId, matchUpStatus, dualTally: { keepsDecision: true } }] : [];
  }
  const counted = previous ?? (stored.tieMatchUps ?? []).filter((m) => linesHoldResult([m])).map((m) => m.matchUpId);
  const standing = projectedTieMatchUps.filter((m) => linesHoldResult([m])).map((m) => m.matchUpId);
  const remaining = counted.filter((id) => standing.includes(id));
  const recount = counted.includes(lineId);
  // Losing the last counted line removes its score. A team score supplied without
  // lines is different: it stays, with no contribution from any later line.
  const later = standing.some((id) => !counted.includes(id));
  const ids = later && (!counted.length || remaining.length) ? remaining : null;
  if (!recount && !clean && !!previous === !!ids) return [];
  const score =
    recount && remaining.length
      ? line.scoreAtExit?.(
          projectedTieMatchUps.map((m) =>
            remaining.includes(m.matchUpId)
              ? m
              : { ...m, winningSide: undefined, score: undefined, matchUpStatus: TO_BE_PLAYED },
          ),
        )
      : undefined;
  return [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      exitScoreLines: ids,
      ...(recount
        ? {
            retainedExitPlanned: true,
            initializesScore: true,
            winningSide: line.dualWinningSide as 1 | 2 | undefined,
            ...(score && { score }),
          }
        : { dualTally: { keepsDecision: true } }),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
}

function projectedDualReason(
  line: NonNullable<OutcomeView['line']>,
  inGroup: boolean,
  dual?: DualCall,
): AbstainReason | undefined {
  const dualStatuses = new Set<string | undefined>([TO_BE_PLAYED, IN_PROGRESS, DEAD_RUBBER]);
  // a team match drawn in a round robin has no winner to take back
  if (inGroup) dualStatuses.add(COMPLETED);
  if (!dualStatuses.has(line.dualMatchUpStatus) && !(isDoubleExit(line.dualMatchUpStatus) && dual)) return 'team';
  // a line that decides its dual: the dual's own call is planned with it (`decidingLineOps`)
  if (line.projectedWinningSide) return dual && line.projectedStatus === COMPLETED ? undefined : 'team';
  // a round robin dual level once every line is played is itself drawn: COMPLETED, no winner (`projectedDualStatus`)
  const drawnDual = inGroup && line.projectedStatus === COMPLETED;
  const open = line.projectedStatus === IN_PROGRESS || line.projectedStatus === TO_BE_PLAYED;
  return drawnDual || open ? undefined : 'team';
}

// A manually scored dual keeps its decision even when the lines would name the other side.
function manualLineReason(
  view: OutcomeView,
  request: OutcomeRequest,
  route?: Route,
  dual?: DualCall,
): AbstainReason | undefined {
  // Only a team call switches scoring back on. A line can still report the
  // team's standing score, and a withdrawal leaves its team in place.
  if (dual) return 'team';
  const resume = request.flags.disableAutoCalc === false;
  if (resume && route === REMOVE_DIRECTED) return undefined;
  if (route === 'winner' || route === REMOVE_DIRECTED) {
    // Enabling on an unnamed line still checks its assignments, even if both teams are seated.
    if ((resume || request.flags.enableAutoCalc) && view.participants.requireForScoring && view.participants.count < 2)
      return 'team';
    return lineValidToScore(view, request) ? undefined : 'team';
  }
  if (route === CLEAR_SCORE || (route === 'noop' && isDoubleExit(view.existing.matchUpStatus))) return undefined;
  return route === LINE_SCORE || route === APPLY_VALUES || route === 'only-score' ? undefined : 'team';
}

export function lineValidToScore(view: OutcomeView, request: OutcomeRequest): boolean {
  if (view.line?.teamsSeated && (unplayedLine(request) || (isClearOutcome(request) && unplayedLine(view.existing))))
    return true;
  const { count, requireForScoring } = view.participants;
  if (count === 2 || !requireForScoring) return true;
  if (count !== 1) return false;
  return !!view.draw.isAdHoc || isExit(request.matchUpStatus);
}

/**
 * a dual's own call given a winner, or its own double exit. v1 writes a winner as any winner (`directParticipants`:
 * the result, `scoredTime`, the winner placed in the next dual, announced `assignMatchUpDrawPosition`), and a double exit
 * as any double exit (`doubleExitAdvancement`: the exit it produces in the next dual, BYEs on the seats its loser links
 * feed), after `ensureSideLineUps` has written the dual's sides (`ensuredSides`). It carries no line-up on: that is a
 * deciding line's (`propagateLineUp`), its first entry's drawPosition not yet sided in the next dual. An exit carried
 * across a loser link is written on the dual it reaches by that dual's own call (`carriedDualLanding`). A dual already
 * decided is planned as any decided matchUp is: its winner entered again writes the team's line-up on the next dual
 * (`winnerLineUpOps`), a changed winner is re-directed. A call that disables auto-calc writes `disableAutoCalc`, one
 * that enables it removes it and takes the winner its lines project (`autoCalcWrite`, `dualProjection`). Stays v1's: an
 * enabling call whose lines project no winner (not the winner's route), and a dual holding no winner and neither to be
 * played nor in progress (a double exit). A dual in a round robin takes its group's tally (`groupTally`).
 */
function dualCallReason(
  view: OutcomeView,
  route: Route | undefined,
  request: OutcomeRequest,
  drawDefinition?: DrawDefinition,
): AbstainReason | undefined {
  const { existing } = view;
  if (route === REMOVE_DIRECTED || route === CLEAR_SCORE || route === APPLY_VALUES)
    return dualRewriteReason({ drawDefinition, view });
  // the double exit it already holds, entered again
  if (route === 'noop' && isDoubleExit(existing.matchUpStatus)) return undefined;
  // a status named for the dual, with no result: nothing is directed and its lines are left alone
  if (route === 'clear') return undefined;
  // drawn by its own call: the result and its group's tally
  if (route === 'team-round-robin' && view.group) return undefined;
  if (route !== 'winner' && route !== DOUBLE_EXIT) return 'team';
  // C22 control: v1's late assignment check refuses this bare half-arrived dual after ensuring its sides.
  // Keep its side/stamp prefix and error in v1; the scoring-policy override still permits the call.
  if (
    existing.matchUpStatus === TO_BE_PLAYED &&
    !existing.winningSide &&
    view.participants.requireForScoring &&
    view.participants.required &&
    view.participants.count === 1 &&
    !view.draw.isAdHoc &&
    request.winningSide &&
    !request.matchUpStatus &&
    !request.score
  )
    return 'team';
  // a dual decided is planned as any decided matchUp is (its winner entered again or changed); one holding another
  // status stays v1's. One double exit replaced by the other sends on what a first one does, and in a group nothing
  // was sent.
  // A group's dual that ended level is decided the same way.
  const drawn = !!view.group && existing.matchUpStatus === COMPLETED;
  const replaces = drawn || (isDoubleExit(existing.matchUpStatus) && (route === DOUBLE_EXIT || !!view.group));
  const open = replaces || existing.matchUpStatus === TO_BE_PLAYED || existing.matchUpStatus === IN_PROGRESS;
  if (!open && !existing.winningSide) return 'team';
  // a dual in a round robin: its group's tally re-read with its result in place (`groupTally`)
  return view.draw.tallied && !view.group ? 'team' : undefined;
}

/**
 * a dual's own result removed, cleared or relabelled by its own call: planned as any matchUp's is, its lines cleared with
 * it where the call clears the dual (`clearedLineOps`) and a team taken back taking its line-ups (`departedLineUpOps`).
 * Stay v1's:
 *  - a round robin dual whose group is not read;
 *  - a draw holding any receipt in the old positional form: v1's write there is refused and undone
 *    (`unmigratedProvenanceRefusal`), and a plan that leaves that matchUp alone would correct half of the exit.
 */
function dualRewriteReason({
  drawDefinition,
  view,
}: {
  drawDefinition?: DrawDefinition;
  view: OutcomeView;
}): AbstainReason | undefined {
  if (!drawDefinition) return 'team';
  if (view.draw.tallied && !view.group) return 'team';
  return storedMatchUps(drawDefinition).some(hasPositionalReceipts) ? 'team' : undefined;
}

/**
 * the lines of a dual its own call clears, as its group's tally reads them after the call (`clearedLineOps`): those that
 * held a result hold none. Undefined where the call clears no line.
 */
export function clearedTallyLines(
  view: OutcomeView,
  matchUpId: string,
  ops: OutcomeOp[],
): HydratedMatchUp['tieMatchUps'] {
  if (!view.isTeam) return undefined;
  const lines = view.group?.matchUps.find((matchUp) => matchUp.matchUpId === matchUpId)?.tieMatchUps;
  const cleared = new Set(ops.flatMap((op) => (op.op === 'setMatchUpResult' && op.resetsScore ? op.matchUpId : [])));
  if (!lines?.some((line) => cleared.has(line.matchUpId))) return undefined;
  return lines.map((line) =>
    cleared.has(line.matchUpId)
      ? { ...line, matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: undefined }
      : line,
  );
}

/**
 * A CLEAR OF A DUAL CLEARS ITS LINES (`clearDualLineResults`): the dual's own call naming `TO_BE_PLAYED` with no winner
 * and no score of value. Each line holding anything of a result is written as a line's own clear writes it, before the
 * dual's own result. A BYE dual has no result to clear, and its lines hold none.
 */
export function clearedLineOps({ request, view, outerDual }: PlanArgs, drawDefinition: DrawDefinition): OutcomeOp[] {
  const clears =
    view.isTeam &&
    !view.line &&
    !outerDual &&
    !request.flags.enableAutoCalc &&
    isClearOutcome(request, view.matchUpTieId) &&
    view.existing.matchUpStatus !== BYE;
  if (!clears) return [];
  return lineClears(storedDual(drawDefinition, request.matchUpId as string));
}

/** The lines of a dual that a team has left, or that is a BYE now, lose what they held: it was between two teams. */
export function emptiedLineOps(
  before: DrawDefinition,
  working: WorkingView,
  calledOff?: HydratedMatchUp[],
  event?: Event,
): OutcomeOp[] {
  const { drawDefinition, inContextDrawMatchUps, matchUpsMap } = working;
  const teamsBefore = dualTeams(before);
  const departed = departedTeamDuals({ teamsBefore, drawDefinition });
  const tallies: OutcomeOp[] = [];
  if (calledOff?.length) {
    const after = dualTeams(drawDefinition);
    for (const { matchUpId, structureId } of calledOff) {
      const current = after.get(matchUpId);
      if (!current || !teamsBefore.get(matchUpId)?.teams.some((team) => !current.teams.includes(team))) continue;
      // A replacement fills the seat in the same call. No line belongs to the new team.
      if (current.teams.length === 2) departed.push(current.dual);
      const { matchUpStatus, winningSide } = current.dual;
      if (winningSide || (matchUpStatus !== IN_PROGRESS && matchUpStatus !== TO_BE_PLAYED)) continue;
      const { structure } = findStructure({ structureId, drawDefinition });
      const inherited = inheritsTieFormat({ drawDefinition, structure, event, matchUp: current.dual });
      // A feeder can already have removed the tally but left the format copied from the event.
      if (matchUpStatus === TO_BE_PLAYED && !inherited) continue;
      tallies.push(
        {
          op: 'setMatchUpResult',
          matchUpId,
          matchUpStatus: TO_BE_PLAYED,
          initializesScore: true,
          restoreDualSides: true,
          ...(inherited && { clearsInheritedTieFormat: true as const }),
          dualTally: { unreturned: true },
        },
        { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
      );
    }
  }
  // an older record can hold a result beside a BYE, a team's or a player's: the match is the BYE
  const beside = byeMatchUpsHoldingResults({ inContextDrawMatchUps, matchUpsMap });
  const duals = new Set([...departed, ...beside, ...byeDualsHoldingLineResults(matchUpsMap.drawMatchUps)]);
  return [
    ...beside.flatMap(({ matchUpId }): OutcomeOp[] => [
      { op: 'setMatchUpBye', matchUpId },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    ]),
    ...[...duals].flatMap(lineClears),
    ...tallies,
  ];
}

const lineClears = (dual?: MatchUp): OutcomeOp[] =>
  linesHoldingResults(dual).flatMap(({ matchUpId }): OutcomeOp[] => [
    { op: 'setMatchUpResult', matchUpId, matchUpStatus: TO_BE_PLAYED, resetsScore: true, removesWinningSide: true },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ]);

// A decision entered on the dual stands until its lines decide a winner.
// Only a tally earned on those lines replaces the result and format.
export function dualTallyOps(
  line?: OutcomeView['line'],
  route?: Route,
  {
    schedulesOnly,
    returnUnplayed,
    scored,
  }: { schedulesOnly?: boolean; returnUnplayed?: boolean; scored?: boolean } = {},
): OutcomeOp[] {
  const matchUpStatus = line?.keepsDualDecision ? line.dualMatchUpStatus : line?.projectedStatus;
  if (!line?.projectedScore || !matchUpStatus) return [];
  const { dualMatchUpId: matchUpId, dualRewrite } = line;
  // With no line left holding a result the dual is unplayed. It keeps no 0-0 and no copy of its inherited format.
  const unplayed = matchUpStatus === TO_BE_PLAYED && !(scored && linesHoldResult(line.projectedTieMatchUps));
  const tally = line.keepsDualDecision
    ? { keepsDecision: true as const }
    : {
        sides: dualRewrite.sides,
        ...(unplayed &&
          returnUnplayed && {
            unplayedReply: {
              score: line.projectedScore as Score,
              ...((dualRewrite.inheritsTieFormat || !!dualRewrite.tieFormat) && { tieFormatRemoved: true as const }),
            },
          }),
        ...(!unplayed && { tieFormat: dualRewrite.tieFormat }),
        ...(dualRewrite.clearsTieFormatId && { clearsTieFormatId: true as const }),
        ...(dualRewrite.clearsInitialScore && { clearsInitialScore: true as const }),
      };
  const unreturned = route === REMOVE_DIRECTED || route === CLEAR_SCORE;
  return [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      ...(unplayed && { initializesScore: true as const }),
      // a schedule on a line that held no result takes nothing from its dual
      ...(unplayed && !schedulesOnly && !scored && { restoreDualSides: true as const }),
      ...(unplayed && dualRewrite.inheritsTieFormat && { clearsInheritedTieFormat: true as const }),
      ...(line.projectedWinningSide && { winningSide: line.projectedWinningSide as 1 | 2 }),
      ...(!line.keepsDualDecision && !unplayed && { score: line.projectedScore as Score }),
      dualTally: {
        ...tally,
        ...(scored && { teamFirst: true as const }),
        ...(unreturned && { unreturned: true as const }),
      },
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
}

/**
 * The winning team's line-up on its side of the next dual, as v1's `propagateLineUp` carries it: the line-up the decided
 * dual's winning side holds (before the tally ensures the source sides), without substitutions
 * (`removeLineUpSubstitutions`, which regroups each player's assignments), on the side the team holds once placed
 * (`getSeatedSideNumber`, read as the write is applied), else the side reckoned by roundPosition. No next dual (a final)
 * or no line-up held, nothing.
 */
export function lineUpCarry({
  line,
  winningSide,
  dual,
  next = dual.direction?.winner?.matchUpId,
}: {
  next?: string;
  line: Pick<NonNullable<OutcomeView['line']>, 'dualMatchUpId' | 'dualRewrite'>;
  winningSide: 1 | 2;
  dual: Pick<DualCall, 'view' | 'direction'>;
}) {
  if (!next) return undefined;
  const sides = line.dualRewrite.sidesInContext as { sideNumber?: number; lineUp?: LineUp }[] | undefined;
  const held = sides?.find((side) => side.sideNumber === winningSide)?.lineUp;
  if (!held) return undefined;
  const inContext = dual.view.inContextDrawMatchUps;
  const sourceDual = inContext?.find((matchUp) => matchUp.matchUpId === line.dualMatchUpId);
  const source = sourceDual?.roundPosition;
  const target = inContext?.find((matchUp) => matchUp.matchUpId === next);
  if (!source || !target?.roundPosition) return false;
  const { sideNumber, lineUp } = planWinnerLineUp(held, source, target);
  return {
    participantId: sourceDual?.sides?.find((side) => side.sideNumber === winningSide)?.participantId,
    announcedAs: 'directWinner' as const,
    op: 'setSideLineUp' as const,
    matchUpId: next,
    sideNumber,
    lineUp,
  };
}

// Only a team can bring a line-up. A position can advance while its team is still unknown.
function winningTeam(direction?: DirectionPlan) {
  const winner = direction?.winner;
  if (winner?.participantId) return { matchUpId: winner.matchUpId, participantId: winner.participantId };
  return undefined;
}

/** Assignment unwinds from a BYE to the immediate recipient. Only a seat identified on entry gets the draw's line-up. */
export function winnerAssignmentLineUps(
  dual: DualCall,
  drawDefinition: DrawDefinition,
  winningSide: 1 | 2,
): OutcomeOp[] {
  const winner = winningTeam(dual.direction);
  if (!winner) return [];
  const { participantId } = winner;
  const matches = dual.view.inContextDrawMatchUps;
  const source = matches?.find((matchUp) => matchUp.matchUpId === dual.request.matchUpId);
  const position = source?.sides?.find((side) => side.sideNumber === winningSide)?.drawPosition;
  if (!position) return [];
  const through = dual.view.targets.winner?.hasBye && dual.view.targets.winnerThroughBye?.[winningSide];
  const targets = through ? [through.matchUpId, winner.matchUpId] : [winner.matchUpId];
  return targets.flatMap((matchUpId) => {
    const target = matches?.find((matchUp) => matchUp.matchUpId === matchUpId);
    return target?.structureId === source?.structureId
      ? seatedLineUp(drawDefinition, target, position, participantId)
      : [];
  });
}

export function seatedLineUp(
  drawDefinition: DrawDefinition,
  target: HydratedMatchUp | undefined,
  position: number,
  participantId: string,
): OutcomeOp[] {
  const sideNumber = target?.sides?.find((side) => side.drawPosition === position)?.sideNumber;
  if (!target || !sideNumber) return [];
  const lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }) ?? {};
  return [
    {
      op: 'setSideLineUp',
      matchUpId: target.matchUpId,
      sideNumber,
      lineUp: lineUps[participantId],
      announcedAs: 'updateSidLineUp',
    },
  ];
}

/**
 * The losing team's line-up on its side of the dual a loser link sends it to, as v1's `propagateLoserLineUp` carries it:
 * the line-up the decided dual's losing side holds, every assignment kept (unlike the winner's, none is filtered),
 * without substitutions, on side `2 - (roundPosition % 2)` of a first-round target and side 1 of a later round. A
 * loser kept out of a first-match feed (a BYE takes the seat) carries nothing; a loser seated opposite a BYE carries it
 * onto the BYE matchUp, and goes on (`loserLineUpBeyond`).
 * The dual a line decides is COMPLETED, so its loser carries no exit (v1 returns before the carry where a fed exit
 * propagates).
 */
export function loserLineUpCarry({
  line,
  winningSide,
  dual,
}: {
  line: NonNullable<OutcomeView['line']>;
  winningSide: 1 | 2;
  dual: DualCall;
}) {
  const loser = dual.direction?.loser;
  if (!loser?.arrives) return undefined;
  // Read the losing side before the deciding line rewrites the dual.
  const sides = line.dualRewrite.sidesInContext as { sideNumber?: number; lineUp?: LineUp }[] | undefined;
  const held = sides?.find((side) => side.sideNumber === 3 - winningSide)?.lineUp;
  if (held === undefined) {
    // A waiting award already assigns both sides. Otherwise a team with no line-up
    // needs only the assignment, preserving any line-up already on its landing side.
    if (producedLoserArrival(dual.view, loser)) return undefined;
    const { drawDefinition, targets } = dual.view;
    const position = targets.loserTargetDrawPosition;
    if (!drawDefinition || !position) return false;
    const target = indexed(dual.view, loser.matchUpId);
    const [assignment] = seatedLineUp(drawDefinition, target, position, loser.participantId);
    if (assignment?.op !== 'setSideLineUp' || assignment.announcedAs !== 'updateSidLineUp' || assignment.lineUp)
      return false;
    const side = storedSides(drawDefinition, loser.matchUpId)?.find((s) => s.sideNumber === assignment.sideNumber);
    return side?.lineUp ? undefined : assignment;
  }
  if (!Array.isArray(held)) return false;
  const inContext = dual.view.inContextDrawMatchUps;
  const source = inContext?.find((matchUp) => matchUp.matchUpId === line.dualMatchUpId)?.roundPosition;
  const roundNumber = inContext?.find((matchUp) => matchUp.matchUpId === loser.matchUpId)?.roundNumber;
  if (!source || !roundNumber) return false;
  // in a Decider (the winner's target too) the loser sits second: v1's `propagateLoserLineUp`
  const decider = dual.direction?.winner?.matchUpId === loser.matchUpId;
  const consolationSide = roundNumber === 1 ? 2 - (source % 2) : 1;
  const sideNumber = decider ? 2 : consolationSide;
  const lineUp = removeLineUpSubstitutions({ lineUp: held });
  return {
    op: 'setSideLineUp' as const,
    matchUpId: loser.matchUpId,
    sideNumber,
    lineUp,
    ...(dual.write && linkedArrivalSeat(dual.view, dual.write) && { participantId: loser.participantId }),
    announcedAs: 'directLoser' as const,
  };
}

/**
 * A losing team seated opposite a BYE goes on through it into the dual beyond, whose side v1 writes as the loser's
 * assignment writes any dual's (`assignTeamLineUp` → `updateSideLineUp`): the team's line-up as the draw holds it, on the
 * side holding the loser's drawPosition, announced `updateSidLineUp`. The dual beyond's notice comes before the BYE
 * matchUp's carry; a team the draw holds no line-up for takes none, as v1 writes it. Abstained (v1's): a drawPosition the
 * dual beyond does not side yet.
 */
export function loserLineUpBeyond({ dual, drawDefinition }: { dual: DualCall; drawDefinition: DrawDefinition }) {
  const loser = dual.direction?.loser;
  const award = loser?.arrives ? producedLoserArrival(dual.view, loser) : undefined;
  if (award && loser)
    return [
      ...awardedLineUp(dual.view, drawDefinition, loser, award),
      ...seatedLineUp(drawDefinition, award.entry, award.drawPosition, loser.participantId),
    ];
  const { loserThroughBye, loserTargetDrawPosition } = dual.view.targets;
  const passage = loserByeArrival(dual.view, loser, dual.route, dual.write);
  const through = loser?.arrives ? (loserThroughBye ?? passage?.through) : undefined;
  const reached = [through?.matchUpId, ...(passage?.byes.toReversed() ?? [])].filter((id): id is string => !!id);
  if (!loser || !reached.length) return undefined;
  const lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }) ?? {};
  const ops: OutcomeOp[] = [];
  for (const matchUpId of reached) {
    const target = indexed(dual.view, matchUpId);
    const sideNumber = target?.sides?.find((side) => side.drawPosition === loserTargetDrawPosition)?.sideNumber;
    if (!sideNumber) return false;
    ops.push({
      op: 'setSideLineUp',
      matchUpId,
      sideNumber,
      lineUp: lineUps[loser.participantId],
      announcedAs: 'updateSidLineUp',
    });
  }
  return ops;
}

/**
 * a dual's own call whose loser a link places. The loser's assignment writes the team's line-up, as the draw holds it,
 * on its side of each dual it reaches (`assignTeamLineUp` → `updateSideLineUp`, announced `updateSidLineUp`): past a BYE
 * the dual beyond first, then the BYE matchUp. No line-up is carried from the dual itself (that is a deciding line's
 * `propagateLoserLineUp`). False where a dual does not side the drawPosition (v1's).
 */
function assignedLineUpOps(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  loser: NonNullable<DirectionPlan['loser']>,
  through?: { matchUpId: string },
  plainPassage?: ReturnType<typeof loserByeArrival>,
): OutcomeOp[] | false {
  const { loserMatchUpId, loserTargetDrawPosition, loserByePassage } = view.targets;
  const { participantId } = loser;
  const replacedId = view.existing.winningSide ? storedLoserId(view) : undefined;
  // a replaced loser whose seat's matchUp holds exit provenance: taking them back can change its side record, and v1's
  // removal then announces it with the event (`removeDirectedLoser`); a loser held opposite a structural BYE is taken
  // back by the BYE's own path, C21, which announces no event
  const replacedOverProvenance =
    !!replacedId &&
    view.targets.loserTargetSeat?.participantId === replacedId &&
    !heldByeLoser(view) &&
    !!view.targets.loserMatchUpRecord?.provenance;
  // A loser replaced on a dual that stores a line-up for them: v1 takes them back first and deletes it
  // (`removeDirectedLoser`), and whether that removal's notice, with the event, is the one the dual's notice keeps turns
  // on the path the removal takes, which the planners do not follow. The call is v1's whole write (2026-11-19, TEAM
  // FEED_IN_CHAMPIONSHIP 8/7 and FIRST_MATCH_LOSER_CONSOLATION 8/6, walk seeds 30 and 24, a RETIRED result changed: the
  // event differed both ways)
  // A result that stood as a walkover or default is not asked here: its correction is settled as v1's (`settle`).
  if (
    replacedId &&
    loserMatchUpId &&
    view.existing.matchUpStatus !== WALKOVER &&
    view.existing.matchUpStatus !== DEFAULTED &&
    view.targets.loserTargetSeat?.participantId === replacedId &&
    hasStoredLineUp(view, drawDefinition, loserMatchUpId, loserTargetDrawPosition)
  )
    return false;
  const lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }) ?? {};
  const ops: OutcomeOp[] = [];
  // Carried passages keep their established order; a plain arrival returns from the furthest dual first (C20).
  const passed = loserByePassage?.byes ?? [];
  const reached = plainPassage
    ? [through?.matchUpId, ...plainPassage.byes.toReversed(), loserMatchUpId]
    : [through?.matchUpId, loserMatchUpId, ...passed];
  for (const matchUpId of reached) {
    if (!matchUpId) continue;
    const target = view.inContextDrawMatchUps?.find((matchUp) => matchUp.matchUpId === matchUpId);
    const sideNumber = target?.sides?.find((side) => side.drawPosition === loserTargetDrawPosition)?.sideNumber;
    if (!sideNumber) return false;
    ops.push({
      op: 'setSideLineUp',
      matchUpId,
      sideNumber,
      lineUp: lineUps[participantId],
      announcedAs: 'updateSidLineUp',
      // The own dual's lineup writer omits the event, unless the removal of a replaced loser whose seat's matchUp held
      // provenance already announced it (`replacedOverProvenance`): v1 retains that identity when the keyed notices
      // coalesce (C24N)
      ...(matchUpId === loserMatchUpId && !replacedOverProvenance ? { announcesEvent: false as const } : {}),
    });
  }
  // the dual the loser lands in is otherwise untouched (the arrival is written on its structure's assignments): its
  // notice stamps it. Past a BYE, the dual beyond is stamped with its positions
  if (loserMatchUpId) ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: loserMatchUpId });
  return ops;
}

/** Assignment ensures relay side objects before the carry; the lineup's actual notice follows placement. */
export function initialRelayLineUpOps(lineUps: OutcomeOp[], relay: OutcomeOp[]): OutcomeOp[] {
  return lineUps.flatMap((op): OutcomeOp[] =>
    op.op === 'setSideLineUp' &&
    relay.some((write) => write.op === 'mergeSideExitProvenance' && write.matchUpId === op.matchUpId)
      ? [{ ...op, quiet: true }]
      : [],
  );
}

type ArrivedLineUpArgs = Pick<PlanArgs, 'corrected' | 'view'> & {
  project?: (ops: OutcomeOp[]) => Pick<OutcomeView, 'inContextDrawMatchUps'> | undefined;
};

/**
 * the line-ups a dual's own call writes through its assignments: a re-entered winner's on the next dual
 * (`winnerLineUpOps`), then the loser's where it lands (`assignedLineUpOps`). False where a dual does not side the
 * drawPosition (v1's).
 */
/**
 * Every team these ops seat takes the line-up stored for it onto the duals it reaches. A winner going on in its own
 * structure brings it only to a dual that already sides its drawPosition, as `winnerLineUpOps` does, or to one the team was
 * already in before its result was corrected.
 */
export function arrivedLineUpOps(
  { corrected, project, view }: ArrivedLineUpArgs,
  drawDefinition: DrawDefinition,
  ops: OutcomeOp[],
  winner?: string,
): OutcomeOp[] | undefined {
  const reached = project?.(ops)?.inContextDrawMatchUps;
  if (!reached) return undefined;
  const lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }) ?? {};
  const seated = new Set(ops.flatMap((op) => (op.op === 'assignPosition' ? [op.participantId] : [])));
  if (winner) seated.add(winner);
  return reached.flatMap(({ matchUpId, sides }) => {
    const before = indexed(view, matchUpId)?.sides;
    return (sides ?? []).flatMap(({ participantId, drawPosition, sideNumber }): OutcomeOp[] => {
      if (!participantId || !sideNumber || !lineUps[participantId]) return [];
      if (before?.some((side) => side.participantId === participantId)) return [];
      const sided = before?.some((side) => side.sideNumber && side.drawPosition === drawPosition);
      const stays = corrected && holdsPosition(indexed(corrected, matchUpId), participantId, drawPosition);
      if (!seated.has(participantId) && !sided && !stays) return [];
      return [
        {
          lineUp: lineUps[participantId],
          announcedAs: 'updateSidLineUp',
          op: 'setSideLineUp',
          participantId,
          sideNumber,
          matchUpId,
        },
      ];
    });
  });
}

/** A team that is still in a dual after the correction keeps the line-up stored for it there. */
export function withKeptLineUps({ project, view }: PlanArgs, drawDefinition: DrawDefinition, ops: OutcomeOp[]) {
  if (!view.isTeam) return ops;
  const { drawDefinition: reached, inContextDrawMatchUps } = project?.(ops) ?? {};
  if (!reached) return undefined;
  return [...ops, ...keptLineUpOps(view, drawDefinition, { drawDefinition: reached, inContextDrawMatchUps })];
}

export function keptLineUpOps(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  after: { drawDefinition: DrawDefinition } & Pick<OutcomeView, 'inContextDrawMatchUps'>,
): OutcomeOp[] {
  return (after.inContextDrawMatchUps ?? []).flatMap(({ matchUpId, sides }) =>
    (sides ?? []).flatMap(({ participantId, sideNumber }): OutcomeOp[] => {
      if (!participantId || !sideNumber) return [];
      const before = indexed(view, matchUpId)?.sides?.find((side) => side.participantId === participantId);
      const lineUp = before && storedSide(drawDefinition, matchUpId, before.sideNumber)?.lineUp;
      if (!lineUp?.length) return [];
      const now = storedSide(after.drawDefinition, matchUpId, sideNumber)?.lineUp;
      if (JSON.stringify(now) === JSON.stringify(lineUp)) return [];
      return [{ op: 'setSideLineUp', announcedAs: 'updateSidLineUp', matchUpId, sideNumber, participantId, lineUp }];
    }),
  );
}

export const storedSide = (drawDefinition: DrawDefinition, matchUpId: string, sideNumber?: number) =>
  storedDual(drawDefinition, matchUpId)?.sides?.find((side) => side.sideNumber === sideNumber);

export function dualLineUpOps(
  args: PlanArgs & { drawDefinition: DrawDefinition },
  loser?: DirectionPlan['loser'],
  loserThrough?: { matchUpId: string },
): OutcomeOp[] | false {
  const { view, drawDefinition } = args;
  const decider = args.write && args.route === 'winner' && deciderSeats(view, args.write, args.direction);
  if (decider && loser) return deciderAssignedLineUpOps(view, drawDefinition, decider, loser);
  const arrived = loser?.arrives
    ? assignedLineUpOps(view, drawDefinition, loser, loserThrough, loserByeArrival(view, loser, args.route, args.write))
    : [];
  if (!arrived) return false;
  return [...winnerLineUpOps(args), ...awardedLineUp(view, drawDefinition, loser), ...arrived];
}

// An award can send the newly assigned team straight through to another
// dual. Only an existing side for that position receives its line-up.
function awardedLineUp(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  loser?: DirectionPlan['loser'],
  award = loser?.arrives ? producedLoserArrival(view, loser) : undefined,
) {
  return award?.onward && loser
    ? seatedLineUp(drawDefinition, indexed(view, award.onward.matchUpId), award.drawPosition, loser.participantId)
    : [];
}

/**
 * the stored winner of a decided dual entered again by its own call. v1 assigns the winner's drawPosition in the
 * next dual again (`assignMatchUpDrawPosition`), where it now stands, so the assignment writes the team's line-up, as
 * the draw holds it, on that side (`assignTeamLineUp` → `updateSideLineUp`, announced `updateSidLineUp` with no event):
 * a line-up a deciding line carried there is replaced. A first entry, or a changed winner, writes none: the drawPosition
 * is not yet sided there (v1's view is read before the assignment).
 */
function winnerLineUpOps(args: PlanArgs & { drawDefinition: DrawDefinition }): OutcomeOp[] {
  const { view, write, direction, drawDefinition, request } = args;
  const next = winningTeam(direction);
  if (!next) return [];
  const arrival = write && !view.existing.winningSide && linkedArrivalSeat(view, write);
  if (arrival) {
    return [arrival.next, arrival].flatMap((seat): OutcomeOp[] => {
      if (!seat) return [];
      const ops = seatedLineUp(drawDefinition, indexed(view, seat.matchUpId), seat.drawPosition, seat.participantId);
      for (const op of ops)
        if (op.op === 'setSideLineUp' && op.announcedAs === 'updateSidLineUp') op.announcesEvent = false;
      return [...ops, { op: 'stampUpdatedAt', entity: 'matchUp', id: seat.matchUpId }];
    });
  }
  const inContext = view.inContextDrawMatchUps;
  const dual = inContext?.find((matchUp) => matchUp.matchUpId === request.matchUpId);
  const drawPosition = dual?.sides?.find((side) => side.sideNumber === write?.winningSide)?.drawPosition;
  const target = inContext?.find((matchUp) => matchUp.matchUpId === next.matchUpId);
  // across a winner link the drawPosition is the source structure's: it sides nothing in the next dual (BATCH 1, A1)
  if (target?.structureId !== dual?.structureId) return [];
  const sideNumber = drawPosition && target?.sides?.find((side) => side.drawPosition === drawPosition)?.sideNumber;
  if (!sideNumber) return [];
  const lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }) ?? {};
  return [
    {
      op: 'setSideLineUp',
      matchUpId: next.matchUpId,
      sideNumber,
      lineUp: lineUps[next.participantId],
      participantId: next.participantId,
      announcedAs: 'updateSidLineUp',
      // a winner who already stands there is assigned nothing new, and the line-up's notice is the dual's only one;
      // one placed by this call was announced with the event first (`assignMatchUpDrawPosition`), which v1 keeps
      ...(view.existing.winningSide === write?.winningSide ? { announcesEvent: false as const } : {}),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: next.matchUpId },
  ];
}

/**
 * a dual's exit carried across its loser link is written on the dual it lands on by that dual's own call
 * (`setMatchUpState`), whose `ensureSideLineUps` first writes its sides with the team arrived: the carried write takes
 * them as `ensuredSides` (`ensuredDualSides`, the one rule). That dual is the one the losing team reaches, or, past a BYE
 * there, the dual beyond it (RULE 1: the BYE dual keeps its BYE, records the carry beside it and takes the team's line-up
 * from the assignment, `assignedLineUpOps`). The line-up the team's assignment wrote is the draw's, the line-up that rule
 * falls back to, and one edited on the dual since is the one it keeps: the stored sides are read as they stand. Planned
 * where the carry lands on one dual, both its sides holding their drawPositions, and goes no further.
 */
export function carriedDualLanding(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  landing: OutcomeOp[],
  loser?: NonNullable<DirectionPlan['loser']>,
): OutcomeOp[] | undefined {
  const { loserTargetDrawPosition } = view.targets;
  const written = landing.filter((op) => op.op === 'setMatchUpResult');
  if (!written.length) return landing;
  // a carry written on a dual the loser already stands in (a result relabelled an exit that carries): that dual's own
  // call still ensures its sides first, which the landing as planned for an arrival does not state
  if (!loser?.arrives) return undefined;
  const { participantId } = loser;
  // the carry lands on the dual the loser reaches, or past a BYE the dual beyond it (RULE 1, its passage). From there
  // the dual's own loser link can take the team on again, and its line-up goes along to each place it is given
  const landedOn = written[0].matchUpId;
  const reached = indexed(view, landedOn);
  // planned where both the dual's sides hold their drawPositions (the loser's is one of them): a side holding none (a
  // DOUBLE_ELIMINATION losers' round, half placed) is hydrated unnumbered, and v1 reads it numbered after the arrival
  const seated = reached?.sides?.filter((side) => side.drawPosition) ?? [];
  if (!reached || seated.length !== 2) return undefined;
  const ensuredSides = ensuredArrival(drawDefinition, reached, loserTargetDrawPosition, participantId);
  // a team without a line-up brings none, and leaves the sides there as they are
  const placed = landing
    .flatMap((op) =>
      op.op === 'assignPosition' && op.participantId
        ? seatedLineUp(
            drawDefinition,
            seatedMatch(view, op.structureId, op.drawPosition),
            op.drawPosition,
            op.participantId,
          )
        : [],
    )
    .filter((op) => op.op === 'setSideLineUp' && 'lineUp' in op && !!op.lineUp);
  return [
    ...landing.map((op) => (op.op === 'setMatchUpResult' && op.matchUpId === landedOn ? { ...op, ensuredSides } : op)),
    ...placed,
  ];
}

/** the first match of a structure that holds a draw position */
const seatedMatch = (view: OutcomeView, structureId: string, drawPosition: number) =>
  view.inContextDrawMatchUps
    ?.filter((matchUp) => matchUp.structureId === structureId && matchUp.drawPositions?.includes(drawPosition))
    .sort((a, b) => (a.roundNumber ?? 0) - (b.roundNumber ?? 0))[0];

export function ensuredArrival(
  drawDefinition: DrawDefinition,
  reached: HydratedMatchUp,
  loserTargetDrawPosition: number | undefined,
  participantId: string,
) {
  const rawSides = storedSides(drawDefinition, reached.matchUpId);
  const lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS });
  const loserSideNumber = reached.sides?.find((side) => side.drawPosition === loserTargetDrawPosition)?.sideNumber;
  return ensuredDualSides({
    contextSides: reached.sides?.map((side) =>
      side.drawPosition === loserTargetDrawPosition ? { ...side, participantId } : side,
    ),
    // The loser's assignment has already called updateSideLineUp, numbering both stored sides and writing the team's
    // line-up, as the draw holds it, on the loser's side: a line-up a team taken back out of that seat left there (a
    // result cleared) is replaced, not kept (2026-11-19, TEAM FEED_IN_CHAMPIONSHIP 8, walk seed 28)
    rawSides: [1, 2].map((sideNumber) => ({
      ...(rawSides?.find((side) => side.sideNumber === sideNumber) ?? {}),
      sideNumber,
      ...(sideNumber === loserSideNumber
        ? { lineUp: makeDeepCopy((lineUps as Record<string, LineUp> | undefined)?.[participantId], false, true) }
        : {}),
    })),
    lineUps,
  });
}

/** A line-up can be entered on side 2 first. Stored sides need not be in seat order. */
function hasStoredLineUp(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  matchUpId: string,
  drawPosition?: number,
): boolean {
  const sideNumber = indexed(view, matchUpId)?.sides?.find((side) => side.drawPosition === drawPosition)?.sideNumber;
  return (
    !!sideNumber && !!storedSides(drawDefinition, matchUpId)?.find((side) => side.sideNumber === sideNumber)?.lineUp
  );
}

/** a draw's matchUps as stored, in its structures and in a round robin's groups */
const storedMatchUps = (drawDefinition: DrawDefinition): MatchUp[] =>
  (drawDefinition.structures ?? []).flatMap((structure) =>
    [structure, ...(structuresOf(structure) ?? [])].flatMap((item) => matchUpsOf(item) ?? []),
  );

/** a dual as stored */
const storedDual = (drawDefinition: DrawDefinition, matchUpId?: string): MatchUp | undefined =>
  storedMatchUps(drawDefinition).find((matchUp) => matchUp.matchUpId === matchUpId);

/** a matchUp's sides as stored (not hydrated), read off the draw's structures */
function storedSides(drawDefinition: DrawDefinition, matchUpId: string): Side[] | undefined {
  for (const structure of drawDefinition.structures ?? []) {
    const found = matchUpsOf(structure)?.find((matchUp) => matchUp.matchUpId === matchUpId);
    if (found) return found.sides;
  }
  return undefined;
}

/**
 * A TEAM'S LINE-UP LEAVES WITH THE TEAM. A dual's result taken back, by its own call or by a line that un-decides it,
 * takes its winner out of the next dual and its loser off the seat their link feeds, and each takes the line-up stored
 * for them there. The winner's goes off the side numbered as theirs, the key itself, whatever it holds
 * (`removeSubsequentRoundsParticipant`); the loser's off every dual of the target structure that still holds their
 * position, the one the link feeds and each they reached from it past a BYE (`releaseDepartedTeamLineUps`). Written
 * ahead of the removal, as v1 reads each side while the position is still held.
 */
export function departedLineUpOps(
  { view, route }: PlanArgs,
  drawDefinition: DrawDefinition,
  removed: OutcomeOp[],
): OutcomeOp[] {
  if (route !== REMOVE_DIRECTED || !view.isTeam || view.line) return [];
  const stored = (matchUpId: string, sideNumber?: number) =>
    sideNumber
      ? storedDual(drawDefinition, matchUpId)?.sides?.find((side) => side.sideNumber === sideNumber)
      : undefined;
  return removed.flatMap((op): OutcomeOp[] => {
    if (op.op === 'setMatchUpDrawPositions' && op.removedDrawPosition) {
      const { matchUpId } = op;
      const sideNumber = sideOf(indexed(view, matchUpId), op.removedDrawPosition);
      const side = stored(matchUpId, sideNumber);
      // quiet: the position's own removal announces and stamps the dual
      return side && 'lineUp' in side ? [clearedLineUpOp(matchUpId, sideNumber as number, true)] : [];
    }
    if (op.op !== 'clearPosition') return [];
    const { drawPosition, structureId } = op;
    const released = (view.inContextDrawMatchUps ?? []).flatMap((entry): OutcomeOp[] => {
      if (entry.structureId !== structureId || entry.matchUpType !== TEAM) return [];
      const sideNumber = sideOf(entry, drawPosition);
      if (!sideNumber || !stored(entry.matchUpId, sideNumber)?.lineUp) return [];
      const { matchUpId } = entry;
      // Only this team's line-up and the seats prepared for its award
      // leave with it. Keep any other information on the stored sides.
      const bye = indexed(view, view.targets.loserMatchUpId);
      const empty =
        view.participants.requireForScoring &&
        bye?.matchUpStatus === BYE &&
        entry.sideExitProvenance?.[sideNumber]?.sourceMatchUpId === bye.matchUpId &&
        removed.some(
          (step) => step.op === 'setSideExitProvenance' && step.matchUpId === bye.matchUpId && !step.provenance,
        ) &&
        !entry.sides?.some((side) => side.participantId && side.sideNumber !== sideNumber) &&
        storedDual(drawDefinition, matchUpId)?.sides?.every((side) =>
          Object.keys(side).every(
            (key) =>
              ['sideNumber', 'drawPosition', 'displaySideNumber'].includes(key) ||
              (key === 'lineUp' && side.sideNumber === sideNumber),
          ),
        );
      return [
        empty
          ? { op: 'setSideLineUp', announcedAs: 'ensureSidLineUps', matchUpId, sides: null }
          : clearedLineUpOp(matchUpId, sideNumber),
        { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
      ];
    });
    return released.length ? [...released, { op: 'stampUpdatedAt', entity: 'structure', id: structureId }] : [];
  });
}

const clearedLineUpOp = (matchUpId: string, sideNumber: number, quiet?: true): OutcomeOp => ({
  op: 'setSideLineUp',
  matchUpId,
  sideNumber,
  lineUp: undefined,
  clearsLineUp: true,
  announcedAs: 'removeDirectedLoser',
  ...(quiet ? { quiet } : {}),
});

// When an exit is withdrawn upstream, a deciding line at its landing
// now directs the teams just as it would have without the award.
export function decidedAfterWithdrawal({ view, project, step, request }: PlanArgs, ops: OutcomeOp[]) {
  if (!view.isTeam || !step || !project) return ops;
  let prefix = ops;
  for (const op of ops) {
    if (op.op !== 'setMatchUpResult' || op.matchUpStatus !== TO_BE_PLAYED || op.matchUpId === request.matchUpId)
      continue;
    const { matchUpId } = op;
    const target = indexed(view, matchUpId);
    if (!target?.sideExitProvenance || !linesInPlay(target.tieMatchUps)) continue;
    const tally = view.reopenedTally?.(target);
    if (!tally?.winningSide) continue;
    const working = project(prefix);
    const opened = working?.inContextDrawMatchUps.find((m) => m.matchUpId === matchUpId);
    if (!working || opened?.matchUpStatus !== TO_BE_PLAYED || !sameTeams(target, opened, working.drawDefinition))
      continue;
    const flags = { propagateRetirementAsExit: request.flags.propagateRetirementAsExit };
    const result = step(prefix, { matchUpId, winningSide: tally.winningSide, flags });
    if (!result?.ops || result.recordedResult) continue;
    const { score, sides, tieFormat } = tally;
    const entered = result.ops.map((write): OutcomeOp =>
      write.op === 'setMatchUpResult' && write.matchUpId === matchUpId
        ? { ...write, score, dualTally: { sides, tieFormat, unreturned: true } }
        : write,
    );
    prefix = [...prefix, ...entered];
  }
  return prefix;
}

// A line played by the two teams at the landing still counts when their
// automatic result is withdrawn. The teams themselves have not changed.
export function reopenTeamAward(
  view: OutcomeView,
  target: HydratedMatchUp,
  op: Extract<OutcomeOp, { op: 'setMatchUpResult' }>,
) {
  if (op.matchUpStatus !== TO_BE_PLAYED) return false;
  if (linesInPlay(target.tieMatchUps)) {
    const tally = view.reopenedTally?.(target);
    if (!tally) return false;
    if (tally.winningSide) return true;
    op.matchUpStatus = IN_PROGRESS;
    op.score = tally.score;
    op.dualTally = { sides: tally.sides, tieFormat: tally.tieFormat, unreturned: true };
  } else if (view.drawDefinition) {
    const sides = reopenedTeamSides(view.drawDefinition, target.matchUpId);
    if (sides) op.ensuredSides = sides;
  }
  return true;
}

/**
 * A team match an exit had decided, or was waiting on, is open again with its teams still in it, or the one there. The lines they have
 * played count: it is in progress with their points, as it would be had the exit never arrived. The match the call
 * itself names, and the one its line belongs to, have their own tally.
 */
export function reopenedTallyOps(
  view: OutcomeView,
  ops: OutcomeOp[],
  after: { matchUps: MatchUp[]; drawDefinition: DrawDefinition },
  own: (string | undefined)[],
): OutcomeOp[] {
  if (!view.isTeam && !view.line) return [];
  const touched = new Set(ops.flatMap((op) => ('matchUpId' in op && op.matchUpId ? [op.matchUpId] : [])));
  return [...touched].flatMap((matchUpId): OutcomeOp[] => {
    if (own.includes(matchUpId)) return [];
    const target = indexed(view, matchUpId);
    const opened = after.matchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
    if (!target?.tieMatchUps || !opened || opened.winningSide || opened.matchUpStatus !== TO_BE_PLAYED) return [];
    if (target.matchUpStatus === TO_BE_PLAYED || !linesInPlay(opened.tieMatchUps)) return [];
    // A line may be played before the first team arrives. Withdrawing
    // the double exit lets its loser through the BYE to that line.
    const bye = indexed(view, view.targets.loserMatchUpId);
    const arrival =
      bye?.matchUpStatus === BYE &&
      bye.winnerMatchUpId === matchUpId &&
      !target.sides?.some((s) => s.participantId) &&
      ops.find(
        (op) =>
          op.op === 'assignPosition' &&
          op.structureId === target.structureId &&
          op.drawPosition === view.targets.loserTargetDrawPosition,
      );
    if (!arrival && !sameTeams(target, opened, after.drawDefinition)) return [];
    const tally = view.reopenedTally?.(target);
    if (!tally || tally.winningSide) return [];
    const first = arrival && arrival.op === 'assignPosition' ? arrival : undefined;
    const sides = first && ensuredArrival(after.drawDefinition, target, first.drawPosition, first.participantId);
    return [
      ...(first ? seatedLineUp(after.drawDefinition, bye, first.drawPosition, first.participantId) : []),
      {
        op: 'setMatchUpResult',
        matchUpId,
        matchUpStatus: IN_PROGRESS,
        score: tally.score,
        dualTally: { sides, tieFormat: tally.tieFormat, unreturned: true },
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    ];
  });
}

/**
 * The team match whose played line the program would erase or hand to another team: one of its two teams is no longer
 * there. The match the call names, and the one its line belongs to, are the caller's own.
 */
export function strandedPlayedLine(
  view: OutcomeView,
  after: { matchUps: MatchUp[]; drawDefinition: DrawDefinition },
  own: (string | undefined)[],
  request: OutcomeRequest,
): string | undefined {
  if (!view.isTeam && !view.line) return undefined;
  return view.inContextDrawMatchUps?.find((matchUp) => {
    if (
      own.includes(matchUp.matchUpId) ||
      !heldByPlayedLine(matchUp) ||
      (!isDoubleExit(request.matchUpStatus) && onlyUnassignedCallOffs(matchUp))
    )
      return false;
    const stored = after.matchUps.find((m) => m.matchUpId === matchUp.matchUpId);
    return !!stored?.drawPositions && !sameTeams(matchUp, stored, after.drawDefinition);
  })?.matchUpId;
}

/** whether every team the match had is still there; one may be waiting for its opponent */
function sameTeams(target: HydratedMatchUp, opened: MatchUp, drawDefinition: DrawDefinition) {
  // a round robin group is held inside its structure
  const { structure } = findStructure({ structureId: target.structureId, drawDefinition });
  const { positionAssignments } = getPositionAssignments({ drawDefinition, structure });
  const now = (opened.drawPositions ?? []).map(
    (position) => positionAssignments.find((seat) => seat.drawPosition === position)?.participantId,
  );
  const teams = (target.sides ?? []).flatMap((side) => side.participantId ?? []);
  return !!teams.length && teams.every((team) => now.includes(team));
}

// A called-off dual held a snapshot of the teams in its seats. When a
// team leaves, keep a remaining team's own choices and line-winner carry.
// An ordinary team win reads the draw's line-up until the dual is entered.
export function reopenedWinnerSides(
  view: OutcomeView,
  draw: DrawDefinition,
  before: HydratedMatchUp,
  after: HydratedMatchUp,
  arrival: 'line' | 'dual' | 'bye',
) {
  const raw = storedSides(draw, before.matchUpId);
  if (!raw?.length) return;
  const lineUps = firstClassOrExtension({ element: draw, attribute: 'lineUps', name: LINEUPS }) ?? {};
  const feeders = view.inContextDrawMatchUps?.filter(
    (m) => m.winnerMatchUpId === before.matchUpId || (arrival === 'bye' && m.loserMatchUpId === before.matchUpId),
  );
  let prepared = false;
  const sides = raw.map((seat) => {
    const { sideNumber, lineUp, ...rest } = seat;
    const stayed = before.sides?.find((s) => s.sideNumber === sideNumber)?.participantId;
    const participantId = after.sides?.find((s) => s.sideNumber === sideNumber)?.participantId;
    const same = !!participantId && participantId === stayed;
    const from = participantId
      ? feeders?.find((m) => m.sides?.some((s) => s.participantId === participantId))
      : undefined;
    // Naming players here also updates the draw reference. The feeder still
    // holds the order the team brought to the match.
    const supplied = from?.sides?.find((s) => s.participantId === participantId)?.lineUp;
    const named = same && lineUp && canonicalJson(lineUp) !== canonicalJson(supplied ?? lineUps[participantId] ?? []);
    if (named) prepared = true;
    const byLines =
      from &&
      (same ? linesInPlay(from.tieMatchUps) && !from.disableAutoCalc && !from._disableAutoCalc : arrival === 'line');
    const arrivingLineUp = byLines && participantId ? lineUps[participantId] : undefined;
    // A team placed across a loser link or advanced through a BYE
    // already brought its line-up, even without a deciding line here.
    const carried = arrival === 'bye' && (from?.loserMatchUpId === before.matchUpId || from?.matchUpStatus === BYE);
    const keep = named || (same && (byLines || carried)) ? lineUp : arrivingLineUp;
    if ('drawPosition' in rest) delete rest.drawPosition;
    if ('displaySideNumber' in rest && rest.displaySideNumber === sideNumber) delete rest.displaySideNumber;
    return { sideNumber, ...rest, ...(keep && { lineUp: keep }) };
  });
  // Naming a player prepares both present sides, as direct assignment does.
  if (prepared) {
    // No team changes seat when a BYE takes the vacant place.
    if (arrival === 'bye') return raw;
    const contextSides = after.sides?.map((s) => (s.participantId ? s : { sideNumber: s.sideNumber }));
    return ensuredDualSides({ contextSides, rawSides: sides, lineUps });
  }
  return sides.some((s) => Object.keys(s).length > 1) ? sides : null;
}

/** Undo the automatic dual's side preparation without discarding either seated team's line-up. */
function reopenedTeamSides(draw: DrawDefinition, id: string) {
  const match = storedDual(draw, id);
  if (match?.roundNumber !== 1 || !match.sides?.some((side) => side.lineUp)) return;
  return match.sides.map((side) => {
    if (!('drawPosition' in side) || !('displaySideNumber' in side) || side.displaySideNumber !== side.sideNumber)
      return side;
    const { drawPosition: _position, displaySideNumber: _display, ...stored } = side;
    return stored;
  });
}

/** The deciding line now supplies the winner's line-up, unless that team already has one on its next dual. */
export function confirmedWinnerLineUp(
  line: Pick<NonNullable<OutcomeView['line']>, 'dualMatchUpId' | 'dualRewrite'>,
  dual: Pick<DualCall, 'view' | 'direction' | 'request'>,
  draw: DrawDefinition,
) {
  const next = dual.view.targets.winnerMatchUpId;
  const winningSide = dual.request.winningSide;
  if (!next || (winningSide !== 1 && winningSide !== 2)) return;
  const winner = dual.view.targets.sideParticipantIds[winningSide];
  const seat = indexed(dual.view, next)?.sides?.find((s) => s.participantId === winner);
  if (!winner || !seat || storedSides(draw, next)?.some((s) => s.sideNumber === seat.sideNumber && s.lineUp)) return;
  return lineUpCarry({ line, winningSide, dual, next });
}

/** C26: the carrier has just advanced through a BYE; ensure the landing dual's stored sides. */
export function carriedByeDualSides(drawDefinition: DrawDefinition, entry: HydratedMatchUp) {
  return ensuredDualSides({
    contextSides: entry.sides,
    rawSides: storedSides(drawDefinition, entry.matchUpId),
    lineUps: firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }),
  });
}

/**
 * BATCH 1 (A2, TEAM): a final's losing team is seated in the Decider on the seat the winner left (`deciderSeats`), and
 * its assignment writes the team's line-up, as the draw holds it, on that side (`assignTeamLineUp`). The carries then
 * write each team's line-up, as its final held it, on its own side (`lineUpCarry` side 1, `loserLineUpCarry` side 2).
 */
export function deciderLineUpOps({ dual, drawDefinition }: { dual: DualCall; drawDefinition: DrawDefinition }) {
  const seats = dual.write && deciderSeats(dual.view, dual.write, dual.direction);
  const loser = dual.direction?.loser;
  if (!seats || !loser) return [];
  const target = indexed(dual.view, loser.matchUpId);
  const sideNumber = target?.sides?.find((side) => side.drawPosition === seats.loserDrawPosition)?.sideNumber;
  if (!sideNumber) return false;
  const lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }) ?? {};
  const op: OutcomeOp = {
    op: 'setSideLineUp',
    matchUpId: loser.matchUpId,
    sideNumber,
    lineUp: lineUps[loser.participantId],
    announcedAs: 'updateSidLineUp',
  };
  return [op];
}

/**
 * BATCH 1 (A2, TEAM): a final decided by its own call seats both teams in the Decider, and each assignment writes its
 * team's line-up, as the draw holds it, on its side (`assignTeamLineUp`): the winner's first, then the loser's.
 */
function deciderAssignedLineUpOps(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  seats: NonNullable<ReturnType<typeof deciderSeats>>,
  loser: NonNullable<DirectionPlan['loser']>,
): OutcomeOp[] | false {
  const target = indexed(view, loser.matchUpId);
  const lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }) ?? {};
  const ops: OutcomeOp[] = [];
  for (const [drawPosition, participantId] of [
    [seats.winner.drawPosition, seats.winner.participantId],
    [seats.loserDrawPosition, loser.participantId],
  ] as const) {
    const sideNumber = target?.sides?.find((side) => side.drawPosition === drawPosition)?.sideNumber;
    if (!sideNumber) return false;
    ops.push({
      op: 'setSideLineUp',
      matchUpId: loser.matchUpId,
      sideNumber,
      participantId,
      lineUp: lineUps[participantId],
      announcedAs: 'updateSidLineUp',
      // the own dual's line-up writer names no event (`assignedLineUpOps`)
      announcesEvent: false,
    });
  }
  return [...ops, { op: 'stampUpdatedAt', entity: 'matchUp', id: loser.matchUpId }];
}

/**
 * A team an exit's award sends on into a TEAM dual that already sides its drawPosition (a stored side kept there by an
 * earlier unwind): v1's placement writes the team's line-up there, as the draw holds it, through its assignment
 * (`assignTeamLineUp` → `updateSideLineUp`, announced `updateSidLineUp` with neither event nor tournament), after the
 * position. The quiet placement is otherwise the dual's last writer, so the line-up is stated after it (2026-11-19,
 * TEAM SINGLE_ELIMINATION 8/7, walk seed 40: a double exit entered again on a dual its line had undone).
 */
export function quietOnwardLineUps(view: OutcomeView, drawDefinition: DrawDefinition, ops: OutcomeOp[]): OutcomeOp[] {
  const lineUps = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }) ?? {};
  return ops.flatMap((op): OutcomeOp[] => {
    if (op.op !== 'setMatchUpDrawPositions' || op.announcesContext !== false) return [op];
    const target = indexed(view, op.matchUpId);
    if (target?.matchUpType !== 'TEAM') return [op];
    const held = new Set((target.drawPositions ?? []).filter(Boolean));
    const added = (op.drawPositions ?? []).filter((position) => !!position && !held.has(position));
    const structure = drawDefinition.structures?.find((candidate) => candidate.structureId === target.structureId);
    const assignments = positionAssignmentsOf(structure) ?? [];
    // the hydrated side holds the position (its stored side kept it) but not the team: the draw's assignment names it
    const sided = added.flatMap((position) => {
      const sideNumber = target.sides?.find((candidate) => candidate.drawPosition === position)?.sideNumber;
      const participantId = assignments.find((assignment) => assignment.drawPosition === position)?.participantId;
      return participantId && (sideNumber === 1 || sideNumber === 2) ? [{ sideNumber, participantId }] : [];
    });
    return [
      op,
      ...sided.map(({ sideNumber, participantId }): OutcomeOp => ({
        op: 'setSideLineUp',
        matchUpId: op.matchUpId,
        sideNumber,
        participantId,
        lineUp: lineUps[participantId],
        announcedAs: 'updateSidLineUp',
        announcesEvent: false,
      })),
    ];
  });
}

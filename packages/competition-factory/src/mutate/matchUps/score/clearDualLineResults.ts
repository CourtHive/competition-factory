import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { deleteScheduleAttributes } from '@Mutate/matchUps/schedule/deleteScheduleAttributes';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';

// constants and types
import type { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

/**
 * Whether a TEAM line holds anything of a result: a winner, a score with value, a status other than `TO_BE_PLAYED`,
 * the reasons or the exit data written with a result, a place in its collection's finishing order, or the time it was
 * scored.
 */
export function lineHoldsResult(line: MatchUp): boolean {
  return (
    !!line.winningSide ||
    checkScoreHasValue({ score: line.score }) ||
    (!!line.matchUpStatus && line.matchUpStatus !== TO_BE_PLAYED) ||
    !!line.matchUpStatusCode ||
    !!line.sideStatusCodes ||
    !!line.sideExitProvenance ||
    line.orderOfFinish !== undefined ||
    !!line.schedule?.scoredTime
  );
}

/** the lines of a stored TEAM dual that hold anything of a result (`lineHoldsResult`) */
export function linesHoldingResults(dual?: MatchUp): MatchUp[] {
  return (dual?.tieMatchUps ?? []).filter(lineHoldsResult);
}

/** the stored TEAM duals of a draw that are a BYE and still hold a line's result */
export function byeDualsHoldingLineResults(matchUps: MatchUp[]): MatchUp[] {
  return matchUps.filter((matchUp) => matchUp?.matchUpStatus === BYE && linesHoldingResults(matchUp).length);
}

/**
 * A BYE DUAL'S LINES CARRY NO RESULT: they read as the BYE through their dual. Once a call has settled, each TEAM dual
 * that is a BYE has its lines' results taken (`clearDualLineResults`). Asked of the settled draw rather than where a
 * writer makes a dual a BYE: a BYE a call places at a loser seat and replaces before it returns (a loser seat held
 * while an exit waits for its opponent) never stood, and the lines beneath it keep what they hold.
 */
export function reconcileByeDualLines({
  tournamentRecord,
  drawDefinition,
  matchUps,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  matchUps: MatchUp[];
  event?: Event;
}): void {
  for (const dual of byeDualsHoldingLineResults(matchUps))
    clearDualLineResults({ context: 'reconcileByeDualLines', tournamentRecord, drawDefinition, dual, event });
}

/**
 * THE LINES OF A DUAL LOSE THEIR RESULTS WITH IT. Two writes take a TEAM dual's result away from under its lines: the
 * dual becoming a BYE (`reconcileByeDualLines`), and a clear of the dual itself (`TO_BE_PLAYED`, no winner, no score,
 * `setMatchUpState`). Each line that holds a result is written as a line's own clear
 * writes it (`modifyMatchUpScore`): `TO_BE_PLAYED`, no winner, no score, no status reasons, no exit data, no place in
 * its collection's finishing order, and no `scoredTime`; and announced. The line's schedule, format and participants
 * are not a result and are kept.
 *
 * Returns the lines written; a dual whose lines hold no result is not touched.
 */
export function clearDualLineResults({
  tournamentRecord,
  drawDefinition,
  context,
  event,
  dual,
}: {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  context: string;
  event?: Event;
  dual: MatchUp;
}): MatchUp[] {
  const lines = linesHoldingResults(dual);
  for (const line of lines) {
    // a line with no result has no time it was scored (`matchUpIsScored`); taken before the write that announces it
    deleteScheduleAttributes(line, 'scoredTime');
    modifyMatchUpScore({
      matchUpId: line.matchUpId,
      clearsStatusReasons: true,
      matchUpStatus: TO_BE_PLAYED,
      removeWinningSide: true,
      removeScore: true,
      tournamentRecord,
      drawDefinition,
      matchUp: line,
      context,
      event,
    });
  }
  return lines;
}

/** each TEAM dual of a draw, by `matchUpId`, with the teams it holds (`dualTeams`) */
export type DualTeams = Map<string, { dual: MatchUp; teams: string[] }>;

/**
 * THE TEAMS EACH TEAM DUAL OF A DRAW HOLDS: the participant assigned to each of its drawPositions in its structure (a
 * round robin's group, for a group's dual); a dual storing no drawPositions (an ad hoc dual) holds the participants its
 * own sides name. A BYE or a QUALIFIER placeholder is not a team.
 */
export function dualTeams(drawDefinition?: DrawDefinition): DualTeams {
  const held: DualTeams = new Map();
  const read = (structure: Structure) => {
    const assigned = new Map(
      (positionAssignmentsOf(structure) ?? [])
        .filter((assignment) => assignment.participantId)
        .map((assignment) => [assignment.drawPosition, assignment.participantId as string]),
    );
    for (const dual of matchUpsOf(structure) ?? []) {
      if (!dual?.tieMatchUps) continue;
      const teams = dual.drawPositions?.length
        ? dual.drawPositions.flatMap((drawPosition) => assigned.get(drawPosition) ?? [])
        : (dual.sides ?? []).flatMap((side) => side.participantId ?? []);
      held.set(dual.matchUpId, { dual, teams });
    }
  };
  for (const structure of drawDefinition?.structures ?? []) {
    const items = structuresOf(structure);
    if (Array.isArray(items)) items.forEach(read);
    else read(structure);
  }
  return held;
}

/**
 * The TEAM duals a call left with a side its team departed from: a dual that held a team before the call which it no
 * longer holds, and that holds fewer than two teams after it (a side with no team), whose lines still hold a result.
 * A seat taken back and filled again within the call (the same team, or a team arriving where a BYE stood) is no
 * departure; a team replaced by another in a full dual leaves no side empty, as a winner changed under
 * `allowChangePropagation` does.
 */
export function departedTeamDuals({
  drawDefinition,
  teamsBefore,
}: {
  drawDefinition?: DrawDefinition;
  teamsBefore?: DualTeams;
}): MatchUp[] {
  if (!teamsBefore?.size) return [];
  const departed: MatchUp[] = [];
  for (const [matchUpId, { dual, teams }] of dualTeams(drawDefinition)) {
    const before = teamsBefore.get(matchUpId)?.teams ?? [];
    const left = before.some((team) => !teams.includes(team));
    if (left && teams.length < 2 && linesHoldingResults(dual).length) departed.push(dual);
  }
  return departed;
}

/**
 * A DEPARTING TEAM TAKES ITS DUAL'S LINE RESULTS WITH IT. When a call takes a team out of a dual (its drawPosition
 * released by a source dual reset, a result changed or removed, an exit's settle) and leaves that side with no team,
 * every line of the dual holding a result is cleared, as a dual's own clear clears them (`clearDualLineResults`), and
 * announced: a line result involves both sides, and one side is now nobody. Asked of the settled draw against the
 * teams each dual held when the call began, so a seat emptied and filled again within the call keeps its lines, and
 * a line recorded against a side no team has reached yet (a single exit waiting for its opponent) is not asked.
 */
export function reconcileDepartedTeamLines({
  tournamentRecord,
  drawDefinition,
  teamsBefore,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  teamsBefore?: DualTeams;
  event?: Event;
}): void {
  for (const dual of departedTeamDuals({ drawDefinition, teamsBefore }))
    clearDualLineResults({ context: 'reconcileDepartedTeamLines', tournamentRecord, drawDefinition, dual, event });
}

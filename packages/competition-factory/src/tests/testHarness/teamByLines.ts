import { generateTieMatchUpScore } from '@Query/matchUp/tieMatchUpScore/generateTieMatchUpScore';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import tournamentEngine from '@Engines/syncEngine';

// constants and types
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';

type TeamMatch = { drawId: string; matchUpId: string };
type TeamWin = TeamMatch & { winningSide: number; correct?: boolean; score?: MatchUpOutcome['score'] };

function teamMatch({ drawId, matchUpId }: TeamMatch) {
  const { drawDefinition, event } = tournamentEngine.getEvent({ drawId });
  const { matchUp, structure } = findDrawMatchUp({ drawDefinition, matchUpId, inContext: false });
  const { tieFormat } = resolveTieFormat({ drawDefinition, event, structure, matchUp });
  if (!matchUp?.tieMatchUps?.length || !tieFormat) throw new Error('Expected a team match with lines and a tie format');
  return { matchUp, lines: matchUp.tieMatchUps, tieFormat };
}

function* selections(lines: MatchUp[], size: number, start = 0): Generator<MatchUp[]> {
  for (let i = start; i <= lines.length - size; i++) {
    if (size === 1) yield [lines[i]];
    else for (const rest of selections(lines, size - 1, i + 1)) yield [lines[i], ...rest];
  }
}

// Count lines, not points. For example, winning two doubles for one collection
// point costs more calls than winning a singles line worth that same point.
export function teamLineWins(params: TeamWin) {
  const { drawId, winningSide, score } = params;
  const { matchUp, lines, tieFormat } = teamMatch(params);
  const available = lines.filter(
    (line) => !line.winningSide && (!line.matchUpStatus || line.matchUpStatus === TO_BE_PLAYED),
  );
  if (params.correct) {
    // A correction can need an opponent's completed line. Replay the clinching
    // line for a repeated entry rather than adding a dead rubber.
    const won = lines.filter((line) => line.matchUpStatus === COMPLETED && line.winningSide === winningSide);
    if (won.length && generateTieMatchUpScore({ matchUp, tieFormat }).winningSide === winningSide) {
      return [{ drawId, matchUpId: won[won.length - 1].matchUpId, outcome: { winningSide } }];
    }
    available.unshift(...lines.filter((line) => line.matchUpStatus === COMPLETED && line.winningSide !== winningSide));
  }
  const outcome = { winningSide, ...(score && { score }) };
  const first = tieFormat.winCriteria?.aggregateValue ? available.length : 1;
  for (let size = Math.max(1, first); size <= available.length; size++) {
    for (const selected of selections(available, size)) {
      const tieMatchUps: MatchUp[] = lines.map((line) =>
        selected.includes(line) ? { ...line, ...outcome, matchUpStatus: COMPLETED } : line,
      );
      const projected = generateTieMatchUpScore({ matchUp: { ...matchUp, tieMatchUps }, tieFormat });
      if (projected.winningSide === winningSide)
        return selected.map(({ matchUpId }) => ({ drawId, matchUpId, outcome: structuredClone(outcome) }));
    }
  }
  throw new Error(`The available lines cannot decide ${params.matchUpId} for side ${winningSide}`);
}

export function decideTeamByLines(params: TeamWin) {
  const calls = teamLineWins(params);
  for (const call of calls) {
    const result = tournamentEngine.setMatchUpStatus(call);
    if (!result.success) throw new Error(`Unable to play a team line: ${JSON.stringify(result.error)}`);
  }
  if (teamMatch(params).matchUp.winningSide !== params.winningSide)
    throw new Error('The lines did not decide the team winner');
  return calls.map(({ matchUpId }) => matchUpId);
}

// Only undo the lines this fixture played. An earlier line may belong to the test.
export function clearTeamLines(drawId: string, lineIds: string[]) {
  for (const matchUpId of [...lineIds].reverse()) {
    const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } });
    if (!result.success) throw new Error(`Unable to clear a team line: ${JSON.stringify(result.error)}`);
  }
}

import { EXIT_SCORE_LINES as name, exitScoreLines, teamDecisionStands } from '@Query/matchUps/exitScoreLines';
import { removeExtension } from '@Mutate/extensions/removeExtension';
import { addExtension } from '@Mutate/extensions/addExtension';

// types
import type { MatchUp, MatchUpStatusUnion } from '@Types/tournamentTypes';

export function writeExitScoreLines(
  match: MatchUp,
  { exitScoreLines: value, matchUpStatus }: { exitScoreLines?: string[] | null; matchUpStatus?: MatchUpStatusUnion },
) {
  if (!match.tieMatchUps) return;
  if (value === undefined && match.matchUpStatus === matchUpStatus && teamDecisionStands(matchUpStatus)) return;
  if (value) {
    addExtension({
      element: match,
      extension: { name, value: value.length ? value : { lineIds: value } },
      creationTime: false,
    });
  } else if (exitScoreLines(match)) {
    removeExtension({ element: match, name });
    if (!match.extensions?.length) delete match.extensions;
  }
}

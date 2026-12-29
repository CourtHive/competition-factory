import { exitScoreLines, EXIT_SCORE_LINES } from '@Query/matchUps/exitScoreLines';
import { tallyParticipantResults } from '@Query/matchUps/roundRobinTally/tallyParticipantResults';
import { withEntrantTallies } from '@Query/matchUps/roundRobinTally/entrantTallies';
import { createSubOrderMap } from '@Query/structure/createSubOrderMap';
import { annotateScoreSets } from '@Query/matchUps/addMatchUpContext';
import { validMatchUps } from '@Validators/validMatchUp';

// constants and types
import type { MatchUpStatusUnion, Score, TallyResult } from '@Types/tournamentTypes';
import { POLICY_TYPE_ROUND_ROBIN_TALLY } from '@Constants/policyConstants';
import type { MatchUpWrite, OutcomeView } from '../types';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from '../ops';

/**
 * A round robin group's tally after the call: the group re-tallied with the call's result in place, as v1's
 * `updateAssignmentParticipantResults` computes it, written through the reducer.
 */

/**
 * A dual's projected lines with the call's line holding its score as a round robin group's tally reads it: as
 * written, then annotated as hydration annotates it under the line's format (`annotateScoreSets`: a tiebreak-only set
 * read as 1-0), since v1 tallies the group's hydrated duals. A call that brings no score and blanks none leaves the
 * line the score it holds (`kept`), which the projection replaced with the call's (`getProjectedDualWinningSide`).
 */
export function writtenLine(
  tieMatchUps: HydratedMatchUp['tieMatchUps'],
  matchUpId: string,
  score?: Score,
  kept?: Score,
): HydratedMatchUp['tieMatchUps'] {
  return tieMatchUps?.map((tieMatchUp) => {
    if (tieMatchUp.matchUpId !== matchUpId) return tieMatchUp;
    const held = score ?? kept;
    const read = { ...tieMatchUp, score: held && structuredClone(held) };
    if (read.score?.sets?.length && read.matchUpFormat) annotateScoreSets(read, read.matchUpFormat);
    return read;
  });
}

/**
 * A round robin group's tally after the call, as v1's `updateAssignmentParticipantResults` computes it: the group's
 * matchUps with the call's result in place of the target's, tallied under the group's format and tally policy. Its
 * participant results are written by `writeAssignmentResults`, v1's writer, through the reducer. Undefined where v1 would
 * refuse the tally (a matchUp it cannot read), so the call abstains rather than plan what v1 refuses.
 */
export function groupTally(
  group: NonNullable<OutcomeView['group']>,
  call: {
    matchUpId: string;
    matchUpWrite: MatchUpWrite;
    keepsDecision?: boolean;
    recountsLines?: boolean;
    disableAutoCalc?: true | null;
    score?: Score;
    matchUpFormat?: string;
    tieMatchUps?: HydratedMatchUp['tieMatchUps'];
  },
): OutcomeOp[] | undefined {
  const matchUps = group.matchUps.map((matchUp) =>
    matchUp.matchUpId === call.matchUpId
      ? {
          ...tallyInput(matchUp, call.matchUpWrite.matchUpStatus),
          matchUpStatus: call.matchUpWrite.matchUpStatus as MatchUpStatusUnion,
          winningSide: call.matchUpWrite.winningSide as 1 | 2 | undefined,
          score: call.recountsLines ? call.score : (call.score ?? matchUp.score),
          // Switching to manual scoring changes which lines contribute on this very call.
          ...(call.disableAutoCalc !== undefined && { disableAutoCalc: !!call.disableAutoCalc }),
          ...(call.matchUpFormat ? { matchUpFormat: call.matchUpFormat } : {}),
          ...(call.tieMatchUps ? { tieMatchUps: call.tieMatchUps } : {}),
        }
      : matchUp,
  );
  if (!validMatchUps(matchUps)) return undefined;
  const { subOrderMap } = createSubOrderMap({ positionAssignments: group.positionAssignments });
  const result = matchUps.length
    ? tallyParticipantResults({
        policyDefinitions: group.policyDefinitions,
        matchUpFormat: group.matchUpFormat,
        subOrderMap,
        matchUps,
      })
    : undefined;
  if (result && 'error' in result && result.error) return undefined;
  const tallied =
    (result as { participantResults?: Record<string, TallyResult> } | undefined)?.participantResults ?? {};
  // an ad hoc roster tallies every entrant, as v1's `updateAssignmentParticipantResults` does (`tallyEveryEntrant`)
  const participantResults = group.adHoc
    ? withEntrantTallies({
        tallyPolicy: group.policyDefinitions?.[POLICY_TYPE_ROUND_ROBIN_TALLY],
        positionAssignments: group.positionAssignments,
        matchUpFormat: group.matchUpFormat,
        participantResults: tallied,
      })
    : tallied;
  // A changed line can break a standings tie without changing the dual winner.
  if (call.keepsDecision) {
    for (const result of Object.values(participantResults)) if (result.ties === undefined) delete result.ties;
  }
  const roster = group.roster ? { roster: group.roster } : {};
  return [{ op: 'setParticipantResults', structureId: group.structureId, participantResults, ...roster }];
}

// The projected tally must discard the old decision's list just as the stored write does.
function tallyInput(matchUp: HydratedMatchUp, status?: string) {
  if (!matchUp.tieMatchUps || status === matchUp.matchUpStatus || !exitScoreLines(matchUp)) return matchUp;
  const copy = { ...matchUp };
  Reflect.deleteProperty(copy, '_' + EXIT_SCORE_LINES);
  copy.extensions = copy.extensions?.filter((e) => e.name !== EXIT_SCORE_LINES);
  return copy;
}

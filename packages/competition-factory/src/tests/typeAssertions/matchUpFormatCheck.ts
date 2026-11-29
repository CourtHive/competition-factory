import type { checkMatchUpFormatApplication } from '@Mutate/matchUps/matchUpFormat/applyMatchUpFormat';
import type { tournamentEngine } from '../../index';

type Assert<T extends true> = T;
type IsAny<T> = 0 extends 1 & T ? true : false;
type MatchUpValue<T> = T extends { matchUp?: infer M } ? M : never;
type NoReturnedMatchUp<T> =
  IsAny<MatchUpValue<T>> extends true ? false : Exclude<MatchUpValue<T>, undefined> extends never ? true : false;

export type MatchUpFormatResults = [
  Assert<NoReturnedMatchUp<ReturnType<typeof tournamentEngine.setMatchUpStatus>>>,
  Assert<NoReturnedMatchUp<ReturnType<typeof tournamentEngine.removeMatchUpOutcome>>>,
  Assert<NoReturnedMatchUp<ReturnType<typeof tournamentEngine.enableTieAutoCalc>>>,
  Assert<NoReturnedMatchUp<ReturnType<typeof tournamentEngine.abandonTournamentMatchUps>>>,
];

export function formatCheckCompileChecks(result: ReturnType<typeof checkMatchUpFormatApplication>) {
  if (result.error) {
    const absent: undefined = result.matchUp;
    return absent;
  }
  return result.matchUp?.matchUpId;
}

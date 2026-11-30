import { governingSetFormat } from '@Helpers/matchUpFormatCode/numberedSets';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { MatchUp } from '@Types/tournamentTypes';

type MatchUpArg = {
  [key: string | number | symbol]: unknown;
} & MatchUp;

export function lastSetFormatIsTimed(inContextMatchUp: MatchUpArg): boolean {
  const { matchUpFormat, score } = inContextMatchUp;
  const lastSetNumber = score?.sets?.length;
  const matchUpScoringFormat: any = matchUpFormat && parse(matchUpFormat);
  const { bestOf } = matchUpScoringFormat ?? {};
  const isLastSet = bestOf && lastSetNumber === bestOf;
  const lastSetFormat = governingSetFormat(matchUpScoringFormat, lastSetNumber, isLastSet);
  return lastSetFormat?.timed || false;
}

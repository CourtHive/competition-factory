import { governingSetFormat } from '@Helpers/matchUpFormatCode/numberedSets';
import { checkSetIsComplete, getLeadingSide } from '@Helpers/matchUpFormatCode/setRules/setCompletion';
import { timedSetWinningSide } from '@Helpers/matchUpFormatCode/setRules/tiebreakAtRules';

// types
import type { ParsedFormat } from '@Helpers/matchUpFormatCode/parse';
import type { Set as SetType } from '@Types/tournamentTypes';

type GetSetWinningSideArgs = {
  matchUpScoringFormat: ParsedFormat | undefined;
  isTiebreakSet?: boolean;
  isDecidingSet?: boolean;
  isTimedSet?: boolean;
  setObject: SetType;
};

export function getSetWinningSide({
  matchUpScoringFormat,
  isDecidingSet,
  isTiebreakSet,
  isTimedSet,
  setObject,
}: GetSetWinningSideArgs) {
  if (!setObject) return undefined;
  const format = governingSetFormat(matchUpScoringFormat, setObject.setNumber, isDecidingSet);
  if (format?.timed && format.tiebreakFormat) return timedSetWinningSide(setObject, format.tiebreakFormat);
  const leadingSide = getLeadingSide({ set: setObject });
  const setIsComplete = checkSetIsComplete({
    matchUpScoringFormat,
    set: setObject,
    isDecidingSet,
    isTiebreakSet,
    isTimedSet,
  });
  return (setIsComplete && leadingSide) || undefined;
}

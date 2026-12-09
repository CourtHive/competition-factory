import { DOUBLES_MATCHUP } from '@Constants/matchUpTypes';
import type { ComparableTieFormat } from './compareTieFormats';

export function getTieFormatDesc(tieFormat?: ComparableTieFormat): {
  tieFormatName?: string;
  matchUpFormats?: string[];
  /** one descriptor per collection, `|`-joined; undefined for a tieFormat with no collectionDefinitions */
  tieFormatDesc?: string;
} {
  if (!tieFormat) return {};

  const matchUpFormats: string[] = [];

  const tieFormatName = tieFormat.tieFormatName;
  const tieFormatDesc = tieFormat.collectionDefinitions
    ?.map((def) => {
      const { matchUpType, matchUpFormat, matchUpCount, category, gender, matchUpTypeOptions } = def;

      // a collection may omit its matchUpFormat; only formats actually given are listed
      if (typeof matchUpFormat === 'string' && !matchUpFormats.includes(matchUpFormat))
        matchUpFormats.push(matchUpFormat);

      const ageCategoryCode = category?.ageCategoryCode;
      const unresolvedChoice = matchUpTypeOptions !== undefined && matchUpType === undefined;
      let matchUpTypeCode = matchUpType === DOUBLES_MATCHUP ? 'D' : 'S';
      if (unresolvedChoice) matchUpTypeCode = '?';
      const fields = [matchUpCount, matchUpTypeCode, ageCategoryCode, matchUpFormat, gender];
      // Preserve legacy descriptors exactly; choice declarations also participate in format identity.
      if (matchUpTypeOptions !== undefined) fields.push(`options:${JSON.stringify(matchUpTypeOptions)}`);
      return fields.join(';');
    })
    .join('|');
  return {
    tieFormatName: (tieFormat && tieFormatName) || 'UNNAMED',
    matchUpFormats,
    tieFormatDesc,
  };
}

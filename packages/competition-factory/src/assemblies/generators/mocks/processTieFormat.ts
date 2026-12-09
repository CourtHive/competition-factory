import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import tieFormatDefaults from '@Helpers/tieFormats/tieFormatDefaults';
import { coercedGender } from '@Helpers/coercedGender';
import { isGendered } from '@Validators/isGendered';
import { isMixed } from '@Validators/isMixed';
import { isObject } from '@Tools/objects';
import { UUID } from '@Tools/UUID';

// constants
import { FEMALE, MIXED, OTHER, MALE, ANY } from '@Constants/genderConstants';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import type { TieFormat } from '@Types/tournamentTypes';

type ProcessTieFormatArgs = {
  // a profile's tieFormat, as tests and catalogs write it; anything that is not an object takes the default
  tieFormat?: unknown;
  alternatesCount?: number;
  random?: () => number;
  drawSize: number;
};

export function processTieFormat(params: ProcessTieFormatArgs) {
  const { alternatesCount = 0, drawSize } = params;

  let maxDoublesCount = 0,
    maxSinglesCount = 0;

  let singlesMatchUpTotal = 0,
    doublesMatchUpTotal = 0;

  const categories: Record<string, unknown> = {};
  const genders = { [MALE]: 0, [FEMALE]: 0, [MIXED]: 0, [OTHER]: 0, [ANY]: 0 };

  // a profile's tieFormat is validated where it is applied, so here any of its parts may be missing
  const tieFormat: Partial<TieFormat> = isObject(params.tieFormat)
    ? (params.tieFormat as Partial<TieFormat>)
    : tieFormatDefaults();

  tieFormat?.collectionDefinitions?.filter(Boolean).forEach((collectionDefinition) => {
    // a collection without a matchUpCount is refused where the tieFormat is applied; it needs no players here
    const { category, collectionId, matchUpType, matchUpCount = 0, gender } = collectionDefinition;

    if (isGendered(gender)) {
      const coerced = coercedGender(gender) as keyof typeof genders | undefined;
      const required = matchUpCount * (matchUpType === DOUBLES ? 2 : 1);
      if (coerced && genders[coerced] < required) genders[coerced] = required;
    } else if (isMixed(gender)) {
      if (genders[MALE] < matchUpCount) genders[MALE] = matchUpCount;
      if (genders[FEMALE] < matchUpCount) genders[FEMALE] = matchUpCount;
    }

    if (category) {
      const categoryString = JSON.stringify(category);
      categories[categoryString] = category;
    }

    // ensure every collectionDefinition has a collectionId
    if (!collectionId) collectionDefinition.collectionId = UUID(undefined, params.random);

    if (isMatchUpEventType(DOUBLES)(matchUpType)) {
      const doublesCount = matchUpCount;
      doublesMatchUpTotal += matchUpCount;
      maxDoublesCount = Math.max(maxDoublesCount, doublesCount);
    }

    if (isMatchUpEventType(SINGLES)(matchUpType)) {
      const singlescount = matchUpCount;
      singlesMatchUpTotal += matchUpCount;
      maxSinglesCount = Math.max(maxSinglesCount, singlescount);
    }
  });

  // gendered lines are filled by different players, so a team needs at least the male and female places together
  // (two male and two female singles need four players, not the two the largest collection alone would give)
  const teamSize = Math.max(
    Object.keys(categories).length
      ? Math.max(singlesMatchUpTotal, doublesMatchUpTotal * 2)
      : Math.max(maxSinglesCount, maxDoublesCount * 2),
    genders[MALE] + genders[FEMALE],
  );
  const maxDoublesDraw = maxDoublesCount * (drawSize + alternatesCount);
  const maxSinglesDraw = maxSinglesCount * (drawSize + alternatesCount);

  return {
    maxDoublesDraw,
    maxSinglesDraw,
    teamSize,
    genders,
  };
}

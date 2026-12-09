import { validateMatchUpFormat, isWellFormedMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import { includesMatchUpEventType } from '@Helpers/matchUpEventTypes/includesMatchUpEventType';
import { validateCollectionValueProfiles } from '@Validators/validateCollectionValueProfiles';
import { tieFormatGenderValidityCheck } from '@Validators/tieFormatGenderValidityCheck';
import { categoryCanContain } from '@Helpers/categories/categoryCanContain';
import { categoryTypeRefusal } from '@Validators/categoryTypeRefusal';
import { matchUpTypeOptionsErrors } from '@Helpers/matchUpTypeOptions';
import { decorateResult } from '@Functions/global/decorateResult';
import { isConvertableInteger } from '@Tools/math';

// constants and types
import { INVALID_CATEGORY, INVALID_COLLECTION_DEFINITION, INVALID_OBJECT } from '@Constants/errorConditionConstants';
import { Category, CollectionDefinition, Event, EventTypeUnion, GenderUnion } from '@Types/tournamentTypes';
import { DOUBLES, HYBRID, SINGLES } from '@Constants/matchUpTypes';

type ValidateCollectionDefinitionArgs = {
  collectionDefinition: CollectionDefinition;
  referenceGender?: GenderUnion;
  referenceCategory?: Category;
  checkCollectionIds?: boolean;
  eventType?: EventTypeUnion;
  checkCategory?: boolean;
  checkGender?: boolean;
  /** the collection is being added, so its matchUpFormat must be valid for new use, not only readable */
  newUse?: boolean;
  allowResolvedMatchUpTypeOptions?: boolean;
  /** the tieFormat is being saved: refuse negative values (a stored tieFormat stays readable for scoring) */
  enforceValues?: boolean;
  event?: Event;
};
export function validateCollectionDefinition({
  checkCategory = true,
  collectionDefinition,
  checkCollectionIds,
  checkGender = true,
  referenceCategory,
  referenceGender,
  enforceValues,
  allowResolvedMatchUpTypeOptions,
  newUse,
  event,
}: ValidateCollectionDefinitionArgs) {
  referenceGender = referenceGender ?? event?.gender;
  const stack = 'validateCollectionDefinition';
  const errors: string[] = [];

  if (typeof collectionDefinition !== 'object') {
    errors.push(`collectionDefinition must be an object: ${collectionDefinition}`);
    return decorateResult({ result: { errors, error: INVALID_OBJECT }, stack });
  }

  const {
    collectionValueProfiles,
    collectionGroupNumber,
    collectionValue,
    collectionId,
    matchUpCount,
    matchUpFormat,
    matchUpValue,
    matchUpType,
    matchUpTypeOptions,
    category,
    gender,
  } = collectionDefinition;

  if (checkCollectionIds && typeof collectionId !== 'string') {
    // A published tie format carries no collectionIds — it cannot, since a
    // collectionId identifies a collection INSTANCE within a record. Say so, rather than leaving the
    // caller to infer it from a type complaint.
    errors.push(
      `collectionId is not type string: ${collectionId}. ` +
        'Mint collectionIds before validating (tools.UUIDS makes them) — a published tieFormat fixture carries none.',
    );
  }
  if (typeof matchUpCount !== 'number') {
    errors.push(`matchUpCount is not type number: ${matchUpCount}`);
  }
  if (matchUpType && !includesMatchUpEventType([SINGLES, DOUBLES, HYBRID], matchUpType)) {
    errors.push(`matchUpType must be SINGLES, DOUBLES, or HYBRID: ${matchUpType}`);
  }

  errors.push(
    ...matchUpTypeOptionsErrors(collectionDefinition, {
      newUse: !!(newUse || enforceValues),
      allowResolved: allowResolvedMatchUpTypeOptions,
    }),
  );

  errors.push(...valueErrors({ collectionDefinition, enforceValues }));

  if (matchUpValue && typeof matchUpValue !== 'number') {
    errors.push(`matchUpValue is not type number: ${matchUpValue}`);
  }
  if (collectionValue && typeof collectionValue !== 'number') {
    errors.push(`collectionValue is not type number: ${collectionValue}`);
  }
  if (collectionValueProfiles && matchUpCount) {
    const result = validateCollectionValueProfiles({
      collectionValueProfiles,
      matchUpCount,
    });
    if (result.errors) {
      errors.push(...result.errors);
    }
  }

  if (collectionGroupNumber && typeof collectionGroupNumber !== 'number') {
    errors.push(`collectionGroupNumber is not type number: ${collectionValue}`);
  }

  // a stored tieFormat is validated when it is read (team scoring, line-ups), so a format v1 accepted and
  // new use now refuses stays readable there (scoring engine spec § 12.8)
  if (matchUpFormat) errors.push(...matchUpFormatErrors(matchUpFormat, newUse));

  if (checkGender) {
    const types = Array.isArray(matchUpTypeOptions) ? matchUpTypeOptions : [matchUpType];
    const result = collectionGenderValidity({ types, referenceGender, gender });
    if (result.error) return decorateResult({ context: { referenceGender, gender }, result, stack });
  }

  // a category saved with a type outside its vocabulary is refused; a stored one is still read
  const categoryRefusal = newUse || enforceValues ? categoryTypeRefusal(category) : undefined;
  if (categoryRefusal) return decorateResult({ result: categoryRefusal, stack });

  if (checkCategory && referenceCategory && category) {
    const result = categoryCanContain({
      category: referenceCategory,
      childCategory: category,
    });
    if (!result.valid)
      return decorateResult({
        result: { error: INVALID_CATEGORY },
        context: result,
        stack,
      });
  }

  if (errors.length)
    return decorateResult({
      result: { errors, error: INVALID_COLLECTION_DEFINITION },
      stack,
    });

  return { valid: true };
}

/**
 * Exactly one way of valuing the collection's matchUps (scoring would otherwise silently prefer one), and,
 * when the tieFormat is being saved, no negative values.
 */
function valueErrors({
  collectionDefinition,
  enforceValues,
}: {
  collectionDefinition: CollectionDefinition;
  enforceValues?: boolean;
}): string[] {
  const { collectionValueProfiles, collectionValue, matchUpValue, scoreValue, setValue } = collectionDefinition;
  const errors: string[] = [];

  const declared = {
    collectionValueProfiles: !!collectionValueProfiles?.length,
    collectionValue: isConvertableInteger(collectionValue),
    matchUpValue: isConvertableInteger(matchUpValue),
    scoreValue: isConvertableInteger(scoreValue),
    setValue: isConvertableInteger(setValue),
  };
  const valueDeclarations = Object.entries(declared)
    .filter(([, isDeclared]) => isDeclared)
    .map(([key]) => key);

  if (!valueDeclarations.length) {
    errors.push(
      'Missing value definition for matchUps: one of matchUpValue, collectionValue, setValue, scoreValue, or collectionValueProfiles',
    );
  } else if (valueDeclarations.length > 1) {
    errors.push(`Conflicting value definitions for matchUps, only one is allowed: ${valueDeclarations.join(', ')}`);
  }

  if (!enforceValues) return errors;

  const negative = Object.entries({ matchUpValue, collectionValue, scoreValue, setValue }).filter(
    ([, value]) => typeof value === 'number' && value < 0,
  );
  for (const [key, value] of negative) errors.push(`${key} cannot be negative: ${value}`);
  for (const profile of collectionValueProfiles ?? []) {
    if (typeof profile?.matchUpValue === 'number' && profile.matchUpValue < 0) {
      errors.push(`line ${profile.collectionPosition} value cannot be negative: ${profile.matchUpValue}`);
    }
  }

  return errors;
}

/** Check every offered type, including those not currently selected. */
function collectionGenderValidity({
  types,
  referenceGender,
  gender,
}: {
  types: (string | undefined)[];
  referenceGender?: GenderUnion;
  gender?: GenderUnion;
}) {
  for (const matchUpType of types) {
    const result = tieFormatGenderValidityCheck({ matchUpType, referenceGender, gender });
    if (result.error) return result;
  }
  return { valid: true };
}

function matchUpFormatErrors(matchUpFormat: string, newUse?: boolean): string[] {
  const validation = newUse
    ? validateMatchUpFormat({ matchUpFormat })
    : { valid: isWellFormedMatchUpFormat({ matchUpFormat }), info: undefined };
  if (validation.valid) return [];
  const explanation = validation.info ? '. ' + validation.info : '';
  return [`Invalid matchUpFormat: ${matchUpFormat}${explanation}`];
}

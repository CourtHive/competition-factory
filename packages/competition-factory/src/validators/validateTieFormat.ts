import { getTieFormatValueTotal } from '@Helpers/tieFormats/calculateWinCriteria';
import { validateCollectionDefinition } from './validateCollectionDefinition';
import { decorateResult } from '@Functions/global/decorateResult';
import { isObject } from '@Tools/objects';
import { unique } from '@Tools/arrays';

// constants and types
import { GRAPH_MEASURES, SET_MEASURES, TALLY_MEASURES } from '@Constants/tallyMeasureConstants';
import { Category, CollectionDefinition, Event, GenderUnion } from '@Types/tournamentTypes';
import { INVALID_TIE_FORMAT } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

type ValidateTieFormatArgs = {
  checkCollectionIds?: boolean;
  enforceCategory?: boolean;
  enforceGender?: boolean;
  /**
   * The tieFormat is being SAVED (added to an event or draw, or modified): refuse negative values and a
   * valueGoal no side can reach. Off when a stored tieFormat is read for scoring or line-ups, so a record
   * saved before these rules still scores (refuse on save, but not on calculation).
   */
  enforceValues?: boolean;
  allowResolvedMatchUpTypeOptions?: boolean;
  gender?: GenderUnion;
  category?: Category;
  tieFormat?: any; // not using TieFormat type because incoming value is potentially invalid
  event?: Event;
};

export function validateTieFormat(params: ValidateTieFormatArgs): ResultType {
  const checkCategory = !!(params?.enforceCategory !== false && params?.category);
  const checkGender = !!(params?.enforceGender !== false && params?.gender);
  // DEFAULT ENFORCES. An id-less tieFormat used to be reported valid, so a consumer validating
  // directly got a false all-clear while every generated line carried `collectionId: null` and the
  // tie never scored. Opt out with `checkCollectionIds: false` where validation legitimately runs
  // BEFORE ids are minted — `checkTieFormat` is the one such caller.
  const checkCollectionIds = params?.checkCollectionIds !== false;
  const tieFormat = params?.tieFormat;
  const event = params?.event;

  const stack = 'validateTieFormat';
  const errors: string[] = [];

  const paramsCheck = checkParams({ ...params, stack });
  if (paramsCheck?.error) return paramsCheck;

  let aggregateValueImperative;
  // a collection that is not an object is reported as an error rather than read
  const validCollections = tieFormat.collectionDefinitions.every(
    (collectionDefinition: CollectionDefinition, index: number) => {
      if (!isObject(collectionDefinition)) {
        errors.push(`collectionDefinitions[${index}] must be an object: ${collectionDefinition}`);
        return false;
      }
      const { setValue, scoreValue, collectionValue } = collectionDefinition;
      if ((setValue || scoreValue) && !collectionValue) aggregateValueImperative = true;
      const { valid, errors: collectionDefinitionErrors } = validateCollectionDefinition({
        referenceCategory: params.category,
        referenceGender: params.gender,
        enforceValues: params.enforceValues,
        allowResolvedMatchUpTypeOptions: params.allowResolvedMatchUpTypeOptions,
        collectionDefinition,
        checkCollectionIds,
        checkCategory,
        checkGender,
        event,
      });

      if (valid) {
        return true;
      } else if (Array.isArray(collectionDefinitionErrors)) {
        errors.push(...collectionDefinitionErrors);
      }
      return false;
    },
  );

  const validWinCriteria =
    (typeof tieFormat.winCriteria?.valueGoal === 'number' &&
      tieFormat.winCriteria?.valueGoal > 0 &&
      !aggregateValueImperative) ||
    tieFormat.winCriteria?.aggregateValue;

  if (!(validWinCriteria || tieFormat.winCriteria?.aggregateValue)) {
    if (aggregateValueImperative) {
      errors.push('aggregateValue is required');
    } else {
      errors.push('Either non-zero valueGoal, or { aggregateValue: true } must be specified in winCriteria');
    }
    return decorateResult({
      context: { tieFormat, errors, aggregateValueImperative },
      result: { error: INVALID_TIE_FORMAT },
      stack,
    });
  }

  const valueGoal = tieFormat.winCriteria?.valueGoal;
  if (params.enforceValues && validCollections && typeof valueGoal === 'number') {
    const { valueTotal, aggregateValueImperative: unpredictable } = getTieFormatValueTotal({
      collectionGroups: tieFormat.collectionGroups,
      collectionDefinitions: tieFormat.collectionDefinitions,
    });
    if (!unpredictable && valueGoal > valueTotal) {
      errors.push(`valueGoal ${valueGoal} cannot be reached: the tie's matchUps are worth ${valueTotal} in total`);
    }
  }

  if (params.enforceValues) errors.push(...tieTallyDirectiveErrors(tieFormat.winCriteria?.tallyDirectives));

  const collectionIds: (string | undefined)[] = tieFormat.collectionDefinitions.map(
    (collectionDefinition?: CollectionDefinition | null) => collectionDefinition?.collectionId,
  );
  // a repeated collectionId is named in errors, so the refusal says which ids collide
  const duplicateIds = unique(collectionIds.filter((collectionId, i) => collectionIds.indexOf(collectionId) !== i));
  const uniqueCollectionIds = !checkCollectionIds || !duplicateIds.length;
  if (!uniqueCollectionIds) errors.push(`collectionIds must be unique: ${duplicateIds.join(', ')}`);

  const valid = validCollections && validWinCriteria && uniqueCollectionIds && !errors.length;

  const result = { valid, errors };
  if (!valid) {
    return decorateResult({
      result: { error: INVALID_TIE_FORMAT },
      context: { tieFormat, errors },
      stack,
    });
  }
  return result;
}

/** directive fields that scope or gate a group of more than two, or read inputs one tie does not carry */
const GROUP_ONLY_FIELDS = [
  'maxParticipants',
  'minParticipants',
  'groupTotals',
  'when',
  'minSample',
  'groupBy',
  'setKey',
];
/**
 * Attributes one tie cannot be read by: head-to-head (the tie is the only meeting, and has no winner), values from
 * outside the results, measures of the whole table, and points awarded by a tally policy the tie does not carry.
 */
const GROUP_ONLY_ATTRIBUTES = new Set([
  'headToHead',
  'external',
  'standingsPoints',
  'classificationPoints',
  ...GRAPH_MEASURES,
  ...SET_MEASURES,
]);

const ZERO_DIVISION = ['MAX', 'ZERO', 'SKIP'];

/**
 * A SAVED tieFormat's `winCriteria.tallyDirectives`: `true`, or an ordered array of directives naming a tally measure.
 * Refused where it is saved, never where a stored tie is scored: a directive that could only apply to a group of more
 * than two would be silently passed over when the one tie is read.
 */
function tieTallyDirectiveErrors(tallyDirectives: unknown): string[] {
  if (tallyDirectives === undefined || tallyDirectives === true) return [];
  if (!Array.isArray(tallyDirectives)) return ['winCriteria.tallyDirectives must be true or an array of directives'];
  return tallyDirectives.flatMap((directive, index) => {
    const label = `winCriteria.tallyDirectives[${index}]`;
    if (!isObject(directive) || typeof directive.attribute !== 'string') {
      return [`${label} must be an object with a string attribute`];
    }
    if (GROUP_ONLY_ATTRIBUTES.has(directive.attribute)) {
      return [`${label}: ${directive.attribute} cannot be read from one tie`];
    }
    if (!TALLY_MEASURES.includes(directive.attribute)) return [`${label}: unknown attribute ${directive.attribute}`];
    const errors = GROUP_ONLY_FIELDS.filter((field) => directive[field] !== undefined).map(
      (field) => `${label}: ${field} applies only to a group of more than two`,
    );
    if (directive.idsFilter) errors.push(`${label}: idsFilter applies only to a group of more than two`);
    if (directive.reversed !== undefined && typeof directive.reversed !== 'boolean') {
      errors.push(`${label}: reversed must be a boolean`);
    }
    if (directive.zeroDivision !== undefined && !ZERO_DIVISION.includes(directive.zeroDivision)) {
      errors.push(`${label}: zeroDivision must be one of ${ZERO_DIVISION.join(', ')}`);
    }
    return errors;
  });
}

function checkParams(params: ValidateTieFormatArgs & { stack: string }) {
  const { tieFormat, stack } = params;

  if (!params || !tieFormat || !isObject(tieFormat)) {
    return decorateResult({
      result: { error: INVALID_TIE_FORMAT },
      context: { tieFormat, message: 'tieformat must be an object' },
      stack,
    });
  }

  if (!isObject(tieFormat.winCriteria)) {
    return decorateResult({
      result: { error: INVALID_TIE_FORMAT },
      context: { tieFormat, message: 'tieformat.winCritiera must be an object' },
      stack,
    });
  }

  if (!Array.isArray(tieFormat.collectionDefinitions)) {
    return decorateResult({
      result: { error: INVALID_TIE_FORMAT },
      context: { tieFormat, message: 'collectionDefinitions must be an array' },
      stack,
    });
  }

  return { ...SUCCESS };
}

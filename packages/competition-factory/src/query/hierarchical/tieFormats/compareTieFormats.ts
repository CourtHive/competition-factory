import { getTieFormatDesc } from '@Query/hierarchical/tieFormats/getTieFormatDescription';
import { stringSort } from '@Functions/sorters/stringSort';
import { difference, unique } from '@Tools/arrays';
import { isConvertableInteger } from '@Tools/math';

// constants and types
import { CollectionValueProfile, TieFormat } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * A tieFormat as a JSON file (the catalogue's) holds it: the keys compared, with plain strings where the model has closed
 * unions and the collection ids optional. A `TieFormat` is one.
 */
export type ComparableTieFormat = {
  tieFormatName?: string;
  collectionDefinitions: {
    collectionId?: string;
    collectionName?: string;
    collectionOrder?: number;
    matchUpType?: string;
    matchUpFormat?: string;
    matchUpCount?: number;
    matchUpValue?: number;
    collectionValue?: number;
    setValue?: number;
    scoreValue?: number;
    collectionValueProfiles?: CollectionValueProfile[];
    category?: { ageCategoryCode?: string };
    gender?: string;
    matchUpTypeOptions?: string[];
  }[];
  collectionGroups?: unknown[];
};

type CompareTieFormatsArgs = {
  considerations?: { collectionName?: boolean; collectionOrder?: boolean };
  ancestor: TieFormat;
  descendant: ComparableTieFormat;
};

/** the value a set of collections carries, and the collections whose value is not given exactly one way */
export type CollectionsValue = {
  totalValue: number;
  totalMatchUps: number;
  invalidValues: { collectionId: string }[];
  assignmentValues: { valueKey: string; value: number | number[] | CollectionValueProfile[] }[];
};

/** what one side of a comparison has that the other does not */
export type TieFormatDifferences = {
  collectionIds: string[];
  collectionsValue: CollectionsValue;
  groupsCount: number;
};

export function compareTieFormats({ considerations = {}, descendant, ancestor }: CompareTieFormatsArgs): {
  matchUpFormatDifferences: string[];
  matchUpCountDifference: number;
  descendantDifferences: TieFormatDifferences;
  ancestorDifferences: TieFormatDifferences;
  orderDifference: boolean;
  valueDifference: number;
  nameDifference: boolean;
  descendantDesc?: string;
  ancestorDesc?: string;
  success: boolean;
  different: boolean;
  /** the collections without exactly one value assignment, or 0 when there are none */
  invalid: 0 | { collectionId: string }[];
} {
  const descendantDifferences = {} as TieFormatDifferences;
  const ancestorDifferences = {} as TieFormatDifferences;

  const { matchUpFormats: descendantMatchUpFormats, tieFormatDesc: descendantDesc } = getTieFormatDesc(descendant);

  const { matchUpFormats: ancestorMatchUpFormats, tieFormatDesc: ancestorDesc } = getTieFormatDesc(ancestor);

  const matchUpFormatDifferences = unique(
    (descendantMatchUpFormats ?? [])
      .filter((format) => !(ancestorMatchUpFormats ?? []).includes(format))
      .concat((ancestorMatchUpFormats ?? []).filter((format) => !(descendantMatchUpFormats ?? []).includes(format))),
  );

  const nameDifference = !!(
    considerations?.collectionName &&
    descendant.collectionDefinitions.map(({ collectionName }) => collectionName).join('|') !==
      ancestor.collectionDefinitions.map(({ collectionName }) => collectionName).join('|')
  );

  const orderDifference = !!(
    considerations?.collectionOrder &&
    descendant.collectionDefinitions.map(({ collectionOrder }) => collectionOrder).join('|') !==
      ancestor.collectionDefinitions.map(({ collectionOrder }) => collectionOrder).join('|')
  );

  const descendantCollectionDefinitions = keyCollectionDefinitions(descendant?.collectionDefinitions);
  const ancestorCollectionDefinitions = keyCollectionDefinitions(ancestor?.collectionDefinitions);

  descendantDifferences.collectionIds = difference(
    Object.keys(descendantCollectionDefinitions),
    Object.keys(ancestorCollectionDefinitions),
  );
  ancestorDifferences.collectionIds = difference(
    Object.keys(ancestorCollectionDefinitions),
    Object.keys(descendantCollectionDefinitions),
  );

  descendantDifferences.collectionsValue = getCollectionsValue(descendantCollectionDefinitions);
  ancestorDifferences.collectionsValue = getCollectionsValue(ancestorCollectionDefinitions);

  // TODO(B10): Two identical one-group formats report opposite nonzero group differences.
  descendantDifferences.groupsCount =
    ancestor?.collectionGroups?.length ?? (0 - (descendant?.collectionGroups?.length ?? 0) || 0);

  ancestorDifferences.groupsCount = descendantDifferences.groupsCount ? -1 * descendantDifferences.groupsCount : 0;

  const valueDifference =
    descendantDifferences.collectionsValue.totalValue - ancestorDifferences.collectionsValue.totalValue;
  const matchUpCountDifference =
    descendantDifferences.collectionsValue.totalMatchUps - ancestorDifferences.collectionsValue.totalMatchUps;

  const assignmentValuesCountDifference =
    ancestorDifferences.collectionsValue.assignmentValues.length !==
    descendantDifferences.collectionsValue.assignmentValues.length;

  const assignmentValuesDifference = ancestorDifferences.collectionsValue.assignmentValues.some((assignment, i) => {
    const comparisonAssignment = descendantDifferences.collectionsValue.assignmentValues[i];
    if (!comparisonAssignment) return true;

    if (assignment.valueKey !== comparisonAssignment.valueKey) return true;
    // TODO(B10): Equivalent position-value profiles are compared by array identity.
    if (assignment.value !== comparisonAssignment.value) return true;
    if (Array.isArray(assignment.value)) {
      return assignment.value.every((value, i) => (comparisonAssignment.value as typeof assignment.value)[i] === value);
    }

    return false;
  });

  // TODO(B10): Adding a collection group alone still reports that the formats are identical.
  const different =
    nameDifference ||
    orderDifference ||
    ancestorDesc !== descendantDesc ||
    assignmentValuesCountDifference ||
    assignmentValuesDifference ||
    valueDifference !== 0;

  const invalidValues = [
    ...ancestorDifferences.collectionsValue.invalidValues,
    ...descendantDifferences.collectionsValue.invalidValues,
  ];
  const invalid = invalidValues.length && invalidValues;

  return {
    matchUpFormatDifferences,
    matchUpCountDifference,
    descendantDifferences,
    ancestorDifferences,
    orderDifference,
    valueDifference,
    nameDifference,
    descendantDesc,
    ancestorDesc,
    ...SUCCESS,
    different,
    invalid,
  };
}

/**
 * Keys each collectionDefinition by its collectionId. A definition without one is keyed by its position,
 * `collectionDefinitions[index]`, so distinct id-less collections are compared individually rather than merged.
 */
function keyCollectionDefinitions(collectionDefinitions?: ComparableTieFormat['collectionDefinitions']) {
  return Object.fromEntries(
    (collectionDefinitions ?? []).map((collectionDefinition, index) => [
      collectionDefinition.collectionId ?? `collectionDefinitions[${index}]`,
      collectionDefinition,
    ]),
  );
}

function getCollectionsValue(definitions): CollectionsValue {
  const invalidValues: { collectionId: string }[] = [];
  const assignmentValues: CollectionsValue['assignmentValues'] = [];
  let totalMatchUps = 0;

  const collectionIds = Object.keys(definitions).sort(stringSort);
  const totalValue = collectionIds.reduce((total, collectionId) => {
    const collectionDefinition = definitions[collectionId];
    const { collectionValueProfiles, collectionValue, matchUpCount, matchUpValue, scoreValue, setValue } =
      collectionDefinition;

    const valueAssignments = {
      collectionValueProfiles,
      collectionValue,
      matchUpValue,
      scoreValue,
      setValue,
    };

    const valueKeys = (Object.keys(valueAssignments) as (keyof typeof valueAssignments)[]).filter(
      (key) =>
        ![undefined, null].includes(valueAssignments[key]) &&
        (!Array.isArray(valueAssignments[key]) || valueAssignments[key].length > 0),
    );
    if (valueKeys.length !== 1) invalidValues.push({ collectionId });

    const valueKey = valueKeys[0];
    if (valueKey) {
      const value =
        valueKey === 'collectionValueProfiles' ? Object.values(collectionValueProfiles) : valueAssignments[valueKey];
      assignmentValues.push({ valueKey, value });
    }

    // TODO(B10): A comparable collection without a match count makes its total and the count difference NaN.
    totalMatchUps += matchUpCount;

    // TODO(B10): A valid position profile stores matchUpValue. Summing its absent value field yields NaN.
    if (collectionValueProfiles?.length)
      return total + collectionValueProfiles.reduce((total: number, profile) => total + profile.value, 0);

    if (matchUpCount) {
      if (isConvertableInteger(matchUpValue)) return total + matchUpValue * matchUpCount;
      if (isConvertableInteger(scoreValue)) return total + scoreValue * matchUpCount;
      if (isConvertableInteger(setValue)) return total + setValue * matchUpCount;
      return total + collectionValue;
    }

    return total;
  }, 0);

  return { totalValue, totalMatchUps, invalidValues, assignmentValues };
}

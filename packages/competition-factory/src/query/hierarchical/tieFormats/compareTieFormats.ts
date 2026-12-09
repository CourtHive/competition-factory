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

  // how many more groups each side has than the other: zero for both when the counts match
  const groupsDelta = (descendant?.collectionGroups?.length ?? 0) - (ancestor?.collectionGroups?.length ?? 0);
  descendantDifferences.groupsCount = groupsDelta;
  ancestorDifferences.groupsCount = groupsDelta ? -groupsDelta : 0;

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
    // arrays (position profiles) are compared by content, so equivalent copies are not a difference
    return !sameAssignmentValue(assignment.value, comparisonAssignment.value);
  });

  // a group added to or removed from one side is a difference even when every collection is unchanged
  const different =
    groupsDelta !== 0 ||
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

function sameAssignmentValue(value: unknown, other: unknown): boolean {
  if (!Array.isArray(value) || !Array.isArray(other)) return value === other;
  if (value.length !== other.length) return false;
  return value.every((item, i) => {
    const otherItem = other[i];
    if (item && typeof item === 'object' && otherItem && typeof otherItem === 'object') {
      return item.collectionPosition === otherItem.collectionPosition && item.matchUpValue === otherItem.matchUpValue;
    }
    return item === otherItem;
  });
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

function getCollectionsValue(definitions: ReturnType<typeof keyCollectionDefinitions>): CollectionsValue {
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
        valueAssignments[key] != null && (!Array.isArray(valueAssignments[key]) || valueAssignments[key].length > 0),
    );
    if (valueKeys.length !== 1) invalidValues.push({ collectionId });

    const valueKey = valueKeys[0];
    if (valueKey) {
      // valueKeys holds only the keys whose value is given, so the value is never null here
      const value =
        valueKey === 'collectionValueProfiles'
          ? Object.values(collectionValueProfiles ?? [])
          : valueAssignments[valueKey];
      if (value != null) assignmentValues.push({ valueKey, value });
    }

    // a comparable collection may omit its count: it then contributes no matchUps
    totalMatchUps += matchUpCount ?? 0;

    // each position profile carries its value as matchUpValue
    if (collectionValueProfiles?.length)
      return (
        total +
        collectionValueProfiles.reduce(
          (total: number, profile: CollectionValueProfile) => total + (profile.matchUpValue ?? 0),
          0,
        )
      );

    if (matchUpCount) {
      // isConvertableInteger also admits an integer string, which multiplication coerces to its number
      if (isConvertableInteger(matchUpValue)) return total + Number(matchUpValue) * matchUpCount;
      if (isConvertableInteger(scoreValue)) return total + Number(scoreValue) * matchUpCount;
      if (isConvertableInteger(setValue)) return total + Number(setValue) * matchUpCount;
      // a collection given no value (reported in invalidValues) is worth nothing, as it is when scored
      return total + (collectionValue ?? 0);
    }

    return total;
  }, 0);

  return { totalValue, totalMatchUps, invalidValues, assignmentValues };
}

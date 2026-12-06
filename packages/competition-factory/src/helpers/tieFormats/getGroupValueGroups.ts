import { isConvertableInteger } from '@Tools/math';
import { ensureInt } from '@Tools/ensureInt';

import type { CollectionGroup } from '@Types/tournamentTypes';

export type GroupTieValues = Pick<CollectionGroup, 'groupValue' | 'winCriteria'> & {
  allGroupMatchUpsCompleted: boolean;
  matchUpsCount: number;
  sideWins: number[];
  values: number[];
};

type GetGroupValueGroupsArgs = {
  collectionGroups?: Partial<Pick<CollectionGroup, 'groupValue' | 'groupNumber' | 'winCriteria'>>[];
};
export function getGroupValueGroups({ collectionGroups = [] }: GetGroupValueGroupsArgs) {
  // set up to handle groupValue. Keyed by groupNumber from the tieFormat: a null prototype keeps a non-numeric key
  // ordinary (the value-group membership check below already only admits integers; CodeQL #247)
  const groupValueGroups: Record<number, GroupTieValues> = Object.assign(
    Object.create(null),
    ...collectionGroups
      .filter((group) => isConvertableInteger(group?.groupValue) && group?.groupNumber)
      .map((group) => ({
        [group.groupNumber!]: {
          ...group,
          allGroupMatchUpsCompleted: true,
          matchUpsCount: 0,
          sideWins: [0, 0],
          values: [0, 0],
        },
      })),
  );

  // must be coerced to numbers
  const groupValueNumbers = Object.keys(groupValueGroups).map((num) => ensureInt(num));

  return { groupValueGroups, groupValueNumbers };
}

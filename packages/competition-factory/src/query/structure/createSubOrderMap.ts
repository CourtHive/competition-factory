import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { instanceCount } from '@Tools/arrays';
import { xa } from '@Tools/extractAttributes';
import { ensureInt } from '@Tools/ensureInt';

// constants and types
import type { PositionAssignment } from '@Types/tournamentTypes';
import { PARTICIPANT_ID } from '@Constants/attributeConstants';
import { SUB_ORDER } from '@Constants/extensionConstants';

export function createSubOrderMap({ positionAssignments }: { positionAssignments?: PositionAssignment[] }) {
  const subOrderArray = (positionAssignments ?? [])
    .filter(xa(PARTICIPANT_ID))
    .map((assignment) => {
      const value = ensureInt(
        firstClassOrExtension({
          element: assignment,
          attribute: 'subOrder',
          name: SUB_ORDER,
        }),
      );
      const subOrder = !isNaN(value) && value;
      return subOrder && { participantId: assignment.participantId, subOrder };
    })
    .filter(Boolean) as { participantId: string; subOrder: number }[];

  // we only want subOrders that are unique, and we want them sorted and re-assigned to ordered values
  // TODO(B10): Unique subOrders 9 and 4 are returned unchanged despite the documented renumbering.
  const subOrders = subOrderArray.map(({ subOrder }) => subOrder);
  const subOrdersCount = instanceCount(subOrders);

  const subOrderMap = Object.assign(
    {},
    ...subOrderArray
      .filter(({ subOrder }) => subOrdersCount[subOrder] === 1)
      .map(({ participantId, subOrder }) => ({
        [participantId]: subOrder,
      })),
  );

  return { subOrderMap };
}

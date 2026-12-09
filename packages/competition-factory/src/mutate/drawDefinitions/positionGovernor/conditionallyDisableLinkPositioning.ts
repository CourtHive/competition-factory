import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';

// constants and types
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { DISABLE_LINKS } from '@Constants/extensionConstants';
import type { Structure } from '@Types/tournamentTypes';

type DisableLinkPositioningArgs = { drawPositions?: (number | undefined)[]; structure?: Structure };

export function conditionallyDisableLinkPositioning({ drawPositions, structure }: DisableLinkPositioningArgs) {
  if (!structure) return;
  if (!!structure.stage && [QUALIFYING, MAIN].includes(structure.stage) && structure.stageSequence === 1) {
    // positionActions are not disabled for first stage QUALIFYING and MAIN structures
    return;
  }
  const { positionAssignments } = getPositionAssignments({ structure });
  const relevantAssignments = positionAssignments?.filter(({ drawPosition }) => drawPositions?.includes(drawPosition));
  relevantAssignments?.forEach((assignment) => {
    setFirstClassOrExtension({
      element: assignment,
      attribute: 'disableLinks',
      name: DISABLE_LINKS,
      value: true,
    });
  });
}

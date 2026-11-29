import { removeLineUpSubstitutions } from '@Mutate/drawDefinitions/removeLineUpSubstitutions';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { LINEUPS } from '@Constants/extensionConstants';
import { planFieldWrite } from '@Mutate/planCommit';

import type { DrawDefinition } from '@Types/tournamentTypes';
import type { LineUp } from '@Types/factoryTypes';

/** The template map is borrowed by existing callers. Keep its identity when promoting a stored extension. */
export function planReplacementLineUp({
  drawDefinition,
  teamParticipantId,
  modifiedLineUp,
  writes,
}: {
  drawDefinition: DrawDefinition;
  teamParticipantId: string;
  modifiedLineUp: LineUp;
  writes: (() => void)[];
}) {
  const value = firstClassOrExtension({ element: drawDefinition, attribute: 'lineUps', name: LINEUPS }) ?? {};
  const lineUp = removeLineUpSubstitutions({ lineUp: modifiedLineUp });
  writes.push(planFieldWrite(value, teamParticipantId, lineUp));
  writes.push(planFieldWrite(drawDefinition, 'lineUps', value));
  const extensions = drawDefinition.extensions;
  const prior = extensions?.find((entry) => entry.name === LINEUPS);
  if (prior && extensions) {
    writes.push(
      planFieldWrite(
        drawDefinition,
        'extensions',
        extensions.filter((entry) => entry.name !== LINEUPS),
      ),
    );
  }
  return { ...value, [teamParticipantId]: lineUp };
}

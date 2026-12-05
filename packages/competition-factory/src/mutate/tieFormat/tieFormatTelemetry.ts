import { findExtension } from '@Helpers/extensions/findExtension';
import { addExtension } from '@Mutate/extensions/addExtension';

// constants
import type { CollectionDefinition, DrawDefinition } from '@Types/tournamentTypes';
import { TIE_FORMAT_MODIFICATIONS } from '@Constants/extensionConstants';
import type { PolicyDefinitions } from '@Types/factoryTypes';

export function tieFormatTelemetry({
  appliedPolicies,
  drawDefinition,
  auditData,
}: {
  appliedPolicies?: PolicyDefinitions;
  drawDefinition?: DrawDefinition;
  auditData: {
    action: string;
    eventId?: string;
    drawId?: string;
    structureId?: string;
    matchUpId?: string;
    collectionDefinition?: CollectionDefinition;
    collectionGroupNumber?: number;
    collectionId?: string;
  };
}) {
  // only apply telemetry if the policy is present
  if (!appliedPolicies?.audit?.[TIE_FORMAT_MODIFICATIONS]) return;

  const { extension } = findExtension({
    name: TIE_FORMAT_MODIFICATIONS,
    element: drawDefinition,
  });

  const updatedExtension = {
    value: Array.isArray(extension?.value) ? extension?.value.concat(auditData) : [auditData],
    name: TIE_FORMAT_MODIFICATIONS,
  };
  addExtension({ element: drawDefinition, extension: updatedExtension });
}

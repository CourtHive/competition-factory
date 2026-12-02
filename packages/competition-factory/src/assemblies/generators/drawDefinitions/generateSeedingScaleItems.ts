import { ErrorType, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { ScaleAttributes, ScaledEntry, ScaleItem } from '@Types/factoryTypes';
import { SEEDING } from '@Constants/scaleConstants';
import { Entry } from '@Types/tournamentTypes';
import { nowIso } from '@Tools/clock';

/** a participant's new SEEDING scale item; `scaleValue` is the seed number, absent for an unseeded entry */
export type ScaleItemsWithParticipantId = {
  participantId: string;
  scaleItems: (Omit<ScaleItem, 'scaleValue' | 'scaleDate'> & { scaleValue?: number; scaleDate: string })[];
};
type GenerateSeedingScaleItemsArgs = {
  scaleAttributes?: ScaleAttributes;
  scaledEntries: ScaledEntry[] | null;
  stageEntries: Entry[];
  seedsCount: number;
  scaleName?: string;
};
export function generateSeedingScaleItems({
  scaleAttributes,
  scaledEntries,
  stageEntries,
  seedsCount,
  scaleName,
}: GenerateSeedingScaleItemsArgs): {
  scaleItemsWithParticipantIds?: ScaleItemsWithParticipantId[];
  error?: ErrorType;
  info?: string;
} {
  if (!scaleAttributes) return { error: MISSING_VALUE, info: 'missing scaleAttributes' };

  const seededEntries = Object.assign(
    {},
    ...(scaledEntries ?? []).slice(0, seedsCount).map(({ participantId }, index) => ({ [participantId]: index + 1 })),
  );

  scaleName = scaleName || scaleAttributes.scaleName;
  if (!scaleName) return { error: MISSING_VALUE, info: 'missing scaleName' };
  const scaleDate = nowIso();

  const scaleItemsWithParticipantIds = stageEntries.map(({ participantId }) => {
    const scaleItem = {
      scaleValue: seededEntries[participantId],
      eventType: scaleAttributes.eventType,
      scaleType: SEEDING,
      scaleName,
      scaleDate,
    };
    return {
      scaleItems: [scaleItem],
      participantId,
    };
  });

  return { scaleItemsWithParticipantIds };
}

import { UUID } from '@Tools/UUID';

export function generateMatchUpId({
  roundPosition,
  roundNumber,
  idPrefix,
  uuids,
}: {
  roundPosition: number;
  roundNumber: number;
  idPrefix?: string;
  // Playoff generators can supply an empty slot after their source list runs out.
  uuids?: (string | undefined)[];
}) {
  return idPrefix ? `${idPrefix}-${roundNumber}-${roundPosition}` : uuids?.pop() || UUID();
}

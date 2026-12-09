import { takePooledId } from '@Tools/drawIdPools';
import { UUID } from '@Tools/UUID';

export function generateMatchUpId({
  roundPosition,
  roundNumber,
  idPrefix,
}: {
  roundPosition: number;
  roundNumber: number;
  idPrefix?: string;
}) {
  return idPrefix ? `${idPrefix}-${roundNumber}-${roundPosition}` : takePooledId('matchUp') || UUID();
}

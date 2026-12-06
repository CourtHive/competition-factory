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
  uuids?: string[];
}) {
  return idPrefix ? `${idPrefix}-${roundNumber}-${roundPosition}` : uuids?.pop() || UUID();
}

import type { TieFormat } from '@Types/tournamentTypes';

/**
 * The tieFormat an object holds inline, or the one its `tieFormatId` references. The reference is looked up in the
 * object's own `tieFormats`, then in the `registry`'s: `aggregateTieFormats` registers every format of an event,
 * including a draw's own, on the event, so a draw's reference is resolved with its event as the registry.
 */
export function getObjectTieFormat(
  obj?: { tieFormat?: TieFormat; tieFormatId?: string; tieFormats?: TieFormat[] },
  registry?: { tieFormats?: TieFormat[] },
): TieFormat | undefined {
  if (!obj) return;
  const { tieFormatId, tieFormats } = obj;
  if (obj.tieFormat) {
    return obj.tieFormat;
  } else if (tieFormatId) {
    const find = (list?: TieFormat[]) =>
      Array.isArray(list) ? list.find((tf) => tf.tieFormatId === tieFormatId) : undefined;
    return find(tieFormats) ?? find(registry?.tieFormats);
  }
  return undefined;
}

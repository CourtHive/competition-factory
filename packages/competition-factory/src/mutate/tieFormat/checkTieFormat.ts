import { validateTieFormat } from '@Validators/validateTieFormat';
import { takeUUID } from '@Tools/UUID';

// constants

import { INSUFFICIENT_UUIDS } from '@Constants/errorConditionConstants';

// types
import { CollectionDefinition, TieFormat } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

/** A tieFormat whose collections may not have their `collectionId`s yet: what this function exists to accept. */
export type UnmintedTieFormat = Omit<TieFormat, 'collectionDefinitions'> & {
  collectionDefinitions: (Omit<CollectionDefinition, 'collectionId'> & { collectionId?: string })[];
};

type CheckTieFormatArgs = {
  tieFormat: UnmintedTieFormat | TieFormat;
  uuids?: string[];
};
/**
 * Mint any missing `collectionId`s, in place.
 *
 * Internal: 7.x published it on the tieFormat governor as `mintCollectionIds`, and 8.0.0 removed that name, which
 * hid the validation below. A `collectionId` identifies a collection INSTANCE within a record, so a published tie
 * format cannot carry one — and since 7.0.0 `validateTieFormat` enforces their presence by default. Draw generation
 * and `addEvent` mint here before validating; a caller holding a hand-written or published tieFormat assigns the ids
 * itself (`tools.UUIDS`).
 *
 * Validates with `checkCollectionIds: false` on purpose: this runs BEFORE the ids exist.
 *
 * PASS `uuids` WHEN THE CALL RUNS ON BOTH SIDES. A client that mirrors the server runs every mutation twice — the
 * server applies it and acknowledges, then the client applies the same methods locally — so a mint that
 * calls `UUID()` on each side produces two different collectionIds for the same collection and the
 * two copies of the record diverge silently. Generate the pool once with `tools.UUIDS(count)`, send
 * it in the mutation params, and both sides mint identically. `takeUUID` returns
 * `INSUFFICIENT_UUIDS` rather than minting a fresh one when a supplied pool runs out, so the
 * mismatch surfaces as a conflict instead of becoming permanent.
 */
export function checkTieFormat({ tieFormat, uuids }: CheckTieFormatArgs): ResultType & { tieFormat?: TieFormat } {
  // the door through which a tieFormat enters an event or draw: a save, so value rules are enforced
  const result = validateTieFormat({
    checkCollectionIds: false,
    enforceValues: true,
    tieFormat,
  });
  if (result.error) return result;

  for (const collectionDefinition of tieFormat.collectionDefinitions) {
    if (collectionDefinition.collectionId) continue;
    const { uuid, error } = takeUUID({ uuids });
    if (error || !uuid) return { error: error ?? INSUFFICIENT_UUIDS };
    collectionDefinition.collectionId = uuid;
  }

  // Every collectionDefinition now carries a collectionId (the loop returns early otherwise), which is what
  // distinguishes a TieFormat from an UnmintedTieFormat.
  return { tieFormat: tieFormat as TieFormat };
}

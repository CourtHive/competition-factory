import { takePooledId } from '@Tools/drawIdPools';
import { generateRange } from '@Tools/arrays';
import { UUID } from '@Tools/UUID';

// constants and types
import { CollectionDefinition, MatchUp, TieFormat, TieScoreSourceEnum } from '@Types/tournamentTypes';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

type GenerateTieMatchUpsArgs = {
  tieFormat?: TieFormat;
  matchUp?: MatchUp;
  isMock?: boolean;
  uuids?: string[];
};
export function generateTieMatchUps({ matchUp, tieFormat, isMock, uuids }: GenerateTieMatchUpsArgs) {
  const { collectionDefinitions } = tieFormat ?? {};

  // scoreSource: REPORTED states the lines are unpopulated BY DESIGN — the competition publishes the team
  // result and never the per-line detail. Materializing empty line matchUps for such a tie stores rows that
  // can never be filled: for a federation season that is the majority of the record's weight, and every
  // consumer then has to distinguish "empty because unpublished" from "empty because unplayed".
  // The collectionDefinitions still DESCRIBE what was played; only the matchUps are not generated.
  if (tieFormat?.scoreSource === TieScoreSourceEnum.REPORTED) return { tieMatchUps: [] };

  const tieMatchUps = (collectionDefinitions ?? [])
    .map((collectionDefinition) => generateCollectionMatchUps({ matchUp, collectionDefinition, uuids, isMock }))
    .filter(Boolean)
    .flat();

  return { tieMatchUps };
}

type GenerateCollectionMatchUpsArgs = {
  collectionPositionOffset?: number;
  collectionDefinition: CollectionDefinition;
  matchUpsLimit?: number;
  matchUp?: MatchUp;
  isMock?: boolean;
  uuids?: string[];
};
export function generateCollectionMatchUps({
  collectionPositionOffset = 0,
  collectionDefinition,
  matchUpsLimit, // internal use allows generation of missing matchUps on "reset"
  matchUp,
  isMock,
  uuids,
}: GenerateCollectionMatchUpsArgs): MatchUp[] {
  const { matchUpCount, matchUpType, collectionId, processCodes } = collectionDefinition ?? {};

  const numberToGenerate = matchUpsLimit ?? matchUpCount ?? 0;

  const getMatchUpId = (index: number) => {
    if (!isMock && !matchUp?.isMock) return uuids?.pop() ?? takePooledId('matchUp') ?? UUID();
    const collectionId = collectionDefinition?.collectionId;
    // numbered by collection position, so lines added to a collection do not reuse the ids of those already there
    return uuids?.pop() ?? `${matchUp?.matchUpId}-${collectionId}-TMU-${collectionPositionOffset + index + 1}`;
  };

  return generateRange(0, numberToGenerate).map((index) => {
    const collectionPosition = collectionPositionOffset + index + 1;
    return {
      sides: [{ sideNumber: 1 }, { sideNumber: 2 }],
      matchUpId: getMatchUpId(index),
      matchUpStatus: TO_BE_PLAYED,
      collectionPosition,
      collectionId,
      // each line owns its list, so changing one line's codes leaves the collection and its siblings alone; a key with
      // no value is left out, not held as undefined
      ...(processCodes && { processCodes: [...processCodes] }),
      ...(matchUpType !== undefined && { matchUpType }),
      ...(isMock !== undefined && { isMock }),
    };
  });
}

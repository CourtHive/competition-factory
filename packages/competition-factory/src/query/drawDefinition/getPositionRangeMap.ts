import { getAvailablePlayoffProfiles, type AvailablePlayoffProfile } from './getAvailablePlayoffProfiles';
import { isString } from '@Tools/objects';

import type { PlayoffGroupConfig } from '@Validators/validatePlayoffGroups';
import type { DrawDefinition } from '@Types/tournamentTypes';

// constants
import { INVALID_VALUES, MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';

type PositionRange = NonNullable<AvailablePlayoffProfile['playoffFinishingPositionRanges']>[number];
type PositionRangeMap = { [finishingPosition: number]: PositionRange };

export function getPositionRangeMap({
  playoffGroups,
  drawDefinition,
  structureId,
}: {
  playoffGroups?: PlayoffGroupConfig[];
  drawDefinition?: DrawDefinition;
  structureId?: string;
}) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!isString(structureId) || !Array.isArray(playoffGroups)) {
    return { error: INVALID_VALUES };
  }

  const playoffGroupFinishingPostions = playoffGroups.map(({ finishingPositions }) => finishingPositions).flat();

  const availablePlayoffProfiles = getAvailablePlayoffProfiles({
    drawDefinition,
    structureId,
  });

  const playoffFinishingPositionRanges = availablePlayoffProfiles.playoffFinishingPositionRanges?.filter((r) =>
    playoffGroupFinishingPostions.includes(r.finishingPosition),
  );

  const positionRangeMap = playoffFinishingPositionRanges?.reduce<PositionRangeMap>((positionMap, positionDetail) => {
    positionMap[positionDetail.finishingPosition] = positionDetail;
    return positionMap;
  }, {});

  return { positionRangeMap };
}

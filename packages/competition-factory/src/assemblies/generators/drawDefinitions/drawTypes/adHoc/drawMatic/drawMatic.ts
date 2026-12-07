import { drawMaticRound, retiredRatingOption, DrawMaticRoundResult } from './generateDrawMaticRound';
import { storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { getAdHocRatings } from '@Query/participants/getAdHocRatings';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';
import { getParticipantIds } from './getParticipantIds';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { generateRange } from '@Tools/arrays';

// constants and types
import { INVALID_DRAW_DEFINITION, INVALID_VALUES, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { DrawMaticArgs, ResultType, ScaleItem } from '@Types/factoryTypes';
import { stageOrder } from '@Constants/drawDefinitionConstants';
import { Structure, MatchUp } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';

/** each round generated, with its iteration and how many matchUps it added */
type DrawMaticRoundResults = (Omit<DrawMaticRoundResult, 'matchUps'> & { iteration: number; matchUpsCount?: number })[];

export function drawMatic(
  params: DrawMaticArgs,
): ResultType & { matchUps?: MatchUp[]; roundResults?: DrawMaticRoundResults } {
  const refusal = retiredRatingOption(params);
  if (refusal) return refusal;
  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal(params);
  if (storedRefusal) return storedRefusal;
  const paramsCheck = checkParams(params);
  if (paramsCheck?.error) return paramsCheck;

  const idsResult = getParticipantIds(params);
  if (idsResult.error) return idsResult;

  const structureResult = getAdHocStructure(params);
  if (structureResult.error) return structureResult;

  const adHocRatings = getAdHocRatings({ ...params, adHocRatings: { ...params.adHocRatings } });
  const priorRatings: Record<string, ScaleItem> = Object.create(null);

  const isMock = params.tournamentRecord?.isMock ?? params.isMock;
  const eventType = params.eventType ?? params.event?.eventType;
  const matchUps: MatchUp[] = [];
  const roundResults: DrawMaticRoundResults = [];
  let roundNumber;

  for (const iteration of generateRange(1, (params.roundsCount ?? 1) + 1)) {
    const result = drawMaticRound(
      {
        ...params,
        participantIds: idsResult.participantIds,
        structure: structureResult.structure,
        ignoreLastRoundNumber: true,
        iterationMatchUps: matchUps,
        adHocRatings,
        roundNumber,
        eventType,
        isMock,
      },
      priorRatings,
    );
    if (result.error) return result;

    const { matchUps: roundMatchUps, ...roundResult } = result;
    if (roundResult.ratingChanges) Object.assign(priorRatings, roundResult.ratingChanges);
    if (roundResult.modifiedScaleValues) Object.assign(adHocRatings, roundResult.modifiedScaleValues);
    roundResults.push({ ...roundResult, iteration, matchUpsCount: roundMatchUps?.length });
    roundNumber = (roundResult?.roundNumber ?? 1) + 1;
    if (roundMatchUps?.length) {
      matchUps.push(...roundMatchUps);
    }
  }

  return { ...SUCCESS, matchUps, roundResults };
}

function getAdHocStructure(params: DrawMaticArgs): ResultType & { structure?: Structure } {
  const drawDefinition = params.drawDefinition;
  // if no structureId is specified find the latest AD_HOC stage which has matchUps
  const targetStructure = drawDefinition?.structures
    ?.filter((structure) => structure.stageSequence === 1)
    ?.reduce<Structure | undefined>((targetStructure, structure) => {
      const orderNumber = structure.stage ? stageOrder[structure.stage] : undefined;
      const structureIsAdHoc = isAdHoc({ structure });

      if (!structureIsAdHoc || orderNumber === undefined) return targetStructure;
      // the first ad hoc structure found qualifies whatever its stage; a later one replaces it only from a later stage
      const targetOrder = targetStructure && stageOrder[targetStructure.stage as keyof typeof stageOrder];
      return targetOrder === undefined || orderNumber > targetOrder ? structure : targetStructure;
    }, undefined);

  const structure = drawDefinition?.structures?.find(
    (structure) => structure.structureId === (params.structureId ?? targetStructure?.structureId),
  );
  if (!structure) return { error: STRUCTURE_NOT_FOUND };

  // an AD_HOC structure is one that has no child structures and in which no matchUps have roundPosition
  const structureIsAdHoc = isAdHoc({ structure });
  if (!structureIsAdHoc) return { error: INVALID_DRAW_DEFINITION };

  return { structure };
}

function checkParams(params: DrawMaticArgs) {
  // a count of rounds is a whole number; 0 asks for no rounds, and anything else malformed is refused
  const { roundsCount } = params;
  if (roundsCount != null && (!Number.isInteger(roundsCount) || roundsCount < 0)) {
    return { error: INVALID_VALUES, info: 'roundsCount must be a whole number' };
  }

  // null is an object to typeof, and is no draw
  if (!params.drawDefinition || typeof params.drawDefinition !== 'object') {
    return { error: INVALID_DRAW_DEFINITION };
  }

  // When structureId is provided, skip drawType check — the target structure
  // will be validated as ad-hoc later. This supports AD_HOC voluntary consolation
  // structures within non-AD_HOC draws (e.g., ROUND_ROBIN main + AD_HOC consolation).
  if (!params.structureId && params.drawDefinition.drawType && !isAdHocType(params.drawDefinition.drawType)) {
    return { error: INVALID_DRAW_DEFINITION };
  }

  if (
    !Array.isArray(params.drawDefinition?.entries) &&
    params.participantIds &&
    !Array.isArray(params.participantIds)
  ) {
    return { error: INVALID_VALUES, info: 'Missing Entries' };
  }

  return { error: undefined };
}

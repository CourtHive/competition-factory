import { nonTeamTieFormatRefusal, storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { getStageDrawPositionsCount } from '@Query/drawDefinition/getStageDrawPositions';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { generateDrawStructuresAndLinks } from './generateDrawStructuresAndLinks';
import { generateTieMatchUps } from '@Helpers/drawTopology/templates/tieMatchUps';
import { topologyVersion } from '@Helpers/drawTopology/topologyVersion';
import { decorateResult } from '@Functions/global/decorateResult';
import { checkTieFormat } from '@Mutate/tieFormat/checkTieFormat';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { withDraftWrites } from '@Global/state/withDraftWrites';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { definedAttributes } from '@Tools/definedAttributes';
import { getMatchUpId } from '@Functions/global/extractors';
import { addGoesTo } from '@Query/matchUps/addGoesTo';
import { drawIdPoolsRefusal, withDrawIdPools } from '@Tools/drawIdPools';
import { cloneData } from '@Tools/cloneState';

// constants and types
import { GenerateDrawDefinitionArgs, PolicyDefinitions, MatchUpsMap, ResultType } from '@Types/factoryTypes';
import { INVALID_VALUES, MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { MAIN } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { HydratedMatchUp } from '@Types/hydrated';
import type { DrawIdPools } from '@Tools/drawIdPools';
import {
  DrawDefinition,
  DrawLink,
  Event,
  MatchUp,
  Structure,
  TieFormat,
  Tournament,
  EventTypeUnion,
} from '@Types/tournamentTypes';

type GenerateDrawTypeAndModify = DrawIdPools & {
  /** the pool collection ids are drawn from when the tieFormat's collections have none */
  tieFormatUuids?: string[];
  policyDefinitions?: PolicyDefinitions;
  appliedPolicies?: PolicyDefinitions;
  finishingPositionLimit?: number;
  tournamentRecord?: Tournament;
  matchUpType?: EventTypeUnion;
  drawDefinition: DrawDefinition;
  drawTypeCoercion?: boolean | number;
  qualifyingOnly?: boolean;
  qualifiersCount?: number;
  stageSequence?: number;
  matchUpFormat?: string;
  structureOptions?: GenerateDrawDefinitionArgs['structureOptions'];
  tieFormat?: TieFormat;
  drawType?: string;
  drawSize?: number;
  feedPolicy?: PolicyDefinitions['feedIn'];
  isMock?: boolean;
  event?: Event;
};

type GeneratedTopology = ResultType & {
  baseTopology?: string;
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition?: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  structures?: Structure[];
  matchUps?: MatchUp[];
  links?: DrawLink[];
  success?: boolean;
};
export function generateDrawTypeAndModifyDrawDefinition(params: GenerateDrawTypeAndModify): GeneratedTopology {
  if (params && Object.hasOwn(params, 'modifyOriginal')) {
    return {
      error: INVALID_VALUES,
      info: 'modifyOriginal was retired; use applyGeneratedDrawTopology to store the topology',
    };
  }
  // structure, matchUp and collection ids come from their own pools, sized for what is generated: a short pool refuses
  const poolsRefusal = drawIdPoolsRefusal(params);
  if (poolsRefusal) return decorateResult({ result: poolsRefusal, stack: 'generateDrawTypeAndModifyDrawDefinition' });
  const result = withDrawIdPools(params, () =>
    generateDrawTopologyDraft({
      ...params,
      tieFormatUuids: params?.tieFormatUuids?.slice(),
      structureOptions: cloneData(params?.structureOptions),
      feedPolicy: cloneData(params?.feedPolicy),
      policyDefinitions: cloneData(params?.policyDefinitions),
      appliedPolicies: cloneData(params?.appliedPolicies),
    }),
  );
  if (result.error || !params?.drawDefinition) return result;
  return { ...result, baseTopology: topologyVersion(params.drawDefinition) };
}

/** Nested in a draw generation that opened the id pools (`withDrawIdPools`), and its `tieFormatUuids` copy. */
export function generateDrawTopologyDraft(options: GenerateDrawTypeAndModify): GeneratedTopology {
  return withDraftWrites(() => buildTopology({ ...options }));
}

function buildTopology(params: GenerateDrawTypeAndModify): GeneratedTopology {
  const { isMock } = params;

  const stack = 'generateDrawTypeAndModifyDrawDefinition';

  if (!params.drawDefinition)
    return decorateResult({
      result: { error: MISSING_DRAW_DEFINITION },
      stack,
    });

  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal(params);
  if (storedRefusal) return decorateResult({ result: storedRefusal, stack });
  const drawDefinition = cloneData(params.drawDefinition);
  params.drawDefinition = drawDefinition;

  let { tieFormat, matchUpType } = params;
  const typeRefusal = nonTeamTieFormatRefusal(
    { tieFormat },
    undefined,
    matchUpType ?? drawDefinition.matchUpType ?? params.event?.eventType,
  );
  if (typeRefusal) return decorateResult({ result: typeRefusal, stack });
  if (tieFormat) {
    const result = validateTieFormat({ tieFormat, enforceValues: true });
    if (result.error) return result;
  }

  tieFormat = cloneData(tieFormat ?? resolveTieFormat({ drawDefinition })?.tieFormat);

  // mint any missing collectionIds. A published tie format carries none — it cannot,
  // since a collectionId identifies a collection INSTANCE within a record — and without them every
  // generated line carries `collectionId: null`, cannot be attributed to its collection, and the tie
  // never scores. Safe to mint in place: the clone above already detached this from the caller.
  if (tieFormat) {
    // `params.tieFormatUuids` is threaded in so the mint is identical on client and server — see
    // checkTieFormat's note. Without a pool it still mints, which is the pre-7.0.0 behaviour.
    const collectionIdResult = checkTieFormat({ tieFormat, uuids: params.tieFormatUuids });
    if (collectionIdResult.error) return collectionIdResult;
  }
  matchUpType = matchUpType ?? (drawDefinition.matchUpType || SINGLES);
  params.tieFormat = tieFormat;
  params.matchUpType = matchUpType;

  const mainStageDrawPositionsCount = getStageDrawPositionsCount({
    drawDefinition,
    stage: MAIN,
  });
  params.drawSize = params.drawSize ?? mainStageDrawPositionsCount;

  // drawSize is now derived from generated structures, not entryProfile

  const existingMatchUpIds = new Set(
    getMatchUpsMap({
      drawDefinition,
    }).drawMatchUps.map(getMatchUpId),
  );

  const result = generateDrawStructuresAndLinks(params);
  if (result.error) {
    return decorateResult({ result, stack });
  }

  const { structures, links } = result;
  drawDefinition.structures = structures;
  drawDefinition.links = links;

  const drawSize = params.drawSize ?? mainStageDrawPositionsCount;

  Object.assign(params, definedAttributes({ drawSize, matchUpType, tieFormat }));

  const { matchUps, matchUpsMap } = getAllDrawMatchUps({ drawDefinition });

  if (tieFormat) {
    // if there were exiting matchUps, exclude them from this step
    matchUps?.forEach((matchUp) => {
      if (!existingMatchUpIds.has(matchUp.matchUpId)) {
        const { tieMatchUps } = generateTieMatchUps({ tieFormat, matchUp, isMock });
        Object.assign(matchUp, { tieMatchUps, matchUpType });
      }
    });
  }

  const { inContextDrawMatchUps } = addGoesTo({ drawDefinition, matchUpsMap });

  return {
    inContextDrawMatchUps,
    drawDefinition,
    matchUpsMap,
    ...SUCCESS,
    structures,
    matchUps,
    links,
  };
}

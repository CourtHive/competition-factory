import { generateRoundRobinWithPlayOff } from './drawTypes/roundRobin/generateRoundRobinWithPlayoff';
import { firstRoundLoserConsolation } from './drawTypes/firstRoundLoserConsolation';
import structureTemplate from '@Helpers/drawTopology/templates/structureTemplate';
import { feedInMatchUps, isValidFeedRoundsProfile } from './feedInMatchUps';
import { generateDoubleElimination } from './drawTypes/doubleEliminattion';
import { generateCurtisConsolation } from './drawTypes/curtisConsolation';
import { generatePlayoffStructures } from './drawTypes/playoffStructures';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { generateRoundRobin } from './drawTypes/roundRobin/roundRobin';
import { generateAdaptiveStructures } from './drawTypes/adaptiveDraw';
import { customLuckyDraw } from './drawTypes/customLuckyDraw';
import { generatePagePlayoff } from './drawTypes/pagePlayoff';
import { feedInChampionship } from './drawTypes/feedInChamp';
import { treeMatchUps } from './drawTypes/eliminationTree';
import { luckyDraw } from './drawTypes/luckyDraw';
import { constantToString } from '@Tools/strings';

// constants and types
import type { PlayoffAttributes, PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import type { DrawLink, StageTypeUnion, Structure } from '@Types/tournamentTypes';
import { ErrorType, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_FEED_IN } from '@Constants/policyConstants';
import { SUCCESS } from '@Constants/resultConstants';

// prettier-ignore
import {
  MAIN, PLAY_OFF, FICQF, FICSF, MFIC, AD_HOC, CURTIS, FICR16, COMPASS, LADDER,
  PAGE_PLAYOFF, PLAYOFF, OLYMPIC, FEED_IN, ROUND_ROBIN,
  COMPASS_ATTRIBUTES, OLYMPIC_ATTRIBUTES, ADAPTIVE_ATTRIBUTES, ADAPTIVE, SWISS,
  SINGLE_ELIMINATION, DOUBLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  ROUND_ROBIN_WITH_PLAYOFF,
  FEED_IN_CHAMPIONSHIP,
  WIN_RATIO,
  LUCKY_DRAW,
} from '@Constants/drawDefinitionConstants';

/**
 * One params object is passed to every draw type's generator, so it is each of their args at once; with what
 * getGenerators reads itself. The playoff generators take their stage, childStage, roundOffsetLimit and
 * playoffAttributes from getGenerators, which defaults the stage to MAIN.
 */
type GeneratorArgs = Parameters<typeof generateRoundRobinWithPlayOff>[0] &
  Parameters<typeof firstRoundLoserConsolation>[0] &
  Parameters<typeof generateDoubleElimination>[0] &
  Parameters<typeof generateCurtisConsolation>[0] &
  Parameters<typeof feedInChampionship>[0] &
  Parameters<typeof generateRoundRobin>[0] &
  Parameters<typeof generatePagePlayoff>[0] &
  Parameters<typeof customLuckyDraw>[0] &
  Parameters<typeof treeMatchUps>[0] &
  Parameters<typeof luckyDraw>[0] &
  Omit<
    Parameters<typeof generateAdaptiveStructures>[0],
    'stage' | 'childStage' | 'roundOffsetLimit' | 'playoffAttributes'
  > &
  Omit<
    Parameters<typeof generatePlayoffStructures>[0],
    'stage' | 'childStage' | 'roundOffsetLimit' | 'playoffAttributes'
  >;

export type GetGeneratorsArgs = GeneratorArgs &
  Parameters<typeof getAppliedPolicies>[0] & {
    structureOptions?: { feedRoundsProfile?: number[] };
    playoffAttributes?: PlayoffAttributes;
    policyDefinitions?: PolicyDefinitions;
    roundOffsetLimit?: number;
    roundProfile?: unknown;
    skipRounds?: number;
    stage?: StageTypeUnion;
  };

type GeneratorResult = ResultType & { structures?: Structure[]; links?: DrawLink[] };

export function getGenerators(params: GetGeneratorsArgs): {
  generators?: Record<string, () => GeneratorResult>;
  error?: ErrorType;
} {
  const { playoffAttributes, stageSequence = 1, stage = MAIN, tieFormat, matchUpType, drawSize, uuids } = params;

  const getPrefixedStructureId = () => {
    if (!params.isMock && !params.idPrefix) return undefined;
    // without a draw there is no drawId to prefix the structureId with
    const drawId = params.drawDefinition?.drawId;
    return drawId ? `${drawId}-s-0` : undefined;
  };
  const structureId = params.structureId || getPrefixedStructureId() || uuids?.pop();

  // the lookup returns its policies under `appliedPolicies`, the same shape the caller passes
  const appliedPolicies = params.appliedPolicies ?? getAppliedPolicies(params).appliedPolicies;
  const feedPolicy = params.policyDefinitions?.[POLICY_TYPE_FEED_IN] ?? appliedPolicies?.[POLICY_TYPE_FEED_IN];

  // disable feeding from MAIN final unless policy specifies
  params.skipRounds = params.skipRounds || (drawSize <= 4 && (feedPolicy?.feedFromMainFinal ? 0 : 1)) || 0;

  const structureName = params.structureName ?? playoffAttributes?.['0']?.name ?? constantToString(MAIN);

  const singleElimination = () => {
    const { matchUps, error, info } = treeMatchUps(params);
    if (error) return { error, info };
    const structure = structureTemplate({
      stageSequence,
      structureName,
      matchUpType,
      structureId,
      tieFormat,
      matchUps,
      stage,
    });

    return { structures: [structure], links: [], ...SUCCESS };
  };

  const generators = {
    [AD_HOC]: () => {
      const structure = structureTemplate({
        finishingPosition: WIN_RATIO,
        stageSequence,
        structureName,
        matchUps: [],
        matchUpType,
        structureId,
        stage,
      });

      return { structures: [structure], links: [], ...SUCCESS };
    },
    [LADDER]: () => {
      const structure = structureTemplate({
        finishingPosition: WIN_RATIO,
        stageSequence,
        structureName,
        matchUps: [],
        matchUpType,
        structureId,
        stage,
      });

      // A ladder generates NO matchUps — every one is created later by `issueChallenge` — and NO
      // positionAssignments either: its list is a standing, not a roster (`isAdHocRoster`).
      //
      // A ladder drawPosition is a RANK, not a slot. Pre-creating `drawSize` empty positions
      // would put phantom ranks 1..n at the TOP of the standing and seat the first
      // real member below all of them, because `addLadderParticipant` appends after the highest
      // existing position. Rank 1 would belong to nobody.
      //
      // So the standing starts empty and members are seated by `addLadderParticipant`, which is
      // also the only thing that can rank them: `drawSize` and entry order are not a ranking.

      return { structures: [structure], links: [], ...SUCCESS };
    },
    [SWISS]: () => {
      const structure = structureTemplate({
        finishingPosition: WIN_RATIO,
        stageSequence,
        structureName,
        matchUps: [],
        matchUpType,
        structureId,
        stage,
      });

      // A SWISS list is a roster, not seats: its entries, one per entrant and one per seat reserved for a qualifier,
      // are written once the entries are known (`prepareStage`, `writeAdHocRoster`), with no drawPosition numbers

      return { structures: [structure], links: [], ...SUCCESS };
    },
    [LUCKY_DRAW]: () => {
      // An explicit per-round matchUp-count profile turns the default
      // ceil-halving cascade into the deterministic variant. The profile
      // is persisted as a structure extension so advancement-time queries
      // can derive `requiredLuckyLoserCount` per transition. When absent,
      // the standard halving generator runs unchanged.
      if (params.roundProfile) {
        const { matchUps, roundProfile, error, info } = customLuckyDraw(params);
        if (error) return { error, info };

        const structure = structureTemplate({
          stageSequence,
          structureName,
          matchUpType,
          structureId,
          matchUps,
          stage,
        });

        if (roundProfile) {
          structure.extensions = [{ name: 'customRoundProfile', value: roundProfile }];
        }

        return { structures: [structure], links: [], ...SUCCESS };
      }

      const lucky = luckyDraw(params);
      if ('error' in lucky && lucky.error) return { error: lucky.error, info: lucky.info };
      const { matchUps } = lucky;
      const structure = structureTemplate({
        stageSequence,
        structureName,
        matchUpType,
        structureId,
        matchUps,
        stage,
      });

      return { structures: [structure], links: [], ...SUCCESS };
    },
    [SINGLE_ELIMINATION]: () => singleElimination(),
    [DOUBLE_ELIMINATION]: () => generateDoubleElimination(params),
    [COMPASS]: () =>
      generatePlayoffStructures({
        ...params,
        childStage: PLAY_OFF,
        roundOffsetLimit: 3,
        playoffAttributes: playoffAttributes ?? COMPASS_ATTRIBUTES,
      }),
    [OLYMPIC]: () =>
      generatePlayoffStructures({
        ...params,
        childStage: PLAY_OFF,
        roundOffsetLimit: 2,
        playoffAttributes: playoffAttributes ?? OLYMPIC_ATTRIBUTES,
      }),
    [ADAPTIVE]: () =>
      generateAdaptiveStructures({
        ...params,
        childStage: PLAY_OFF,
        roundOffsetLimit: params.roundOffsetLimit ?? 3,
        playoffAttributes: playoffAttributes ?? ADAPTIVE_ATTRIBUTES,
      }),
    [PAGE_PLAYOFF]: () => generatePagePlayoff(params),
    [PLAYOFF]: () => {
      return generatePlayoffStructures({ ...params, childStage: PLAY_OFF });
    },

    [FEED_IN]: () => {
      // the rounds its fed positions enter, when not the default: a 48 as [8, 8] enters 8 at R3 and 8 at R4, so seeds
      // take the latest round and qualifiers routed to R3 the one before
      const feedRoundsProfile = params.structureOptions?.feedRoundsProfile;
      if (feedRoundsProfile && !isValidFeedRoundsProfile({ drawSize, feedRoundsProfile }))
        return { error: INVALID_VALUES, info: 'feedRoundsProfile does not describe a FEED_IN draw of drawSize' };
      const { matchUps } = feedInMatchUps({ drawSize, feedRoundsProfile, uuids, matchUpType });

      const structure = structureTemplate({
        stageSequence,
        structureName,
        matchUpType,
        structureId,
        stage: MAIN,
        tieFormat,
        matchUps,
      });

      return { structures: [structure], links: [], ...SUCCESS };
    },
    [FIRST_ROUND_LOSER_CONSOLATION]: () => firstRoundLoserConsolation(params),
    [FIRST_MATCH_LOSER_CONSOLATION]: () => feedInChampionship({ ...params, feedRounds: 1, fmlc: true }),
    [MFIC]: () => feedInChampionship({ ...params, feedRounds: 1 }),
    [FICSF]: () => feedInChampionship({ ...params, feedsFromFinal: 1 }),
    [FICQF]: () => feedInChampionship({ ...params, feedsFromFinal: 2 }),
    [FICR16]: () => feedInChampionship({ ...params, feedsFromFinal: 3 }),
    [FEED_IN_CHAMPIONSHIP]: () => feedInChampionship(params),
    [CURTIS]: () => generateCurtisConsolation(params),
    [ROUND_ROBIN]: () => generateRoundRobin(params),
    [ROUND_ROBIN_WITH_PLAYOFF]: () => generateRoundRobinWithPlayOff(params),
  };

  return { generators };
}

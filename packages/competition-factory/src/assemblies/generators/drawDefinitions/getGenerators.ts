import { generateRoundRobinWithPlayOff } from './drawTypes/roundRobin/generateRoundRobinWithPlayoff';
import { firstRoundLoserConsolation } from './drawTypes/firstRoundLoserConsolation';
import structureTemplate from '@Helpers/drawTopology/templates/structureTemplate';
import { generateDoubleElimination } from './drawTypes/doubleEliminattion';
import { generateCurtisConsolation } from './drawTypes/curtisConsolation';
import { generatePlayoffStructures } from './drawTypes/playoffStructures';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { generateRoundRobin } from './drawTypes/roundRobin/roundRobin';
import { generateAdaptiveStructures } from './drawTypes/adaptiveDraw';
import { getSecondaryStructureStage } from './getSecondaryStructureStage';
import { customLuckyDraw } from './drawTypes/customLuckyDraw';
import { generatePagePlayoff } from './drawTypes/pagePlayoff';
import { feedInChampionship } from './drawTypes/feedInChamp';
import { treeMatchUps } from './drawTypes/eliminationTree';
import { luckyDraw } from './drawTypes/luckyDraw';
import { feedInMatchUps, isValidFeedRoundsProfile } from './feedInMatchUps';
import { constantToString } from '@Tools/strings';

// constants
import { POLICY_TYPE_FEED_IN } from '@Constants/policyConstants';
import { ErrorType, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

// prettier-ignore
import {
  MAIN, FICQF, FICSF, MFIC, AD_HOC, CURTIS, FICR16, COMPASS, LADDER,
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

export function getGenerators(params): { generators?: any; error?: ErrorType } {
  const { playoffAttributes, stageSequence = 1, stage = MAIN, tieFormat, matchUpType, drawSize, uuids } = params;

  const getPrefixedStructureId = () => {
    if (!params.isMock && !params.idPrefix) return undefined;
    const drawId = params.drawDefinition.drawId;
    return `${drawId}-s-0`;
  };
  const structureId = params.structureId || getPrefixedStructureId() || uuids?.pop();

  const appliedPolicies = params.appliedPolicies ?? getAppliedPolicies(params);
  const feedPolicy = params.policyDefinitions?.[POLICY_TYPE_FEED_IN] || appliedPolicies?.[POLICY_TYPE_FEED_IN];
  // the stage of the structures after the first (COMPASS West, North, ...): PLAY_OFF unless a draws policy says MAIN
  const secondaryStage = (drawType: string) =>
    getSecondaryStructureStage({ policyDefinitions: params.policyDefinitions, appliedPolicies, drawType });

  // disable feeding from MAIN final unless policy specifies
  params.skipRounds = params.skipRounds || (drawSize <= 4 && (feedPolicy?.feedFromMainFinal ? 0 : 1)) || 0;

  const structureName = params.structureName ?? playoffAttributes?.['0']?.name ?? constantToString(MAIN);

  const singleElimination = () => {
    const { matchUps } = treeMatchUps(params);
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
      // positionAssignments either, which is where it parts company with SWISS above.
      //
      // A ladder drawPosition is a RANK, not a slot. Pre-creating `drawSize` empty positions the
      // way SWISS does would put phantom ranks 1..n at the TOP of the standing and seat the first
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

      // Swiss structures need positionAssignments based on drawSize for entry tracking and qualifier reservation
      if (drawSize) {
        structure.positionAssignments = Array.from({ length: drawSize }, (_, i) => ({ drawPosition: i + 1 }));
      }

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

      const { matchUps } = luckyDraw(params);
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
        childStage: secondaryStage(COMPASS),
        roundOffsetLimit: 3,
        playoffAttributes: playoffAttributes ?? COMPASS_ATTRIBUTES,
      }),
    [OLYMPIC]: () =>
      generatePlayoffStructures({
        ...params,
        childStage: secondaryStage(OLYMPIC),
        roundOffsetLimit: 2,
        playoffAttributes: playoffAttributes ?? OLYMPIC_ATTRIBUTES,
      }),
    [ADAPTIVE]: () =>
      generateAdaptiveStructures({
        ...params,
        childStage: secondaryStage(ADAPTIVE),
        roundOffsetLimit: params.roundOffsetLimit ?? 3,
        playoffAttributes: playoffAttributes ?? ADAPTIVE_ATTRIBUTES,
      }),
    [PAGE_PLAYOFF]: () => generatePagePlayoff(params),
    [PLAYOFF]: () => {
      return generatePlayoffStructures({ ...params, childStage: secondaryStage(PLAYOFF) });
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

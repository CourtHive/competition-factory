import { tallyParticipantResults } from '@Query/matchUps/roundRobinTally/tallyParticipantResults';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { getGroupValueGroups } from '@Helpers/tieFormats/getGroupValueGroups';
import { evaluateCollectionResult } from './evaluateCollectionResult';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';

// constants and types
import { DrawDefinition, Event, MatchUp, Structure, TieFormat, TieTallyDirective } from '@Types/tournamentTypes';
import { INVALID_VALUES, MISSING_MATCHUP, MISSING_TIE_FORMAT } from '@Constants/errorConditionConstants';
import { ResultType, MatchUpsMap, PolicyDefinitions } from '@Types/factoryTypes';
import type { GroupTieValues } from '@Helpers/tieFormats/getGroupValueGroups';
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_ROUND_ROBIN_TALLY } from '@Constants/policyConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';

/**
 * Calculates the number of wins per side and winningSide. When provided with `sideAdjustments`
 * will calculate prjected score and winningSide which is necessary for checking validity of score
 */

type TieMatchUpScore = {
  scoreStringSide1?: string;
  scoreStringSide2?: string;
  winningSide?: number;
  /** the dual's one set: each side's tie value, and the winner when the lines decide one */
  set?: { side1Score: number; side2Score: number; winningSide?: number };
};

type GenerateTieMatchUpScoreArgs = {
  sideAdjustments?: [number, number];
  drawDefinition?: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  // a stored or a hydrated matchUp: a tally hydrates a stored one from the draw
  matchUp: MatchUp | HydratedMatchUp;
  structure?: Structure;
  tieFormat?: TieFormat;
  separator?: string;
  event?: Event;
};

export function generateTieMatchUpScore(params: GenerateTieMatchUpScoreArgs): TieMatchUpScore & ResultType {
  const {
    sideAdjustments = [0, 0], // currently unused?
    separator = '-',
    drawDefinition,
    matchUpsMap,
    structure,
    matchUp,
    event,
  } = params;

  if (
    !Array.isArray(sideAdjustments) ||
    sideAdjustments.length !== 2 ||
    Number.isNaN(sideAdjustments.reduce((a, b) => a + b))
  ) {
    return { error: INVALID_VALUES };
  }

  if (!matchUp) return { error: MISSING_MATCHUP };
  const tieFormat = resolveTieFormat({ matchUp, drawDefinition, structure, event })?.tieFormat ?? params?.tieFormat;

  if (!tieFormat) return { error: MISSING_TIE_FORMAT };

  const result = validateTieFormat({ tieFormat });
  if (result.error) return result;

  const sideTieValues = calculateSideTieValues(tieFormat, matchUp);

  const sideScores = sideTieValues.map((sideTieValue, i) => (sideTieValue || 0) + sideAdjustments[i]);

  const set: { side1Score: number; side2Score: number; winningSide?: number } = {
    side1Score: sideScores[0],
    side2Score: sideScores[1],
  };
  const scoreStringSide1 = sideScores.join(separator);
  const scoreStringSide2 = sideScores.slice().reverse().join(separator);

  const winningSide = determineWinningSide({
    drawDefinition,
    matchUpsMap,
    sideScores,
    tieFormat,
    matchUp,
  });

  if (winningSide) set.winningSide = winningSide;

  return {
    scoreStringSide1,
    scoreStringSide2,
    winningSide,
    set,
  };
}

function calculateSideTieValues(tieFormat: TieFormat, matchUp: MatchUp) {
  const collectionDefinitions = tieFormat?.collectionDefinitions ?? [];
  const tieMatchUps = matchUp?.tieMatchUps ?? [];
  const sideTieValues = [0, 0];

  const { groupValueGroups, groupValueNumbers } = getGroupValueGroups(tieFormat);

  for (const collectionDefinition of collectionDefinitions) {
    evaluateCollectionResult({
      collectionDefinition,
      groupValueNumbers,
      groupValueGroups,
      sideTieValues,
      tieMatchUps,
    });
  }

  for (const groupNumber of groupValueNumbers) {
    const groupWinningSide = resolveGroupWinningSide(groupValueGroups[groupNumber]);
    if (groupWinningSide) {
      sideTieValues[groupWinningSide - 1] += groupValueGroups[groupNumber].groupValue || 0;
    }
  }

  return sideTieValues;
}

function resolveGroupWinningSide(group: GroupTieValues) {
  const { allGroupMatchUpsCompleted, matchUpsCount, winCriteria, sideWins, values } = group;

  if (winCriteria?.aggregateValue) {
    if (allGroupMatchUpsCompleted && values[0] !== values[1]) {
      return values[0] > values[1] ? 1 : 2;
    }
    return undefined;
  }

  if (winCriteria?.valueGoal) {
    return values.reduce((winningSide: number | undefined, side: number, i: number) => {
      return side >= winCriteria.valueGoal ? i + 1 : winningSide;
    }, undefined);
  }

  // the default is a majority of the group's matchUps, counted across its collections as matchUpsCount
  const winGoal = Math.floor(matchUpsCount / 2) + 1;
  return sideWins.reduce((winningSide: number | undefined, side: number, i: number) => {
    return side >= winGoal ? i + 1 : winningSide;
  }, undefined);
}

function determineWinningSide({
  drawDefinition,
  matchUpsMap,
  sideScores,
  tieFormat,
  matchUp,
}: Pick<GenerateTieMatchUpScoreArgs, 'drawDefinition' | 'matchUpsMap' | 'matchUp'> & {
  sideScores: number[];
  tieFormat: TieFormat;
}) {
  if (!tieFormat?.winCriteria) return undefined;

  const { valueGoal, aggregateValue, tallyDirectives } = tieFormat.winCriteria;
  const tieMatchUps = matchUp?.tieMatchUps ?? [];

  let winningSide;

  if (valueGoal) {
    winningSide = resolveValueGoalWinner(sideScores, valueGoal);
  } else if (aggregateValue) {
    winningSide = resolveAggregateWinner(tieMatchUps, sideScores);
  }

  if (!winningSide && tallyDirectives) {
    winningSide = resolveTallyWinner({
      tallyDirectives,
      drawDefinition,
      matchUpsMap,
      matchUp,
    });
  }

  return winningSide;
}

function resolveValueGoalWinner(sideScores: number[], valueGoal: number) {
  const sideThatWon = sideScores
    .map((points, sideIndex) => ({
      sideNumber: sideIndex + 1,
      points,
    }))
    .find(({ points }) => points >= valueGoal);
  return sideThatWon?.sideNumber;
}

function resolveAggregateWinner(tieMatchUps: NonNullable<MatchUp['tieMatchUps']>, sideScores: number[]) {
  const allTieMatchUpsCompleted = tieMatchUps.every(
    (matchUp) =>
      (matchUp.matchUpStatus && completedMatchUpStatuses.includes(matchUp.matchUpStatus)) || matchUp.winningSide,
  );
  if (allTieMatchUpsCompleted && sideScores[0] !== sideScores[1]) {
    return sideScores[0] > sideScores[1] ? 1 : 2;
  }
  return undefined;
}

/**
 * What breaks a level total when a tie format's `tallyDirectives` is `true`: lines won, then sets, games and points
 * won. Counts, not percentages: the two sides of one tie share every denominator, and a count is never rounded level.
 */
const TIE_TALLY_DEFAULT_DIRECTIVES: TieTallyDirective[] = [
  { attribute: 'tieMatchUpsWon' },
  { attribute: 'setsWon' },
  { attribute: 'gamesWon' },
  { attribute: 'pointsWon' },
];

/**
 * The tally policy a level tie is read by: its own directives, in order, and nothing else. Head-to-head is off, since
 * the tie has no winner for it to read. A stored value is read as it is, never refused here: an array supplies the
 * directives (an entry that names no attribute is passed over, an empty array separates nobody), and any other value
 * that switches the tally on is the fixed order.
 */
function tieTallyPolicy(tallyDirectives: unknown): PolicyDefinitions {
  const directives = Array.isArray(tallyDirectives)
    ? tallyDirectives.filter((directive) => typeof directive?.attribute === 'string')
    : TIE_TALLY_DEFAULT_DIRECTIVES;
  return {
    [POLICY_TYPE_ROUND_ROBIN_TALLY]: { headToHead: { disabled: true }, tallyDirectives: directives },
  };
}

function resolveTallyWinner({
  tallyDirectives,
  drawDefinition,
  matchUpsMap,
  matchUp,
}: Pick<GenerateTieMatchUpScoreArgs, 'drawDefinition' | 'matchUpsMap' | 'matchUp'> & { tallyDirectives: unknown }) {
  const matchUpId = matchUp.matchUpId;
  // a tally needs the matchUp in context (its sides' participants). matchUpsMap.drawMatchUps is an array of stored
  // matchUps, so indexing it by matchUpId found nothing, or another matchUp for a numeric id; the draw resolves it
  const inContextMatchUp =
    'hasContext' in matchUp && matchUp.hasContext
      ? matchUp
      : drawDefinition &&
        findDrawMatchUp({
          inContext: true,
          drawDefinition,
          matchUpsMap,
          matchUpId,
        })?.matchUp;

  if (!inContextMatchUp) return undefined;

  const { completedTieMatchUps, order } = tallyParticipantResults({
    policyDefinitions: tieTallyPolicy(tallyDirectives),
    matchUps: [inContextMatchUp],
  });

  if (!completedTieMatchUps || !order?.length) return undefined;

  // the sides are separated only when one of them holds first place alone: a shared place names no winner, so the tie
  // stays level until a decision made outside the score is recorded for it
  const leaders = order.filter(({ groupOrder }) => groupOrder === order[0].groupOrder);
  if (leaders.length !== 1) return undefined;

  const winningParticipantId = leaders[0].participantId;
  return inContextMatchUp.sides?.find(({ participantId }: HydratedSide) => participantId === winningParticipantId)
    ?.sideNumber;
}

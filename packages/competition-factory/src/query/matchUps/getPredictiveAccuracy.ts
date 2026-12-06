import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { resolveScaleValueNumber } from '@Query/scales/resolveScaleValue';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { allEventMatchUps } from '@Query/matchUps/getAllEventMatchUps';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import ratingsParameters, { type RatingScaleProfiles } from '@Fixtures/ratings/ratingsParameters';
import { validMatchUps } from '@Validators/validMatchUp';
import { isConvertableInteger } from '@Tools/math';

// constants and types
import { ABANDONED, DEAD_RUBBER, DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DrawDefinition, Event, Tournament, EventTypeUnion, Score } from '@Types/tournamentTypes';
import { COMPETITIVE, DECISIVE, ROUTINE } from '@Constants/statsConstants';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import { SUCCESS } from '@Constants/resultConstants';
import type { HydratedMatchUp, HydratedParticipant, HydratedSide } from '@Types/hydrated';
import {
  ErrorType,
  INVALID_VALUES,
  MISSING_TOURNAMENT_RECORD,
  MISSING_VALUE,
} from '@Constants/errorConditionConstants';

type getPredictiveAccuracyArgs = {
  exclusionRule?: { valueAccessor: string; range: [number, number] };
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  matchUps?: HydratedMatchUp[];
  singlesForDoubles?: boolean;
  valueAccessor?: string;
  excludeMargin?: number;
  zoneDoubling?: boolean;
  matchUpType: EventTypeUnion;
  zoneMargin?: number;
  ascending?: boolean;
  scaleName: string;
  eventId?: string;
  zonePct?: number;
  drawId?: string;
  event?: Event;
};

export function getPredictiveAccuracy(params: getPredictiveAccuracyArgs) {
  let { matchUps } = params;
  const {
    singlesForDoubles,
    tournamentRecord,
    drawDefinition,
    excludeMargin,
    exclusionRule,
    zoneDoubling,
    matchUpType,
    scaleName,
    eventId,
    zonePct,
    drawId,
    event,
  } = params;

  if (!tournamentRecord && !matchUps) return { error: MISSING_TOURNAMENT_RECORD };

  if (matchUpType && ![SINGLES, DOUBLES].includes(matchUpType)) return { error: INVALID_VALUES, info: { matchUpType } };

  if (matchUps && !validMatchUps(matchUps)) return { error: INVALID_VALUES, context: { matchUps } };

  const scaleProfile = (ratingsParameters as RatingScaleProfiles)[scaleName];
  const ascending = scaleProfile?.ascending ?? params.ascending ?? false;
  const valueAccessor = scaleProfile?.accessor ?? params.valueAccessor;

  const ratingsRangeDifference = Array.isArray(scaleProfile?.range)
    ? Math.abs(scaleProfile.range[0] - scaleProfile.range[1])
    : 0;

  // `zonePct` is a PERCENT of the scale's range. The parentheses here were previously misplaced —
  // `(zonePct ?? 0 / 100)` parses as `zonePct ?? (0 / 100)` because `/` binds tighter than `??`, so the
  // division never applied and the margin came out 100x too large (zonePct: 20 on WTN gave 780, not 7.8).
  const zoneMargin =
    isConvertableInteger(zonePct) && ratingsRangeDifference
      ? ((zonePct ?? 0) / 100) * ratingsRangeDifference
      : (params.zoneMargin ?? ratingsRangeDifference);

  const contextProfile = { withScaleValues: true, withCompetitiveness: true };
  const contextFilters = {
    matchUpTypes: matchUpType ? [matchUpType] : [SINGLES, DOUBLES],
  };
  const participants = tournamentRecord?.participants;

  if (matchUps?.[0]?.hasContext) {
    if (drawId) {
      matchUps = matchUps.filter((matchUp) => matchUp.drawId === drawId);
    } else if (eventId) {
      matchUps = matchUps.filter((matchUp) => matchUp.eventId === eventId);
    }
  } else {
    matchUps ??=
      ((drawId && !drawDefinition && []) ||
        (!drawId && eventId && !event && []) ||
        (drawId &&
          allDrawMatchUps({
            inContext: true,
            drawDefinition,
            contextFilters,
            contextProfile,
            participants,
          })?.matchUps) ||
        (!drawId &&
          eventId &&
          allEventMatchUps({
            inContext: true,
            contextFilters,
            contextProfile,
            participants,
            event,
          })?.matchUps) ||
        allTournamentMatchUps({
          tournamentRecord,
          contextFilters,
          contextProfile,
        })?.matchUps) ??
      [];
  }

  if (matchUpType) {
    matchUps = matchUps.filter((matchUp) => matchUp.matchUpType === matchUpType);
  }

  const relevantMatchUps = matchUps.filter(
    ({ winningSide, score, sides, matchUpStatus }) =>
      ![RETIRED, DEFAULTED, WALKOVER, DEAD_RUBBER, ABANDONED].includes(matchUpStatus ?? '') &&
      checkScoreHasValue({ score }) &&
      sides?.length === 2 &&
      winningSide,
  );

  // TODO(B10): singlesForDoubles selects singles ratings for the zone but does not reach the accuracy calculation.
  const accuracy = getGroupingAccuracy({
    matchUps: relevantMatchUps,
    excludeMargin,
    exclusionRule,
    valueAccessor,
    ascending,
    scaleName,
  });

  const marginCalc = !zoneDoubling || isMatchUpEventType(SINGLES)(matchUpType) ? zoneMargin : (zoneMargin || 0) * 2;

  const zoneData = zoneMargin
    ? relevantMatchUps
        .map(({ competitiveProfile, matchUpType, score, sides }) => {
          const sideValues = getSideValues({
            singlesForDoubles,
            valueAccessor,
            matchUpType,
            scaleName,
            sides,
          });
          const valuesGap = Math.abs((sideValues[0].value as number) - (sideValues[1].value as number));

          return {
            competitiveness: competitiveProfile?.competitiveness,
            valuesGap,
            score,
          };
        })
        .filter(({ valuesGap }) => {
          return valuesGap <= marginCalc;
        })
    : [];

  const zoneBands = getGroupingBands({ zoneData });
  const totalZoneMatchUps = zoneBands && Object.values(zoneBands).flat().length;

  const zoneDistribution: 0 | { [band in 'COMPETITIVE' | 'ROUTINE' | 'DECISIVE']: number } =
    totalZoneMatchUps &&
    Object.assign(
      {},
      ...Object.keys(zoneBands).map((key) => ({
        [key]: Math.round((10000 * zoneBands[key].length) / totalZoneMatchUps) / 100,
      })),
    );

  const nonZone = relevantMatchUps.length - (zoneData?.length || 0);

  return {
    ...SUCCESS,
    relevantMatchUps,
    zoneDistribution,
    zoneMargin, // returned so callers (and tests) can assert the resolved margin, not just infer it
    zoneData,
    accuracy,
    nonZone,
  };
}

function getGroupingBands({
  zoneData,
}: {
  zoneData: { competitiveness?: string; score?: Score; valuesGap: number }[];
}) {
  const bands: Record<string, { score?: Score; valuesGap: number }[]> = {
    [COMPETITIVE]: [],
    [ROUTINE]: [],
    [DECISIVE]: [],
  };
  for (const data of zoneData) {
    const { competitiveness, score, valuesGap } = data;
    if (bands[competitiveness!]) {
      bands[competitiveness!].push({ score, valuesGap });
    }
  }

  return bands;
}

type GetSideValuesArgs = {
  singlesForDoubles?: boolean;
  valueAccessor?: string;
  matchUpType?: EventTypeUnion;
  exclusionRule?: getPredictiveAccuracyArgs['exclusionRule'];
  scaleName: string;
  sides?: HydratedSide[];
};
function getSideValues({
  singlesForDoubles,
  exclusionRule,
  valueAccessor,
  matchUpType,
  scaleName,
  sides,
}: GetSideValuesArgs) {
  const sortedRange = exclusionRule?.range.slice().sort((a, b) => a - b);

  const checkExcludeParticipant = (scaleValue: unknown) => {
    const exclusionValue = (scaleValue as Record<string, unknown> | undefined)?.[
      exclusionRule?.valueAccessor as string
    ];
    const exclude =
      exclusionRule && (exclusionValue as number) >= sortedRange![0] && (exclusionValue as number) <= sortedRange![1];
    return { exclude, exclusionValue };
  };

  // TODO(B10): A predictive-accuracy query sorts the caller's sides in place.
  return sides!
    .sort((a, b) => a.sideNumber! - b.sideNumber!)
    .map(({ participant }) => {
      // TODO(B10): A numeric-string confidence is returned unchanged in the numeric exclusionValues array.
      const exclusionValues: number[] = [];
      const individualParticipants = participant?.individualParticipants;
      if (individualParticipants?.length) {
        const scaleValues: unknown[] = [];
        let value: number | undefined = 0;

        for (const participant of individualParticipants) {
          const { scaleValue, value: pValue } = getSideValue({
            singlesForDoubles,
            valueAccessor,
            participant,
            matchUpType,
            scaleName,
          });
          const { exclude, exclusionValue } = checkExcludeParticipant(scaleValue);
          if (exclude) exclusionValues.push(exclusionValue as number);
          scaleValues.push(scaleValue);

          // `value` started at 0 and `+=` was applied to the RAW value. With
          // string ratings that concatenates: 0 + '12.48' -> '012.48', then
          // + '11.20' -> '012.4811.20' -> NaN. One individual per side survived
          // by accident; every DOUBLES matchUp — two individuals — produced NaN,
          // so the whole doubles predictive-accuracy result was garbage. The old
          // guard tested the accumulator rather than the incoming value, so it
          // never fired. Resolve each contribution to a number before adding.
          const numericValue = resolveScaleValueNumber(pValue, { accessor: valueAccessor, scaleName });
          if (numericValue !== undefined && value !== undefined) {
            value += numericValue;
          } else {
            value = undefined;
          }
        }

        return {
          participantName: participant!.participantName,
          exclusionValues,
          scaleValues,
          value,
        };
      } else if (participant) {
        const { scaleValue, value } = getSideValue({
          singlesForDoubles,
          valueAccessor,
          matchUpType,
          participant,
          scaleName,
        });
        const { exclude, exclusionValue } = checkExcludeParticipant(scaleValue);
        if (exclude) exclusionValues.push(exclusionValue as number);

        return {
          participantName: participant.participantName,
          exclusionValues,
          scaleValue,
          value,
        };
      } else {
        return {};
      }
    });
}

function getSideValue({
  singlesForDoubles,
  valueAccessor,
  matchUpType,
  participant,
  scaleName,
}: Omit<GetSideValuesArgs, 'sides' | 'exclusionRule'> & { participant?: HydratedParticipant }) {
  const type = singlesForDoubles ? SINGLES : matchUpType;
  const ranking = participant?.rankings?.[type!]?.find((ranking) => ranking.scaleName === scaleName);
  const rating = participant?.ratings?.[type!]?.find((rating) => rating.scaleName === scaleName);
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- preserve the existing rating fallback
  const scaleValue = (rating || ranking)?.scaleValue;
  const value = valueAccessor ? (scaleValue as Record<string, unknown> | undefined)?.[valueAccessor] : scaleValue;
  return { scaleValue, value };
}

// given a grouping of matchUps, how accurate were the scaleValues in predicting winner
/** one side's value: a pair's is the sum of its individuals' values, `undefined` when one is missing */
export type PredictionSideValue = {
  participantName?: string;
  exclusionValues?: number[];
  scaleValues?: unknown[];
  scaleValue?: unknown;
  value?: unknown;
};

/** a matchUp the values predicted (`affirmative`) or did not (`negative`) */
export type PredictedMatchUp = {
  winningScoreString?: string;
  sideValues: PredictionSideValue[];
  winningSide: number;
  valuesGap: number;
  score?: Score;
};

/** a matchUp left out, and why */
export type ExcludedPrediction = {
  sideValues: PredictionSideValue[];
  exclusionValues?: number[];
  excludeMargin?: number | string;
  missingValues?: boolean;
  scoreString?: string;
  excludeGap?: boolean;
  winningSide: number;
  valuesGap?: number;
};

/** how often the higher-rated side won, as a percentage of the matchUps not excluded */
export type PredictiveAccuracy = {
  affirmative: PredictedMatchUp[];
  negative: PredictedMatchUp[];
  excluded: ExcludedPrediction[];
  percent: number;
  /** why the matchUps could not be judged (an exclusionRule without valueAccessor or range), with the reason as its info */
  error?: ErrorType;
};

type PredictionOptions = Pick<
  getPredictiveAccuracyArgs,
  'excludeMargin' | 'exclusionRule' | 'valueAccessor' | 'scaleName'
> & { ascending: boolean };

function getGroupingAccuracy({
  excludeMargin,
  exclusionRule,
  valueAccessor,
  ascending,
  scaleName,
  matchUps,
}: PredictionOptions & { matchUps: HydratedMatchUp[] }): PredictiveAccuracy {
  // percent is set once every matchUp is processed
  const accuracy = { affirmative: [], negative: [], excluded: [] } as unknown as PredictiveAccuracy;

  for (const matchUp of matchUps) {
    processMatchUp({
      matchUp,
      accuracy,
      excludeMargin,
      exclusionRule,
      valueAccessor,
      ascending,
      scaleName,
    });
  }

  const denominator = accuracy.affirmative.length + accuracy.negative.length;
  const percent = denominator && (accuracy.affirmative.length / denominator) * 100;

  accuracy.percent = percent ? Math.round(100 * percent) / 100 : 0;

  return accuracy;
}

function processMatchUp({
  matchUp,
  accuracy,
  excludeMargin,
  exclusionRule,
  valueAccessor,
  ascending,
  scaleName,
}: PredictionOptions & { matchUp: HydratedMatchUp; accuracy: PredictiveAccuracy }) {
  const { matchUpType, sides, score, winningSide } = matchUp;
  if (!winningSide) return;

  if (exclusionRule && (!exclusionRule.valueAccessor || !exclusionRule.range)) {
    accuracy.error = { ...MISSING_VALUE, info: 'exclusionRule requires valueAccessor and range' };
    return;
  }

  const winningIndex = winningSide - 1;

  const sideValues = getSideValues({
    exclusionRule,
    valueAccessor,
    matchUpType,
    scaleName,
    sides,
  });

  if (handleExclusionRule({ exclusionRule, sideValues, accuracy, score, winningSide })) return;

  // TODO(B10): A nonnumeric rating string is counted as a wrong prediction with a NaN gap.
  if (hasMissingValues(sideValues)) {
    accuracy.excluded.push({
      scoreString: score?.scoreStringSide1,
      missingValues: true,
      winningSide,
      sideValues,
    });
    return;
  }

  const valuesGap = (sideValues[winningIndex].value as number) - (sideValues[1 - winningIndex].value as number);

  if (shouldExcludeGap({ excludeMargin, valuesGap })) {
    accuracy.excluded.push({
      scoreString: score?.scoreStringSide1,
      excludeMargin,
      winningSide,
      excludeGap: true,
      sideValues,
      valuesGap,
    });
    return;
  }

  // signedGap > 0 ⇒ rating-favored player won (affirmative).
  // For ascending: false the higher value is stronger (UTR, ELO, NTRP, …) so favored-wins ⇔ valuesGap > 0.
  // For ascending: true the lower value is stronger (WTN, BWF rank, …) so favored-wins ⇔ valuesGap < 0.
  const signedGap = ascending ? -valuesGap : valuesGap;
  const winningScoreString = winningSide === 1 ? score?.scoreStringSide1 : score?.scoreStringSide2;

  if (signedGap > 0) {
    accuracy.affirmative.push({
      winningScoreString,
      winningSide,
      sideValues,
      valuesGap,
      score,
    });
  } else {
    accuracy.negative.push({
      winningScoreString,
      winningSide,
      sideValues,
      valuesGap,
      score,
    });
  }
}

function handleExclusionRule({
  exclusionRule,
  sideValues,
  accuracy,
  score,
  winningSide,
}: Pick<PredictionOptions, 'exclusionRule'> & {
  sideValues: PredictionSideValue[];
  accuracy: PredictiveAccuracy;
  score?: Score;
  winningSide: number;
}) {
  if (exclusionRule) {
    // TODO(B10): A missing side participant produces [undefined] and triggers a range exclusion with no matching value.
    const exclusionValues = sideValues.flatMap(({ exclusionValues }) => exclusionValues) as number[];
    if (exclusionValues.length) {
      accuracy.excluded.push({
        scoreString: score?.scoreStringSide1,
        exclusionValues,
        winningSide,
        sideValues,
      });
      return true;
    }
  }
  return false;
}

function hasMissingValues(sideValues: PredictionSideValue[]) {
  return sideValues.filter((value) => !([undefined, '', null] as readonly unknown[]).includes(value.value)).length < 2;
}

function shouldExcludeGap({ excludeMargin, valuesGap }: { excludeMargin?: number | string; valuesGap: number }) {
  const floatMargin = (Number.parseFloat as (value: string | number) => number)(excludeMargin || 0);
  return floatMargin && Math.abs(valuesGap) < floatMargin;
}

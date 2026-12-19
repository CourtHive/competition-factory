import { buildParticipantResults, countsLines, perPlayerRefusal } from './getParticipantResults';
import { matchUpCompletion } from '@Query/matchUp/checkMatchUpIsComplete';
import { decorateResult } from '@Functions/global/decorateResult';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { getDevContext } from '@Global/state/globalState';
import { validMatchUps } from '@Validators/validMatchUp';
import { getTallyReport } from './getTallyReport';
import { plainRecord } from '@Tools/plainRecord';
import { getGroupOrder } from './getGroupOrder';
import { unique } from '@Tools/arrays';

// constants and types
import { INVALID_VALUES, MISSING_MATCHUPS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_ROUND_ROBIN_TALLY } from '@Constants/policyConstants';
import type { RoundRobinTallyPolicy } from '@Types/roundRobinTallyPolicy';
import type { GroupingInputs } from '@Query/standings/orderParticipants';
import type { FinishingPosition } from '@Query/standings/standingsTypes';
import { PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import type { MatchUp, TallyResult } from '@Types/tournamentTypes';
import { BYE } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/matchUpTypes';

type TallyParticipantResultsArgs = {
  policyDefinitions?: PolicyDefinitions;
  generateReport?: boolean;
  /**
   * A FLAG, not a value. Declared `string` until 7.0.0 while every caller passed a boolean and the
   * only use is `if (pressureRating)`. Corrected rather than widened: a type that says `string`
   * about a truthiness switch misleads every consumer reading the `.d.ts`.
   */
  pressureRating?: boolean;
  matchUpFormat?: string;
  perPlayer?: number;
  subOrderMap?: { [participantId: string]: number };
  /** a TEAM round robin's duals; a line (`matchUpTieId`) handed in beside its dual is counted through it */
  matchUps: (MatchUp & { structureId?: string; matchUpTieId?: string })[];
  /** values from outside the results, by key and then participantId, read by `external` tally directives */
  externalValues?: Record<string, Record<string, number>>;
} & GroupingInputs;

/**
 * One step of the ordering a tally reports (`orderParticipants`): the attribute that split, resolved or skipped a set
 * of participants, and what it found.
 */
export type TallyReportEntry = {
  attribute?: string;
  participantIds?: string[];
  groups?: unknown;
  groupTotals?: unknown;
  idsFilter?: unknown;
  reversed?: unknown;
  skipped?: unknown;
  headToHeadWinner?: unknown;
  resolved?: unknown;
  excludedDirectives?: unknown;
  seed?: unknown;
  groupBy?: unknown;
  candidates?: unknown;
  placed?: unknown;
};

type TallyResultType = {
  completedTieMatchUps?: boolean;
  bracketComplete?: boolean;
  /** each participant's tally, keyed by participantId */
  participantResults?: { [participantId: string]: TallyResult };
  readableReport?: string;
  report?: TallyReportEntry[];
  /** the group's finishing order, once the bracket (or its tie matchUps) is complete */
  order?: FinishingPosition[];
};

export function tallyParticipantResults({
  policyDefinitions,
  participantSets,
  externalValues,
  groupRanks,
  groupings,
  generateReport,
  pressureRating,
  matchUpFormat,
  matchUps = [],
  subOrderMap,
  perPlayer,
}: TallyParticipantResultsArgs): TallyResultType & ResultType {
  if (!matchUps?.length || !validMatchUps(matchUps)) return { error: MISSING_MATCHUPS };

  // a TEAM round robin is tallied by its duals: a line is counted through its dual, so one handed in beside it is not
  const dualIds = new Set(matchUps.filter((matchUp) => matchUp?.tieMatchUps).map(({ matchUpId }) => matchUpId));
  matchUps = matchUps.filter((matchUp) => !(matchUp?.matchUpTieId && dualIds.has(matchUp.matchUpTieId)));

  const structureIds = unique(matchUps.map(({ structureId }) => structureId));

  if (structureIds.length !== 1) {
    return decorateResult({
      result: { error: INVALID_VALUES, info: 'Maximum one structureId' },
      stack: 'tallyParticipantResults',
      context: { structureIds },
    });
  }

  const relevantMatchUps = matchUps.filter((matchUp) => matchUp && matchUp.matchUpStatus !== BYE);

  const participantsCount =
    relevantMatchUps.length && unique(relevantMatchUps.flatMap(({ drawPositions }) => drawPositions)).length;

  const bracketComplete =
    relevantMatchUps.filter((matchUp) => matchUpCompletion(matchUp)).length === relevantMatchUps.length;
  const tallyPolicy = policyDefinitions?.[POLICY_TYPE_ROUND_ROBIN_TALLY];
  // the caller's own value is checked against the tally; one derived here from the group is consistent with it
  const callerPerPlayer = bracketComplete ? perPlayer : undefined;
  // denominator EXPECTED (K9): the expected meetings per participant come from the group itself, not only a caller
  if (tallyPolicy?.denominator === 'EXPECTED' && perPlayer === undefined && participantsCount) {
    perPlayer = (2 * relevantMatchUps.length) / participantsCount;
  }
  // if bracket is incomplete don't use expected matchUps perPlayer for calculating
  if (!bracketComplete) perPlayer = 0;

  const completedTieMatchUps = matchUps.every(
    ({ matchUpType, tieMatchUps }) =>
      matchUpType === TEAM && tieMatchUps?.every((matchUp) => matchUpCompletion(matchUp)),
  );

  const consideredMatchUps = matchUps.filter(
    (matchUp) => matchUp && (matchUpCompletion(matchUp) ?? matchUp.matchUpType === TEAM),
  );
  const participantResultsOutcome = buildParticipantResults({
    matchUps: consideredMatchUps,
    pressureRating,
    matchUpFormat,
    tallyPolicy,
    perPlayer,
  });
  // getParticipantResults refuses matchUps that carry no sides (INVALID_MATCHUP), which a caller
  // passing stored rather than in-context matchUps reaches; propagated so the refusal is not read
  // as an empty tally.
  if (participantResultsOutcome.error) return participantResultsOutcome;
  const { participantResults } = participantResultsOutcome;
  const refusal = perPlayerRefusal(participantResults, callerPerPlayer);
  if (refusal) return refusal;

  let report, order;

  const { groupOrder, report: groupOrderReport } = getGroupOrder({
    expectedResults: expectedResultsOf(consideredMatchUps, tallyPolicy),
    matchUps: consideredMatchUps,
    participantResults,
    participantsCount,
    participantSets,
    externalValues,
    groupRanks,
    groupings,
    matchUpFormat,
    subOrderMap,
    tallyPolicy,
  });

  if (pressureRating) addPressureOrder({ participantResults });

  // do not add groupOrder if bracket is not complete
  if (bracketComplete && groupOrder) {
    report = groupOrderReport;
    order = groupOrder;

    groupOrder.forEach((finishingPosition) => {
      const { participantId, groupOrder, rankOrder, subOrder, ties, GEMscore, crossGroupValues } = finishingPosition;
      const participantResult = participantResults[participantId];
      Object.assign(participantResult, {
        groupOrder,
        rankOrder,
        GEMscore,
        subOrder,
        ties,
        ...(crossGroupValues && { crossGroupValues }),
      });
    });
  } else {
    const { groupOrder: provisionalOrder, report: provisionalOrderReport } = getGroupOrder({
      requireCompletion: false,
      participantResults,
      participantsCount,
      participantSets,
      externalValues,
      groupRanks,
      groupings,
      matchUpFormat,
      tallyPolicy,
      subOrderMap,
      matchUps,
    });

    report = provisionalOrderReport;
    order = provisionalOrder;

    if (provisionalOrder) {
      provisionalOrder.forEach((finishingPosition) => {
        const { participantId, groupOrder, subOrder, ties, GEMscore, crossGroupValues } = finishingPosition;
        const participantResult = participantResults[participantId];
        Object.assign(participantResult, {
          provisionalOrder: groupOrder,
          GEMscore,
          subOrder,
          ties,
          ...(crossGroupValues && { crossGroupValues }),
        });
      });
    }
  }

  const result = {
    completedTieMatchUps,
    readableReport: '',
    participantResults: plainRecord(participantResults),
    bracketComplete,
    order: [],
    report,
  };

  if (bracketComplete || completedTieMatchUps) {
    result.order = order;
  }

  if (generateReport || getDevContext({ tally: true })) {
    const readable = getTallyReport({ matchUps, report, order });
    pushGlobalLog({ method: 'tallyParticipantResults', tally: readable });
    result.readableReport = readable;
  }

  return result;
}

/**
 * K2: how many results each participant should have once the group is complete: one per counted meeting, so a double
 * round robin (two meetings a pair) or a group with an excluded status completes when every meeting has a result.
 */
function expectedResultsOf(matchUps: MatchUp[], tallyPolicy?: RoundRobinTallyPolicy) {
  const excluded = (tallyPolicy?.excludeMatchUpStatuses as string[] | undefined) ?? [];
  const expected: Record<string, number> = {};
  for (const matchUp of matchUps) {
    // a BYE is not a meeting: a TEAM dual is considered whatever its status, so one holding a BYE reaches here
    if (matchUp.matchUpStatus === BYE) continue;
    // getParticipantResults counts a TEAM matchUp's lines whatever its status, and skips any other excluded status; a
    // dual decided by walkover is a walkover (`countsLines`)
    if (!countsLines(matchUp) && excluded.includes(matchUp.matchUpStatus as string)) continue;
    for (const side of matchUp.sides ?? []) {
      if (side?.participantId) expected[side.participantId] = (expected[side.participantId] ?? 0) + 1;
    }
  }
  return expected;
}

export function addPressureOrder({ participantResults }: { participantResults: Record<string, TallyResult> }) {
  const sum = (values: number[]) => values.reduce((total, value) => total + parseFloat(String(value)), 0);
  const avg = (values: number[]) => parseFloat((sum(values) / values.length).toFixed(2));
  const pressureOrder = Object.keys(participantResults)
    .map((participantId) => {
      const participantResult = participantResults[participantId];
      const { pressureScores } = participantResult;
      const average = pressureScores?.length ? avg(pressureScores) : 0;
      // an average that is not a number ranks as 0, as it always has; NaN would leave the sort undefined
      return { participantId, averagePressure: Number.isNaN(average) ? 0 : average };
    })
    .sort((a, b) => b.averagePressure - a.averagePressure);

  // standard competition ranking, as finishing positions are assigned: equal averages share the higher place and the
  // next distinct average takes its place by count, so the places do not depend on the order of the ledger
  pressureOrder.forEach((item, i) => {
    const previous = pressureOrder[i - 1];
    const order =
      previous && previous.averagePressure === item.averagePressure
        ? participantResults[previous.participantId].pressureOrder
        : i + 1;
    participantResults[item.participantId].pressureOrder = order;
  });
}

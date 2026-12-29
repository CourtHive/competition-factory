import { exitScoreLines, teamDecisionStands } from '@Query/matchUps/exitScoreLines';
import { DUAL_TALLY_FORMAT } from './dualTallyFormat';
import { TieScoreSourceEnum } from '@Types/tournamentTypes';
import { applyResultPoints, type ResultPoints } from '@Query/standings/resultPoints';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { validateDrawTallyOptions } from '@Validators/validateTallyPolicy';
import { isDrawnResult, isCombinedPointFormat } from './drawnResults';
import { calculatePressureRatings } from './calculatePressureRatings';
import { countGames, countSets, countPoints } from './scoreCounters';
import { calculatePercentages, setsToWinOf } from './calculatePercentages';
import { plainRecord } from '@Tools/plainRecord';
import { intersection } from '@Tools/arrays';
import { ensureInt } from '@Tools/ensureInt';
import { isExit } from '@Validators/isExit';

// constants and types
import { completedMatchUpStatuses, COMPLETED, DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUp, MatchUpStatusUnion, Score, Set as SetType, Side, TallyResult } from '@Types/tournamentTypes';
import { INVALID_MATCHUP, INVALID_VALUES, MISSING_MATCHUPS } from '@Constants/errorConditionConstants';
import type { RoundRobinTallyPolicy } from '@Types/roundRobinTallyPolicy';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import type { ResultType } from '@Types/factoryTypes';

// Fields installed together by checkInitializeParticipant before the first result is tallied.
type InitialField =
  | 'allDefaults'
  | 'defaults'
  | 'defeats'
  | 'gamesLost'
  | 'gamesWon'
  | 'matchUpsCancelled'
  | 'matchUpsDrawn'
  | 'matchUpsLost'
  | 'matchUpsWon'
  | 'pointsLost'
  | 'pointsWon'
  | 'pressureScores'
  | 'ratingVariation'
  | 'retirements'
  | 'setsLost'
  | 'setsWon'
  | 'tieSinglesWon'
  | 'tieSinglesLost'
  | 'tieDoublesWon'
  | 'tieDoublesLost'
  | 'tieMatchUpsLost'
  | 'tieMatchUpsWon'
  | 'victories'
  | 'walkovers';
export type TallyLedger = Record<string, TallyResult & Required<Pick<TallyResult, InitialField>>>;

type ResultSides = {
  winningParticipantId?: string | 0;
  losingParticipantId?: string | 0;
  participantResults: TallyLedger;
};

type DecidedMatchArgs = ResultSides & {
  manualGamesOverride?: boolean;
  pressureRating?: boolean;
  matchUpFormat?: string;
  matchUpStatus?: MatchUpStatusUnion;
  tallyPolicy?: RoundRobinTallyPolicy;
  winningSide: number;
  score?: Score;
  sides?: Side[];
};

type GetParticipantResultsArgs = {
  matchUps: MatchUp[];
  participantIds?: string[];
  pressureRating?: boolean;
  groupingTotal?: string; // attribute being processed for group totals
  matchUpFormat?: string;
  perPlayer?: number;
  tallyPolicy?: any;
};

/**
 * The governor's `getParticipantResults`: what `buildParticipantResults` computes, with `participantResults` as a plain
 * object. Internal callers keep adding to the null-prototype map, so they call the builder; see tools/plainRecord.
 */
export function getParticipantResults(params: Parameters<typeof buildParticipantResults>[0]): ResultType & {
  /** each participant's tally, keyed by participantId */
  participantResults?: { [participantId: string]: TallyResult };
} {
  const outcome = buildParticipantResults(params);
  if (!outcome || 'error' in outcome) return outcome;
  const refusal = perPlayerRefusal(outcome.participantResults, params.perPlayer);
  if (refusal) return refusal;
  return { ...outcome, participantResults: plainRecord(outcome.participantResults) };
}

/**
 * A caller's `perPlayer` is the matchUps each participant is expected to play. One below the matchUps a participant has
 * counted is inconsistent with the matchUps given (its expected-set denominator would make a share exceed 1): refused.
 */
export function perPlayerRefusal(participantResults: TallyLedger, perPlayer?: number) {
  if (!perPlayer) return undefined;
  const exceeded = Object.keys(participantResults).find((participantId) => {
    const { matchUpsWon, matchUpsLost, matchUpsDrawn } = participantResults[participantId];
    return matchUpsWon + matchUpsLost + (matchUpsDrawn ?? 0) > perPlayer;
  });
  if (!exceeded) return undefined;
  return {
    error: INVALID_VALUES,
    info: 'perPlayer is below the matchUps a participant has counted',
    context: { participantId: exceeded, perPlayer },
  };
}

export function buildParticipantResults({
  participantIds,
  pressureRating,
  groupingTotal,
  matchUpFormat,
  tallyPolicy,
  perPlayer,
  matchUps,
}: GetParticipantResultsArgs) {
  // TAKES AN ARRAY OF IN-CONTEXT MATCHUPS, not a drawId. `paramsMiddleware` resolves `drawId` into a
  // `drawDefinition` and stops; it does not gather matchUps. An engine caller writing
  // `getParticipantResults({ drawId })` therefore supplied no matchUps at all, and this answered
  // `{ participantResults: {} }` — an empty tally for a fully-played draw, with no error to notice.
  //
  // Results are attributed through `sides[].participantId`, which only an IN-CONTEXT matchUp
  // carries; a stored matchUp has `drawPositions` and would tally to nothing for the same reason.
  if (!Array.isArray(matchUps)) return { error: MISSING_MATCHUPS };

  // EVERY matchUp must carry both sides, whether or not it has been played.
  //
  // `sides[].participantId` is the only thing a tally can attribute to, and BOTH code paths read it:
  // a decided matchUp through `getSideId`, and an undecided one through `processScore`. Scoping this
  // to `winningSide` — as it was when first added — closed only the first, so the SAME input (stored,
  // non-hydrated matchUps) refused once a draw had been played and threw an uncaught TypeError while
  // it had not. One input class must not have two failure modes separated only by progress.
  //
  // Both indices, because getWinningSideId reads index 0 and getLosingSideId reads index 1.
  //
  // All-or-nothing is deliberate: skipping the offending matchUps would return a tally silently
  // missing matches, which is the failure this guard exists to prevent rather than a milder form of
  // it. An EMPTY array is still a valid question — the guard is on matchUps present but unusable.
  const unusable = matchUps.some((matchUp) => matchUp && !(matchUp.sides?.[0] && matchUp.sides?.[1]));
  if (unusable) {
    return {
      error: INVALID_MATCHUP,
      info: 'a matchUp carries no sides to attribute results to; in-context matchUps are required',
    };
  }

  const policyValidation = validateDrawTallyOptions(tallyPolicy);
  if (policyValidation.error) return { error: policyValidation.error, info: policyValidation.info };

  // keyed by participantId, which arrives from records: a null prototype makes "__proto__" an ordinary key (CodeQL #241)
  const participantResults = Object.create(null);

  const excludeMatchUpStatuses = tallyPolicy?.excludeMatchUpStatuses ?? [];

  const filteredMatchUps = filterMatchUps({ matchUps, excludeMatchUpStatuses, participantIds });

  const { totalSets, totalGames } = computeTotals({ filteredMatchUps, excludeMatchUpStatuses, matchUpFormat });

  // the ledger is the sum of each matchUp's own contribution (spec § 5.1), written straight into it: a group has its
  // matchUps in hand and needs no per-matchUp copy
  for (const matchUp of filteredMatchUps ?? []) {
    perPlayer = getMatchUpContribution({
      ledger: participantResults,
      matchUpFormat,
      pressureRating,
      tallyPolicy,
      perPlayer,
      matchUp,
    }).perPlayer;
  }

  calculatePercentages({
    setsToWinOffsets: setsToWinOffsetsOf(filteredMatchUps, matchUpFormat),
    participantResults,
    groupingTotal,
    matchUpFormat,
    tallyPolicy,
    totalGames,
    perPlayer,
    totalSets,
  });

  return { participantResults };
}

/**
 * A matchUp played at its own format can be longer than the group's (a best-of-five in a best-of-three group): each
 * side could win the difference in sets beyond what the group format allows, and the expected sets denominator counts
 * it, so a straight-sets win at the longer format is a share of 1 and not more. TEAM duals count no expected sets.
 */
function setsToWinOffsetsOf(matchUps: MatchUp[], matchUpFormat?: string) {
  // keyed by participantId, which arrives from records: a null prototype makes "__proto__" an ordinary key
  const offsets: Record<string, number> = Object.create(null);
  const groupSetsToWin = setsToWinOf(matchUpFormat);
  for (const matchUp of matchUps) {
    if (matchUp.tieMatchUps || !matchUp.matchUpFormat || matchUp.matchUpFormat === matchUpFormat) continue;
    const offset = setsToWinOf(matchUp.matchUpFormat) - groupSetsToWin;
    if (!offset) continue;
    for (const side of matchUp.sides ?? []) {
      if (side?.participantId) offsets[side.participantId] = (offsets[side.participantId] ?? 0) + offset;
    }
  }
  return offsets;
}

function filterMatchUps({
  matchUps,
  excludeMatchUpStatuses,
  participantIds,
}: {
  matchUps: MatchUp[];
  excludeMatchUpStatuses: (MatchUpStatusUnion | undefined)[];
  participantIds?: string[];
}) {
  return matchUps?.filter((matchUp) => {
    return (
      (countsLines(matchUp) || !excludeMatchUpStatuses.includes(matchUp.matchUpStatus)) &&
      (!participantIds?.length ||
        intersection(participantIds, [getSideId(matchUp, 0), getSideId(matchUp, 1)]).length === 2)
    );
  });
}

function manualScoring(match: MatchUp) {
  return match.disableAutoCalc ?? (match as { _disableAutoCalc?: boolean })._disableAutoCalc;
}

// Count the same lines in totals and in each participant's record, including a fresh tally after reload.
function standingLines(match: MatchUp) {
  const lines = match.tieMatchUps;
  if (
    !lines ||
    !teamDecisionStands(match.matchUpStatus) ||
    manualScoring(match) ||
    match.tieFormat?.scoreSource === TieScoreSourceEnum.REPORTED
  )
    return lines;
  if (!match.score?.sets?.length) return [];
  const ids = exitScoreLines(match);
  return ids ? lines.filter((line) => ids.includes(line.matchUpId)) : lines;
}

function computeTotals({
  filteredMatchUps,
  excludeMatchUpStatuses,
  matchUpFormat,
}: {
  filteredMatchUps: MatchUp[];
  excludeMatchUpStatuses: (MatchUpStatusUnion | undefined)[];
  matchUpFormat?: string;
}) {
  const allSetsCount = filteredMatchUps?.flatMap((matchUp) => {
    const { score } = matchUp;
    const tieMatchUps = standingLines(matchUp);
    return tieMatchUps && countsLines(matchUp)
      ? tieMatchUps
          .filter(({ matchUpStatus }) => !excludeMatchUpStatuses.includes(matchUpStatus))
          .flatMap(({ score }) => score?.sets?.length ?? 0)
      : (score?.sets?.length ?? 0);
  });
  const totalSets = allSetsCount?.reduce((a, b) => a + b, 0);

  const getGames = (score?: Score, format?: string) =>
    isCombinedPointFormat(format ?? matchUpFormat)
      ? 0
      : (score?.sets?.reduce((total, set) => total + (set?.side1Score ?? 0) + (set?.side2Score ?? 0), 0) ?? 0);
  const allGamesCount = filteredMatchUps?.flatMap((matchUp) => {
    const { score, matchUpFormat: format } = matchUp;
    const tieMatchUps = standingLines(matchUp);
    return tieMatchUps && countsLines(matchUp)
      ? tieMatchUps
          .filter(({ matchUpStatus }) => !excludeMatchUpStatuses.includes(matchUpStatus))
          .flatMap(({ score, matchUpFormat }) => getGames(score, matchUpFormat))
      : getGames(score, format);
  });
  const totalGames = allGamesCount?.reduce((a, b) => a + b, 0);

  return { totalSets, totalGames };
}

/**
 * A DUAL DECIDED BY WALKOVER WAS NOT PLAYED: it is tallied as a walkover, its lines' sets, games and results counted
 * nowhere. A line scored before the walkover stays on the record, but tallied it credited the dual's walkover with
 * games and sets no other walkover carries (found by randomized testing)
 */
const dualWalkover = (matchUpStatus?: MatchUpStatusUnion) => matchUpStatus === WALKOVER;

/** a TEAM dual is counted by its lines, whatever its own status, unless a walkover decided it: then it is a walkover */
export const countsLines = (matchUp: MatchUp) => !!matchUp.tieMatchUps && !dualWalkover(matchUp.matchUpStatus);

type GetMatchUpContributionArgs = {
  /** where the contribution is added; omitted, it comes back on its own, keyed like a ledger */
  ledger?: TallyLedger;
  matchUp: MatchUp;
  matchUpFormat?: string;
  tallyPolicy?: RoundRobinTallyPolicy;
  pressureRating?: boolean;
  perPlayer?: number;
};

/**
 * One matchUp's share of the ledger, added into `ledger` (participants keep the order they first appear in), or
 * returned alone when no ledger is given: a pure function of the one matchUp, so a changed result can replace exactly
 * its own share. `perPlayer` comes back as 0 after a TEAM matchUp: expected-set denominators do not apply to a team
 * group (V1-8).
 */
export function getMatchUpContribution({
  ledger,
  matchUp,
  matchUpFormat,
  tallyPolicy,
  pressureRating,
  perPlayer,
}: GetMatchUpContributionArgs): { contribution: TallyLedger; perPlayer?: number } {
  const contribution: TallyLedger = ledger ?? Object.create(null); // as participantResults (#242, #244)
  const { matchUpStatus, tieFormat, score, winningSide, sides } = matchUp;
  const tieMatchUps = standingLines(matchUp);
  // A group refresh has no format for the team aggregate. A level result
  // uses the same scoring contract here as when the group was first tallied.
  if (tieMatchUps?.length && matchUpStatus === COMPLETED && !winningSide) matchUpFormat ??= DUAL_TALLY_FORMAT;

  // first-class (NATIVE) with fallback to the legacy `_disableAutoCalc` hydrated alias (LEGACY)
  const disableAutoCalc = manualScoring(matchUp);
  const manualGamesOverride =
    tieFormat && disableAutoCalc && tieFormat.collectionDefinitions.every(({ scoreValue }) => scoreValue);

  const winningParticipantId = winningSide && getWinningSideId(matchUp);
  const losingParticipantId = winningSide && getLosingSideId(matchUp);

  if (!winningParticipantId && !losingParticipantId) {
    perPlayer = processNoWinnerMatchUp({
      participantResults: contribution,
      manualGamesOverride,
      matchUpFormat: matchUp.matchUpFormat ?? matchUpFormat,
      isDrawn: isDrawnResult(matchUp, matchUpFormat),
      tallyPolicy,
      matchUpStatus,
      tieMatchUps,
      perPlayer,
      score,
      sides: sides as NonNullable<MatchUp['sides']>,
    });
  } else {
    checkInitializeParticipant(contribution, winningParticipantId);
    checkInitializeParticipant(contribution, losingParticipantId);

    perPlayer = processDecidedMatchUp({
      winningParticipantId,
      losingParticipantId,
      manualGamesOverride,
      participantResults: contribution,
      pressureRating,
      matchUpFormat: matchUp.matchUpFormat ?? matchUpFormat,
      matchUpStatus,
      tieMatchUps,
      tallyPolicy,
      winningSide,
      perPlayer,
      matchUp,
      score,
      sides,
    });
  }

  if (manualGamesOverride) {
    applyManualGamesOverride({ participantResults: contribution, score, sides });
  }

  const resultPoints = tallyPolicy?.resultPoints as ResultPoints | undefined;
  if (resultPoints?.rules) {
    applyResultPoints({ ledger: contribution, resultPoints, matchUp, isDrawn: isDrawnResult(matchUp, matchUpFormat) });
  }

  return { contribution, perPlayer };
}

function processNoWinnerMatchUp({
  matchUpFormat,
  tallyPolicy,
  isDrawn,
  participantResults,
  manualGamesOverride,
  matchUpStatus,
  tieMatchUps,
  perPlayer,
  score,
  sides,
}: {
  participantResults: TallyLedger;
  manualGamesOverride?: boolean;
  matchUpFormat?: string;
  tallyPolicy?: RoundRobinTallyPolicy;
  isDrawn: boolean;
  matchUpStatus?: MatchUpStatusUnion;
  tieMatchUps?: MatchUp[];
  perPlayer?: number;
  score?: Score;
  sides: Side[];
}) {
  if (isDrawn) {
    const sets = countSets({ score, matchUpFormat, matchUpStatus, tallyPolicy });
    const games = countGames({ score: score ?? {}, matchUpFormat, matchUpStatus, tallyPolicy });
    const { pointsTally } = countPoints({ score: score ?? {}, matchUpFormat });
    sides.forEach((side, index) => {
      const participantId = side.participantId;
      if (!participantId) return;
      checkInitializeParticipant(participantResults, participantId);
      const result = participantResults[participantId];
      result.matchUpsDrawn += 1;
      // who it was drawn with, for the graph measures (Sonneborn-Berger, Buchholz); written only on a participant who
      // drew, so a tally without draws keeps its shape
      const opponentId = sides[1 - index]?.participantId;
      if (opponentId) result.drawnWith = [...(result.drawnWith ?? []), opponentId];
      result.setsWon += sets[index];
      result.setsLost += sets[1 - index];
      result.gamesWon += games[index];
      result.gamesLost += games[1 - index];
      result.pointsWon += pointsTally[index];
      result.pointsLost += pointsTally[1 - index];
    });
  } else if (matchUpStatus && completedMatchUpStatuses.includes(matchUpStatus)) {
    const participantIdSide1 = getSideId({ sides }, 0);
    const participantIdSide2 = getSideId({ sides }, 1);
    if (participantIdSide1) {
      checkInitializeParticipant(participantResults, participantIdSide1);
      participantResults[participantIdSide1].matchUpsCancelled += 1;
    }
    if (participantIdSide2) {
      checkInitializeParticipant(participantResults, participantIdSide2);
      participantResults[participantIdSide2].matchUpsCancelled += 1;
    }
  } else if (tieMatchUps?.length) {
    perPlayer = 0;

    for (const tieMatchUp of tieMatchUps) {
      if (tieMatchUp.winningSide) {
        tallyTieMatchUpNoWinner({ participantResults, tieMatchUp, sides });
      }

      processScore({
        score: tieMatchUp.score,
        manualGamesOverride,
        participantResults,
        sides,
      });
    }
  } else {
    processScore({
      manualGamesOverride,
      participantResults,
      score,
      sides,
    });
  }

  return perPlayer;
}

function tallyTieMatchUpNoWinner({
  participantResults,
  tieMatchUp,
  sides,
}: {
  participantResults: TallyLedger;
  tieMatchUp: MatchUp;
  sides: Side[];
}) {
  const tieWinningParticipantId = sides?.find(({ sideNumber }) => sideNumber === tieMatchUp.winningSide)?.participantId;
  // the OTHER side (K10): v1 read the winning side twice, crediting the line winner with both a win and a loss
  const tieLosingParticipantId = sides?.find(({ sideNumber }) => sideNumber !== tieMatchUp.winningSide)?.participantId;
  if (tieWinningParticipantId && tieLosingParticipantId) {
    checkInitializeParticipant(participantResults, tieWinningParticipantId);
    checkInitializeParticipant(participantResults, tieLosingParticipantId);
    participantResults[tieWinningParticipantId].tieMatchUpsWon += 1;
    participantResults[tieLosingParticipantId].tieMatchUpsLost += 1;

    if (isMatchUpEventType(SINGLES)(tieMatchUp.matchUpType)) {
      participantResults[tieWinningParticipantId].tieSinglesWon += 1;
      participantResults[tieLosingParticipantId].tieSinglesLost += 1;
    } else if (isMatchUpEventType(DOUBLES)(tieMatchUp.matchUpType)) {
      participantResults[tieWinningParticipantId].tieDoublesWon += 1;
      participantResults[tieLosingParticipantId].tieDoublesLost += 1;
    }
  }
}

function processDecidedMatchUp({
  winningParticipantId,
  losingParticipantId,
  manualGamesOverride,
  participantResults,
  pressureRating,
  matchUpFormat,
  matchUpStatus,
  tieMatchUps,
  tallyPolicy,
  winningSide,
  perPlayer,
  matchUp,
  score,
  sides,
}: DecidedMatchArgs & { matchUp: MatchUp; tieMatchUps?: MatchUp[]; perPlayer?: number }) {
  if (matchUp.tieMatchUps?.length && (dualWalkover(matchUpStatus) || !tieMatchUps?.length)) {
    perPlayer = 0;
    processOutcome({
      winningParticipantId,
      losingParticipantId,
      participantResults,
      matchUpStatus,
    });
  } else if (tieMatchUps?.length) {
    perPlayer = 0;

    for (const tieMatchUp of tieMatchUps) {
      if (tieMatchUp.winningSide) {
        tallyTieMatchUpWithWinner({
          winningParticipantId,
          losingParticipantId,
          participantResults,
          tieMatchUp,
          winningSide,
        });
      }

      processMatchUp({
        matchUpFormat: tieMatchUp.matchUpFormat,
        matchUpStatus: tieMatchUp.matchUpStatus,
        matchUpType: tieMatchUp.matchUpType,
        score: tieMatchUp.score,
        sides: tieMatchUp.sides,
        winningParticipantId,
        losingParticipantId,
        manualGamesOverride,
        participantResults,
        isTieMatchUp: true,
        pressureRating,
        tallyPolicy,
        winningSide,
      });
    }
    processOutcome({
      winningParticipantId,
      losingParticipantId,
      participantResults,
      matchUpStatus,
    });
  } else {
    processMatchUp({
      matchUpFormat: matchUp.matchUpFormat ?? matchUpFormat,
      matchUpType: matchUp.matchUpType,
      isTieMatchUp: undefined,
      winningParticipantId,
      manualGamesOverride,
      losingParticipantId,
      participantResults,
      pressureRating,
      matchUpStatus,
      tallyPolicy,
      winningSide,
      score,
      sides,
    });
  }

  return perPlayer;
}

function tallyTieMatchUpWithWinner({
  winningParticipantId,
  losingParticipantId,
  participantResults,
  tieMatchUp,
  winningSide,
}: ResultSides & { tieMatchUp: MatchUp; winningSide: number }) {
  const { matchUpType } = tieMatchUp;
  const isDoubles = isMatchUpEventType(DOUBLES)(matchUpType);
  const isSingles = isMatchUpEventType(SINGLES)(matchUpType);

  const tieWonBySameTeam = tieMatchUp.winningSide === winningSide;
  const tieWinnerId = tieWonBySameTeam ? winningParticipantId : losingParticipantId;
  const tieLoserId = tieWonBySameTeam ? losingParticipantId : winningParticipantId;

  applyTieResult(participantResults, tieWinnerId, 'Won', isSingles, isDoubles);
  applyTieResult(participantResults, tieLoserId, 'Lost', isSingles, isDoubles);
}

function applyTieResult(
  participantResults: TallyLedger,
  participantId: string | 0 | undefined,
  suffix: 'Won' | 'Lost',
  isSingles: boolean,
  isDoubles: boolean,
) {
  if (!participantId) return;
  participantResults[participantId][`tieMatchUps${suffix}`] += 1;
  if (isSingles) participantResults[participantId][`tieSingles${suffix}`] += 1;
  if (isDoubles) participantResults[participantId][`tieDoubles${suffix}`] += 1;
}

function applyManualGamesOverride({
  participantResults,
  score,
  sides,
}: {
  participantResults: TallyLedger;
  score?: Score;
  sides?: Side[];
}) {
  // a score without sets (a string-only score) contributes no games
  const gamesWonSide1 = score?.sets?.reduce((total: number, set: SetType) => total + (set?.side1Score ?? 0), 0) ?? 0;
  const gamesWonSide2 = score?.sets?.reduce((total: number, set: SetType) => total + (set?.side2Score ?? 0), 0) ?? 0;

  const side1participantId = sides?.find(({ sideNumber }: Side) => sideNumber === 1)?.participantId;
  const side2participantId = sides?.find(({ sideNumber }: Side) => sideNumber === 2)?.participantId;

  checkInitializeParticipant(participantResults, side1participantId);
  checkInitializeParticipant(participantResults, side2participantId);

  if (side1participantId) {
    participantResults[side1participantId].gamesWon += gamesWonSide1;
    participantResults[side1participantId].gamesLost += gamesWonSide2;
  }

  if (side2participantId) {
    participantResults[side2participantId].gamesWon += gamesWonSide2;
    participantResults[side2participantId].gamesLost += gamesWonSide1;
  }
}

function getWinningSideId(matchUp: MatchUp) {
  const winnerIndex = matchUp.winningSide! - 1;
  return getSideId(matchUp, winnerIndex);
}

function getLosingSideId(matchUp: MatchUp) {
  const loserIndex = 1 - (matchUp.winningSide! - 1);
  return getSideId(matchUp, loserIndex);
}

/**
 * The participantId on one side of a decided matchUp.
 *
 * Returned `'foo'` — a literal string — when `sides` or the indexed side was absent, from 2021
 * until 7.0.0. That is a participantId as far as everything downstream is concerned, so a tally run
 * over stored (non-hydrated) matchUps keyed every result to a participant named `foo` rather than
 * failing. Two `console.log` calls shipped with it.
 *
 * The caller now refuses that input up front, so this returning `undefined` is unreachable defence
 * rather than a fallback anyone should rely on.
 */
function getSideId(matchUp: Pick<MatchUp, 'sides'>, index: number) {
  return matchUp?.sides?.[index]?.participantId;
}

export function checkInitializeParticipant(participantResults: TallyLedger, participantId: string | 0 | undefined) {
  if (participantId && !participantResults[participantId])
    participantResults[participantId] = {
      allDefaults: 0,
      defaults: 0,
      defeats: [],
      gamesLost: 0,
      gamesWon: 0,
      matchUpsCancelled: 0,
      matchUpsDrawn: 0,
      matchUpsLost: 0,
      matchUpsWon: 0,
      pointsLost: 0,
      pointsWon: 0,
      pressureScores: [],
      ratingVariation: [],
      retirements: 0,
      setsLost: 0,
      setsWon: 0,
      tieSinglesWon: 0,
      tieSinglesLost: 0,
      tieDoublesWon: 0,
      tieDoublesLost: 0,
      tieMatchUpsLost: 0,
      tieMatchUpsWon: 0,
      victories: [],
      walkovers: 0,
    };
}

function processScore({
  manualGamesOverride,
  participantResults,
  score,
  sides,
}: {
  manualGamesOverride?: boolean;
  participantResults: TallyLedger;
  score?: Score;
  sides: Side[];
}) {
  const { sets } = score ?? {};
  const gamesTally: number[][] = [[], []];
  const setsTally = [0, 0];

  for (const set of sets ?? []) {
    const { winningSide: setWinningSide, side1Score, side2Score } = set;
    if (setWinningSide) setsTally[setWinningSide - 1] += 1;
    gamesTally[0].push(ensureInt(side1Score || 0));
    gamesTally[1].push(ensureInt(side2Score || 0));
  }

  const gamesTotal = [gamesTally[0].reduce((a, b) => a + b, 0), gamesTally[1].reduce((a, b) => a + b, 0)];

  sides.forEach((side, i) => {
    const { participantId } = side;
    if (participantId) {
      checkInitializeParticipant(participantResults, participantId);
      participantResults[participantId].setsWon += setsTally[i];
      participantResults[participantId].setsLost += setsTally[1 - i];
      if (!manualGamesOverride) {
        participantResults[participantId].gamesWon += gamesTotal[i];
        participantResults[participantId].gamesLost += gamesTotal[1 - i];
      }
    }
  });
}

function processMatchUp({
  winningParticipantId,
  manualGamesOverride,
  losingParticipantId,
  participantResults,
  pressureRating,
  matchUpFormat,
  matchUpStatus,
  isTieMatchUp,
  matchUpType,
  tallyPolicy,
  winningSide,
  score,
  sides,
}: DecidedMatchArgs & { isTieMatchUp?: boolean; matchUpType?: MatchUp['matchUpType'] }) {
  const winningSideIndex = winningSide && winningSide - 1;
  const losingSideIndex = 1 - winningSideIndex;

  if (pressureRating && matchUpType === SINGLES) {
    calculatePressureRatings({ participantResults, sides, score });
  }

  if (!isTieMatchUp) {
    processOutcome({
      winningParticipantId,
      losingParticipantId,
      participantResults,
      matchUpStatus,
    });
  }

  const setsTally = countSets({
    matchUpStatus,
    matchUpFormat,
    tallyPolicy,
    winningSide,
    score,
  });
  const gamesTally = countGames({
    matchUpStatus,
    matchUpFormat,
    tallyPolicy,
    winningSide,
    score,
  });
  const { pointsTally } = countPoints({ score, matchUpFormat });

  if (winningParticipantId) {
    participantResults[winningParticipantId].setsWon += setsTally[winningSideIndex];
    participantResults[winningParticipantId].setsLost += setsTally[losingSideIndex];

    if (!manualGamesOverride) {
      participantResults[winningParticipantId].gamesWon += gamesTally[winningSideIndex];
      participantResults[winningParticipantId].gamesLost += gamesTally[losingSideIndex];
    }

    participantResults[winningParticipantId].pointsWon += pointsTally[winningSideIndex];
    participantResults[winningParticipantId].pointsLost += pointsTally[losingSideIndex];
  }
  if (losingParticipantId) {
    participantResults[losingParticipantId].setsWon += setsTally[losingSideIndex];
    participantResults[losingParticipantId].setsLost += setsTally[winningSideIndex];

    if (!manualGamesOverride) {
      participantResults[losingParticipantId].gamesWon += gamesTally[losingSideIndex];
      participantResults[losingParticipantId].gamesLost += gamesTally[winningSideIndex];
    }

    participantResults[losingParticipantId].pointsWon += pointsTally[losingSideIndex];
    participantResults[losingParticipantId].pointsLost += pointsTally[winningSideIndex];
  }
}

function processOutcome({
  winningParticipantId,
  losingParticipantId,
  participantResults,
  matchUpStatus,
}: ResultSides & { matchUpStatus?: MatchUpStatusUnion }) {
  if (losingParticipantId) {
    if (matchUpStatus === WALKOVER) participantResults[losingParticipantId].walkovers += 1;
    if (matchUpStatus === DEFAULTED) participantResults[losingParticipantId].defaults += 1;
    if (matchUpStatus === RETIRED) participantResults[losingParticipantId].retirements += 1;

    // attribute to catch all scenarios where participant terminated matchUp irregularly
    if (isExit(matchUpStatus)) participantResults[losingParticipantId].allDefaults += 1;

    participantResults[losingParticipantId].matchUpsLost += 1;
  }

  if (winningParticipantId) {
    participantResults[winningParticipantId].matchUpsWon += 1;
  }

  if (losingParticipantId && winningParticipantId) {
    participantResults[losingParticipantId].defeats.push(winningParticipantId);
    participantResults[winningParticipantId].victories.push(losingParticipantId);
  }
}

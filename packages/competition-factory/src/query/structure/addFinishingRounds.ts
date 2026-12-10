import { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
import { finishingRoundRuntime } from '@Tools/finishingRoundRuntime';
import { validMatchUps } from '@Validators/validMatchUp';
import { generateRange } from '@Tools/arrays';

// constants and types
import { INVALID_VALUES, MISSING_MATCHUPS } from '@Constants/errorConditionConstants';
import { ResultType } from '@Types/factoryTypes';
import { MatchUp } from '@Types/tournamentTypes';

// This module is also the `competition-factory/finishing-rounds` entry point, whose declarations are bundled on their
// own: the model types `addFinishingRounds` reads and returns are exported here so a consumer of the subpath can name
// them (`verify:nameable-types`).
export type {
  Address,
  AllocatedCourt,
  BiographicalInformation,
  Category,
  CollectionAssignment,
  CollectionDefinition,
  CollectionGroup,
  CollectionValueProfile,
  Contact,
  CourtPosition,
  DelegatedOutcome,
  Extension,
  Game,
  MatchUp,
  MatchUpFinishingPositionRange,
  MatchUpSchedule,
  OnlineResource,
  Participant,
  Penalty,
  Person,
  Point,
  ScheduleLock,
  Score,
  Set,
  Shot,
  Side,
  TeamAttribute,
  TeamColors,
  TeamCompetitor,
  TeamPaletteColor,
  TieFormat,
  TimeItem,
  UnifiedParticipantID,
  UnifiedPersonID,
  WeightUnitEnum,
  WinCriteria,
} from '@Types/tournamentTypes';
export type { PresenceAttestation } from '@Types/presenceTypes';

type AddFinishingRoundsArgs = {
  finishingPositionOffset?: number;
  finishingPositionLimit?: number;
  positionsFed?: number;
  roundsCount?: number;
  roundLimit?: number;
  matchUps: MatchUp[];
  lucky?: boolean;
  fmlc?: boolean;
};

/**
 * Stamps `finishingRound` and `finishingPositionRange` onto every matchUp in `matchUps`.
 *
 * MUTATES IN PLACE and returns the SAME array reference. Callers may therefore ignore the return
 * value entirely — `courthive-rankings` does exactly that when backfilling externally-authored
 * records, and the generators inside the factory do the same in effect.
 *
 * TAKES A MATCHUPS ARRAY, not a drawId. `paramsMiddleware` resolves `drawId` into a
 * `drawDefinition` and stops there; it does not gather matchUps. An engine caller writing
 * `addFinishingRounds({ drawId })` therefore supplies nothing, and this used to answer `[]` — which
 * is worse here than elsewhere, because the shape a caller naturally writes is
 * `matchUps = addFinishingRounds({ matchUps })`, and an empty return SILENTLY REPLACES their list.
 */
export function addFinishingRounds({
  finishingPositionOffset = 0,
  finishingPositionLimit,
  positionsFed,
  roundsCount,
  roundLimit,
  matchUps,
  lucky,
  fmlc,
}: AddFinishingRoundsArgs): MatchUp[] | ResultType {
  if (!validMatchUps(matchUps)) return { error: MISSING_MATCHUPS };

  const { roundProfile, roundNumbers = [] } = getRoundMatchUps({
    interpolate: true, // for structures which do not contain a final round of one matchUps (structure winner)
    matchUps,
  });

  roundsCount = roundsCount ?? Math.max(...roundNumbers, 0);

  // for qualifying, offset the final round so that qualifyinground is finishingRound
  const finishingRoundOffset = roundLimit ? roundsCount - roundLimit : 0;

  // for QUALIFYING draws the best finishingPosition is equal to the number of matchUps in the final round of the structure
  const minQualifyingPosition =
    finishingRoundOffset && roundProfile?.[roundsCount - finishingRoundOffset]?.matchUpsCount;

  const roundMatchUpsCountArray = Object.values(roundProfile ?? {}).map(finishingRoundRuntime.matchUpsCount);

  // set when finishingPositionLimit is below a round's lowest position
  let belowRange = false;

  // returns a range for array of possible finishing drawPositions
  const finishingRange = (positionRange: number[], winner?: boolean) => {
    let minFinishingPosition = Math.min(...positionRange);

    // only modify for qualifying when the minFinishingPosition is 1
    // and when the finishingRange is being calculated for a matchUp winner
    if (minQualifyingPosition && winner && minFinishingPosition === 1) {
      minFinishingPosition = minQualifyingPosition;
    }
    let maxFinishingPosition = Math.max(...positionRange);
    // a limit caps the range; one below the range's lowest position cannot (see the refusal below)
    if (finishingPositionLimit && maxFinishingPosition > finishingPositionLimit) {
      if (minFinishingPosition > finishingPositionLimit) belowRange = true;
      maxFinishingPosition = finishingPositionLimit;
    }
    return [minFinishingPosition, maxFinishingPosition];
  };

  const roundFinishingData =
    roundProfile &&
    Object.assign(
      {},
      ...roundNumbers.map((roundNumber) => {
        const finishingRound = (roundsCount ?? 0) + 1 - roundNumber - finishingRoundOffset;
        const matchUpsCount = roundProfile[roundNumber].matchUpsCount;
        const finishingData: {
          finishingRound: number;
          finishingPositionRange?: { loser: number[]; winner: number[] };
        } = {
          finishingRound,
        };

        const upcomingMatchUps = roundMatchUpsCountArray.slice(roundNumber - 1).reduce((a, b) => a + (b || 0), 0);
        // in the case of FMLC the finishingPositionRange in consolation is not modified after first fed round
        const fmlcException = fmlc && roundNumber !== 1;
        const rangeOffset = 1 + finishingPositionOffset + (fmlcException ? (positionsFed ?? 0) : 0);
        const finalPosition = 1;
        const positionRange = generateRange(
          rangeOffset,
          lucky ? rangeOffset + matchUpsCount * 2 : upcomingMatchUps + rangeOffset + finalPosition,
        );
        const slicer = upcomingMatchUps + finalPosition - matchUpsCount;
        const loser = finishingRange(positionRange.slice(slicer));
        const winner = finishingRange(positionRange.slice(0, slicer), true);
        // A RANGE THAT CANNOT BE DERIVED IS ABSENT, as it is on a matchUp with no roundNumber: a structure whose rounds
        // are not all numbered (results-only records: one numbered matchUp among unnumbered ones) leaves a slice empty,
        // and the minimum of nothing is Infinity, which was stored (record soak 2026-11-18) and serialised as null
        const derived = [...loser, ...winner].every((position) => Number.isFinite(position));
        if (derived) finishingData.finishingPositionRange = { loser, winner };

        return { [roundNumber]: finishingData };
      }),
    );

  // a finishing limit below a round's lowest position would give that round an inverted range, e.g. [3, 2]:
  // refused before any matchUp is stamped
  if (belowRange) return { error: INVALID_VALUES, info: 'finishingPositionLimit is below a round lowest position' };

  const logMissingRound = finishingRoundRuntime.logger?.();
  matchUps.filter(Boolean).forEach((matchUp) => {
    const roundData = matchUp.roundNumber && roundFinishingData[matchUp.roundNumber];
    if (!roundData) logMissingRound?.({ method: 'addFinishingRounds', roundFinishingData, matchUp });
    matchUp.finishingRound = roundData?.finishingRound;
    matchUp.finishingPositionRange = roundData?.finishingPositionRange;
  });

  return matchUps;
}

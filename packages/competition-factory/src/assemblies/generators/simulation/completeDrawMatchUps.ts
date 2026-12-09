import { automatedPlayoffPositioning } from '@Mutate/drawDefinitions/automatedPlayoffPositioning';
import { attachGeneratedLineUps } from '@Mutate/matchUps/lineUps/attachGeneratedLineUps';
import { getLuckyDrawRoundStatus } from '@Query/drawDefinition/getLuckyDrawRoundStatus';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { recordSetMatchUpStatus, recorded } from '@Mutate/simulation/scenarioRecorder';
import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { generateLineUps } from '@Generators/participants/generateLineUps';
import { generateOutcome } from '@Generators/simulation/generateOutcome';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import type { CompleteDrawMatchUpsArgs } from '@Types/mocksTypes';
import { structureSort } from '@Functions/sorters/structureSort';
import { matchUpSort } from '@Functions/sorters/matchUpSort';
import { getMatchUpId } from '@Functions/global/extractors';
import { intersection } from '@Tools/arrays';

// writes logged when a scenario is recorded (see scenarioRecorder)
const automatedPlayoffPositioningRecorded = recorded('automatedPlayoffPositioning', automatedPlayoffPositioning);
const attachLineUpsRecorded = recorded('attachGeneratedLineUps', attachGeneratedLineUps);

// constants and types
import type { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import { MAIN, PLAY_OFF, QUALIFYING, WIN_RATIO } from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/matchUpTypes';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { ASCENDING } from '@Constants/sortingConstants';
import type { MatchUpsMap } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import { RANKING } from '@Constants/scaleConstants';
import {
  ErrorType,
  INVALID_VALUES,
  INVALID_EVENT_TYPE,
  MISSING_DRAW_DEFINITION,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';
import {
  ABANDONED,
  BYE,
  CANCELLED,
  COMPLETED,
  DEAD_RUBBER,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * A TEAM draw's lineUps, through generation and explicit whole-draw attachment: each team's players from its own
 * roster (by the event category's ranking when it has one, else in roster order), by collection gender, at most
 * one singles position each, and never a player who belongs to another team of the event. The lineUps are written
 * to the draw (with its change notice) and the pairs they need are added.
 *
 * Before, a draw without a category assigned players per first-round tieMatchUp instead (through
 * the public method; the record changes shape, part of the one regeneration of seeded records).
 */
function assignDrawLineUps({
  tournamentRecord,
  drawDefinition,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  event?: Event;
}) {
  // generateLineUps refuses a draw whose event is not TEAM, then one without a record, before it generates anything
  if (event?.eventType !== TEAM_EVENT) return { error: INVALID_EVENT_TYPE };
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  const categoryName = event.category?.ageCategoryCode || event.category?.categoryName;
  const scaleAccessor = categoryName ? { scaleName: categoryName, sortOrder: ASCENDING, scaleType: RANKING } : {};
  const generated = generateLineUps({
    exclusiveSingles: true,
    singlesOnly: true,
    tournamentRecord,
    drawDefinition,
    scaleAccessor,
    event,
  });
  if (generated.error || !generated.lineUps || !generated.participantsToAdd) return generated;
  const result = attachLineUpsRecorded({
    tournamentRecord,
    event,
    drawDefinition,
    lineUps: generated.lineUps,
    participantsToAdd: generated.participantsToAdd,
  });
  return result.error ? result : undefined;
}

// played, or settled without being played: anything else is still to play
const SETTLED_STATUSES = new Set<string>([BYE, DOUBLE_WALKOVER, DOUBLE_DEFAULT, DEAD_RUBBER, ABANDONED, CANCELLED]);

function remainingMatchUps(drawDefinition: DrawDefinition): number {
  return (getAllDrawMatchUps({ drawDefinition, inContext: true }).matchUps ?? []).filter(
    (matchUp) =>
      !matchUp.winningSide && !SETTLED_STATUSES.has(matchUp.matchUpStatus as string) && !matchUp.collectionId,
  ).length;
}

// Helper to complete matchups for a structure
function completeStructureMatchUps({
  structure,
  matchUpsMap,
  drawDefinition,
  tournamentRecord,
  event,
  matchUpStatusProfile,
  matchUpFormat,
  matchUpStatus,
  scoreString,
  randomWinningSide,
  completionGoal,
  completedCount,
  roundNumber: roundNumberFilter,
  maxRoundNumber,
  leafStructureIds,
  random,
}: CompleteDrawMatchUpsArgs & {
  structure: Structure;
  matchUpsMap?: MatchUpsMap;
  drawDefinition: DrawDefinition;
  matchUpStatus?: typeof COMPLETED;
  scoreString?: string;
  completedCount: { value: number };
  maxRoundNumber?: number;
  leafStructureIds?: string[];
}) {
  const matchUps = getAllStructureMatchUps({
    contextFilters: { matchUpTypes: [DOUBLES, SINGLES] },
    afterRecoveryTimes: false,
    tournamentRecord,
    inContext: true,
    drawDefinition,
    matchUpsMap,
    structure,
    event,
  }).matchUps;

  const sortedMatchUpIds = matchUps
    .filter(
      ({ winningSide, roundNumber, structureId }) =>
        !winningSide &&
        (!roundNumberFilter || roundNumber === roundNumberFilter) &&
        (!maxRoundNumber || (roundNumber ?? 0) <= maxRoundNumber) &&
        (!leafStructureIds || leafStructureIds.includes(structureId)),
    )
    .sort(matchUpSort)
    .map(getMatchUpId);

  /**
   * The structure is re-read (hydrated) once per ROUND, not once per matchUp. Within a structure a round's
   * matchUps do not depend on one another: completing one advances its winner into the NEXT round, so the
   * readiness and sides of its siblings read before it are the readiness and sides they still have.
   * Re-reading per matchUp made completion quadratic (measured 2026-10-18: 1.8 s at 32, 7.7 s at 64, 32 s at
   * 128). The exception is a TEAM dual's tieMatchUps, where one result can decide the dual for the
   * others: those are still read one by one. The outcome draws keep their order, so the record is the same.
   */
  const roundKeyOf = new Map(
    matchUps.map((matchUp) => [matchUp.matchUpId, matchUp.matchUpTieId ? undefined : String(matchUp.roundNumber)]),
  );
  let readRound: string | undefined;
  let roundMatchUps: HydratedMatchUp[] = [];

  for (const matchUpId of sortedMatchUpIds) {
    if (!Number.isNaN(Number(completionGoal)) && completedCount.value >= completionGoal!) break;

    const roundKey = roundKeyOf.get(matchUpId);
    if (roundKey === undefined || roundKey !== readRound) {
      roundMatchUps = getAllStructureMatchUps({
        matchUpFilters: { matchUpTypes: [DOUBLES, SINGLES] },
        afterRecoveryTimes: false,
        tournamentRecord,
        inContext: true,
        drawDefinition,
        matchUpsMap,
        structure,
        event,
      }).matchUps;
      readRound = roundKey;
    }

    const targetMatchUp = roundMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId);

    const isDoubleExit =
      targetMatchUp?.matchUpStatus !== undefined &&
      [DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(targetMatchUp.matchUpStatus);

    if (targetMatchUp?.readyToScore && !isDoubleExit) {
      // a random completion forces no winner: winningSide is left undefined rather than false
      const winningSide = randomWinningSide ? undefined : 1;
      const result = smartComplete({
        matchUpStatusProfile,
        tournamentRecord,
        drawDefinition,
        targetMatchUp,
        matchUpFormat,
        matchUpStatus,
        scoreString,
        winningSide,
        random,
        event,
      });

      if (result?.error) return result;

      completedCount.value += 1;
    }
  }
  return undefined;
}

type CompleteDrawMatchUpsResult = {
  awaitingLuckySelection?: LuckySelection[];
  completeRoundRobinPlayoffs?: boolean;
  completedCount?: number;
  remainingCount?: number;
  success?: boolean;
  error?: ErrorType;
};

export function completeDrawMatchUps(params: CompleteDrawMatchUpsArgs): CompleteDrawMatchUpsResult {
  const {
    matchUpStatusProfile,
    completeAllMatchUps,
    roundsToComplete,
    randomWinningSide,
    tournamentRecord,
    completionGoal,
    drawDefinition,
    roundNumber,
    stageSequence,
    random,
    stage,
    event,
  } = params;

  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const matchUpFormat = params.matchUpFormat || drawDefinition.matchUpFormat || event?.matchUpFormat;
  // a draw definition without structures has nothing to complete
  const sortedStructures: (Structure & { structures?: Structure[] })[] = (drawDefinition.structures ?? [])
    .slice()
    .sort(structureSort);
  const completedCount = { value: 0 };

  const { matchUps: firstRoundDualMatchUps } = getAllDrawMatchUps({
    matchUpFilters: { matchUpTypes: [TEAM], roundNumbers: [1] },
    contextFilters: { stages: [MAIN, QUALIFYING] },
    inContext: true,
    drawDefinition,
  });

  if (firstRoundDualMatchUps?.length) {
    const result = assignDrawLineUps({ event, tournamentRecord, drawDefinition });
    if (result?.error) return result;
  }

  // a score string completes every matchUp with that score; anything else (true, or an empty string) generates them
  const scoreString = typeof completeAllMatchUps === 'string' && completeAllMatchUps ? completeAllMatchUps : undefined;
  const matchUpStatus = scoreString ? COMPLETED : undefined;

  const isRoundRobinWithPlayoff = roundRobinWithPlayoff(sortedStructures);

  /**
   * `structureIds` narrows completion to named structures. Omitted, every structure is completed,
   * which is the long-standing behaviour and the default.
   *
   * Added for TMX's "Complete all matchUps" control, which is scoped to the STRUCTURE a director is
   * looking at. TMX had its own loop for that, and that loop filtered incomplete matchUps as
   * `!winningSide && matchUpStatus !== BYE` — so a DOUBLE_WALKOVER, which has no winningSide, was
   * OVERWRITTEN with an ordinary result. This function already excludes double exits (see
   * `isDoubleExit` below), so giving it the one thing it lacked lets that duplicate go away rather
   * than be repaired.
   *
   * Filtered alongside the existing `stage` / `stageSequence` narrowing in the same loop, so the
   * three compose: an unknown id simply matches nothing.
   */
  const requestedStructureIds = params.structureIds;
  /**
   * A requested id matches a top-level structure EITHER by its own id OR by one of its CHILD
   * structure ids.
   *
   * Round-robin matchUps belong to the child groups, not to the CONTAINER, so a caller holding a
   * group's id is holding the id of the thing it actually wants to complete. Matching only
   * top-level ids made that silently complete NOTHING — measured: ROUND_ROBIN 16, container id ->
   * 24 completed, the four child ids -> 0. A filter whose wrong answer is silence is the worst
   * shape available, and TMX's own loop resolves containers to children exactly this way, so the
   * first port of it would have hit this.
   */
  const structureIds = sortedStructures
    .filter(
      (structure) =>
        !requestedStructureIds?.length ||
        requestedStructureIds.includes(structure.structureId) ||
        (structure.structures ?? []).some((child) => requestedStructureIds.includes(child.structureId)),
    )
    .map(({ structureId }) => structureId);

  /**
   * ...but matching a container BY a child id must not widen the request to the whole container.
   * Completion reads every matchUp of the container, so without a leaf scope one round-robin group
   * completed all of them — measured: ROUND_ROBIN 16, one child id -> 24 completed across four
   * groups. Named by its own id, a container still completes every group; named by child ids, only
   * those children's matchUps (inContext they carry the CHILD's structureId) are completed.
   */
  const getLeafStructureIds = (structure: {
    structureId: string;
    structures?: { structureId: string }[];
  }): string[] | undefined => {
    if (!requestedStructureIds?.length || requestedStructureIds.includes(structure.structureId)) return undefined;
    return (structure.structures ?? [])
      .map((child) => child.structureId)
      .filter((childId) => requestedStructureIds.includes(childId));
  };

  // fixed before anything is played, so the rounds a call completes are counted from where it started
  const roundBounds = roundBoundsOf({ sortedStructures, structureIds, roundsToComplete, getLeafStructureIds });
  if (roundBounds.error) return roundBounds;

  // Multi-pass loop: after each pass, cross-structure advancement (via directParticipants)
  // may populate positions in downstream structures, making new matchUps ready to complete.
  // This is necessary for DOUBLE_ELIMINATION where the main final and decider depend on
  // participants advancing from the consolation/backdraw structure.
  // The matchUpsMap must be refreshed each pass to reflect updated draw positions.
  const maxPasses = 10;
  let passCount = 0;
  let previousCompleted = -1;
  while (
    completedCount.value > previousCompleted &&
    (completionGoal === undefined || completedCount.value < completionGoal) &&
    passCount < maxPasses
  ) {
    passCount++;
    previousCompleted = completedCount.value;

    // Refresh matchUpsMap to reflect cross-structure position assignments from prior pass
    const { matchUpsMap: refreshedMap } = getAllDrawMatchUps({
      matchUpFilters: { matchUpTypes: [TEAM], roundNumbers: [1] },
      contextFilters: { stages: [MAIN, QUALIFYING] },
      inContext: true,
      drawDefinition,
    });

    for (const structureId of structureIds) {
      if (completionGoal !== undefined && completedCount.value >= completionGoal) break;
      // structureIds are read from the draw's own structures, so each is found
      const structure = sortedStructures.find((structure) => structure.structureId === structureId);
      if (!structure || !inStageScope(structure, stage, stageSequence)) continue;

      const result = completeStructureMatchUps({
        structure,
        matchUpsMap: refreshedMap,
        drawDefinition,
        tournamentRecord,
        event,
        matchUpStatusProfile,
        matchUpFormat,
        matchUpStatus,
        scoreString,
        randomWinningSide,
        completionGoal,
        completedCount,
        roundNumber,
        maxRoundNumber: roundBounds.maxRoundNumbers?.get(structureId),
        leafStructureIds: getLeafStructureIds(structure),
        random,
      });
      if (result?.error) return result;

      if (isRoundRobinWithPlayoff && structure.finishingPosition === WIN_RATIO && params.completeRoundRobinPlayoffs) {
        automatedPlayoffPositioningRecorded({
          structureId: structure.structureId,
          applyPositioning: true,
          drawDefinition,
        });
      }
    }
  }

  // the certificate: what is still to play. `success` says the calls succeeded, not that the draw is done
  return {
    ...SUCCESS,
    completedCount: completedCount.value,
    remainingCount: remainingMatchUps(drawDefinition),
    ...luckySelections(drawDefinition, structureIds),
  };
}

type LuckySelection = { structureId: string; roundNumber: number };

/** a structure in the requested stage and stageSequence, where either is requested */
function inStageScope(structure: Structure, stage?: string, stageSequence?: number): boolean {
  return (!stage || structure.stage === stage) && (!stageSequence || structure.stageSequence === stageSequence);
}

function roundRobinWithPlayoff(sortedStructures: Structure[]): boolean {
  return (
    sortedStructures.length === 2 &&
    sortedStructures[0].finishingPosition === WIN_RATIO &&
    intersection(
      sortedStructures.map(({ stage }) => stage),
      [MAIN, PLAY_OFF],
    ).length === 2
  );
}

type RoundBoundsArgs = {
  getLeafStructureIds: (structure: Structure) => string[] | undefined;
  sortedStructures: Structure[];
  roundsToComplete?: number;
  structureIds: string[];
};

/**
 * `roundsToComplete`: per structure, the last round a call may complete, counted from the structure's
 * first round with a matchUp still to play (for a round robin, across the groups in scope). Rounds that
 * become playable during the call, in this structure or one it feeds, are completed up to that bound.
 */
function roundBoundsOf({ sortedStructures, structureIds, roundsToComplete, getLeafStructureIds }: RoundBoundsArgs): {
  maxRoundNumbers?: Map<string, number>;
  error?: ErrorType;
} {
  if (roundsToComplete === undefined) return {};
  if (!Number.isInteger(roundsToComplete) || roundsToComplete < 1) return { error: INVALID_VALUES };

  const maxRoundNumbers = new Map<string, number>();
  for (const structure of sortedStructures.filter(({ structureId }) => structureIds.includes(structureId))) {
    const leafStructureIds = getLeafStructureIds(structure);
    const children = structuresOf(structure);
    const scopes = children
      ? children.filter(({ structureId }) => !leafStructureIds || leafStructureIds.includes(structureId))
      : [structure];
    const openRounds = scopes
      .flatMap((scope) => matchUpsOf(scope) ?? [])
      .filter((matchUp) => !matchUp.winningSide && !SETTLED_STATUSES.has(matchUp.matchUpStatus as string))
      .map(({ roundNumber }) => roundNumber ?? 0);
    // a structure with nothing left to play gets a bound that admits nothing
    maxRoundNumbers.set(structure.structureId, openRounds.length ? Math.min(...openRounds) + roundsToComplete - 1 : -1);
  }
  return { maxRoundNumbers };
}

/**
 * Where completion stopped for a lucky loser choice: `{ awaitingLuckySelection }`, or nothing.
 *
 * Completion never makes that choice. A round fed by a lucky loser keeps an open position until one is
 * placed, so none of its matchUps is ready and the driver stops there by itself (measured across lucky
 * draws of 5 to 48). This names the round, so a caller can hand the choice to whoever makes it.
 */
function luckySelections(
  drawDefinition: DrawDefinition,
  structureIds: string[],
): { awaitingLuckySelection?: LuckySelection[] } {
  const awaitingLuckySelection: LuckySelection[] = structureIds.flatMap((structureId) => {
    const round = getLuckyDrawRoundStatus({ drawDefinition, structureId }).rounds?.find(
      ({ needsLuckySelection }) => needsLuckySelection,
    );
    return round ? [{ structureId, roundNumber: round.roundNumber }] : [];
  });
  return awaitingLuckySelection.length ? { awaitingLuckySelection } : {};
}

type GenerateOutcomeArgs = Parameters<typeof generateOutcome>[0];
type ScoreStringArgs = Parameters<typeof generateOutcomeFromScoreString>[0];
type SetMatchUpStatusArgs = Parameters<typeof setMatchUpStatus>[0];

/** one matchUp's completion; without a `tournamentRecord` (a mocksEngine draw) only the draw is written */
type DrawMatchUpCompletion = {
  matchUpStatusCode?: MatchUp['matchUpStatusCode'];
  sideStatusCodes?: MatchUp['sideStatusCodes'];
  matchUpStatusProfile?: GenerateOutcomeArgs['matchUpStatusProfile'];
  policyDefinitions?: SetMatchUpStatusArgs['policyDefinitions'];
  matchUpStatus?: ScoreStringArgs['matchUpStatus'];
  winningSide?: ScoreStringArgs['winningSide'];
  scoreString?: ScoreStringArgs['scoreString'];
  random?: GenerateOutcomeArgs['random'];
  targetMatchUp: HydratedMatchUp;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpFormat?: string;
  event?: Event;
};

export function completeDrawMatchUp(params: DrawMatchUpCompletion) {
  const {
    matchUpStatusCode,
    sideStatusCodes,
    policyDefinitions,
    tournamentRecord,
    drawDefinition,
    targetMatchUp,
    matchUpStatus,
    matchUpFormat,
    scoreString,
    winningSide,
    event,
  } = params;
  if (!targetMatchUp || targetMatchUp.matchUpStatus === BYE) {
    return;
  }
  const { matchUpId } = targetMatchUp ?? {};

  const { outcome } = generateOutcomeFromScoreString({
    matchUpFormat,
    matchUpStatus,
    scoreString,
    winningSide,
  });

  if (sideStatusCodes) outcome.sideStatusCodes = sideStatusCodes;
  if (matchUpStatusCode) outcome.matchUpStatusCode = matchUpStatusCode;

  recordSetMatchUpStatus({ policyDefinitions, drawDefinition, matchUpFormat, matchUpId, outcome });
  return setMatchUpStatus({
    tournamentRecord,
    policyDefinitions,
    drawDefinition,
    matchUpFormat,
    matchUpId,
    outcome,
    event,
  });
}

// NOTE: matchUpFormat must come from collectionDefinition in TEAM events
function smartComplete(params: DrawMatchUpCompletion) {
  const {
    matchUpStatusProfile = {},
    tournamentRecord,
    policyDefinitions,
    drawDefinition,
    matchUpStatus,
    matchUpFormat,
    targetMatchUp,
    scoreString,
    winningSide,
    random,
    event,
  } = params;

  const resolvedFormat = targetMatchUp?.matchUpFormat || matchUpFormat;

  if (scoreString || matchUpStatus) return completeDrawMatchUp({ ...params, matchUpFormat: resolvedFormat });

  const { matchUpId } = targetMatchUp ?? {};
  const generatedResult: any = generateOutcome({
    matchUpStatusProfile,
    matchUpFormat: resolvedFormat,
    winningSide,
    random,
  });
  // a refused outcome is the completion's error: passed on, `setMatchUpStatus` received `outcome:
  // undefined` and refused with an error that named the status rather than the format
  if (generatedResult.error) return generatedResult;
  const { outcome } = generatedResult;

  recordSetMatchUpStatus({ policyDefinitions, drawDefinition, matchUpFormat: resolvedFormat, matchUpId, outcome });
  return setMatchUpStatus({
    policyDefinitions,
    tournamentRecord,
    drawDefinition,
    matchUpFormat: resolvedFormat,
    matchUpId,
    outcome,
    event,
  });
}

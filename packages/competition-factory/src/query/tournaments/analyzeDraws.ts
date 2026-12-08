import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getStructureGroups } from '@Query/structure/getStructureGroups';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getStructureLinks } from '@Query/drawDefinition/linkGetter';
import { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { stageOrder } from '@Constants/drawDefinitionConstants';
import { ensureInt } from '@Tools/ensureInt';

// constants
import { DrawDefinition, Event, StageTypeUnion, Structure, Tournament } from '@Types/tournamentTypes';
import { ErrorType, MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';

type RoundMatchUpsResult = ReturnType<typeof getRoundMatchUps>;

/** one structure of an analyzed draw */
export type StructureAnalysis = {
  positionsAssignedCount: number;
  maxWinningSideFirstRoundPosition: number;
  unassignedPositionsCount: number;
  inactiveStructure?: boolean;
  maxMatchUpsCount?: number;
  inactiveRounds?: number[];
  roundMatchUps?: RoundMatchUpsResult['roundMatchUps'];
  activeRounds?: number[];
  roundNumbers?: number[];
  roundProfile?: RoundMatchUpsResult['roundProfile'];
  structureId: string;
  stageSequence?: number;
  /** the stage's place in the draw's order: QUALIFYING 1, MAIN 2, ... */
  orderNumber?: number;
  stage?: StageTypeUnion;
};

/** one analyzed draw */
export type DrawAnalysis = {
  matchUpsWithWinningSideCount: number;
  matchUpsNoOutcomeCount: number;
  positionsAssignedCount: number;
  allStructuresLinked?: boolean;
  structuresData: StructureAnalysis[];
  inactiveDraw: boolean;
  isMatchPlay: boolean;
  drawId: string;
};

/** the drawIds in each condition, and each draw's analysis keyed by drawId */
export type DrawsAnalysis = {
  positionsNoOutcomes: string[];
  canBePruned: string[];
  matchPlay: string[];
  inactive: string[];
  drawAnalysis: { [drawId: string]: DrawAnalysis };
};

type AnalyzeDrawsResult = {
  error?: ErrorType;
  drawsAnalysis?: DrawsAnalysis;
  success?: boolean;
};

// the declared request
export function analyzeDraws(params: { tournamentRecord: Tournament }): AnalyzeDrawsResult;
// eslint-disable-next-line no-redeclare -- overload implementation
export function analyzeDraws({ tournamentRecord }): AnalyzeDrawsResult {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  const drawsAnalysis: DrawsAnalysis = {
    positionsNoOutcomes: [], // all positions assigned and no outcomes
    canBePruned: [], // partially assigned positions with outcomes => drawSizes can be reduced
    matchPlay: [], // only first round has active matchUps; some unassigned positions
    inactive: [],

    drawAnalysis: {},
  };

  const eventsMap: Record<string, Event> = {};

  // `?? []` rather than `events?.flatMap(...)`: the optional chain guarded this expression and left
  // `eventDraws` undefined, which the unguarded `.forEach` on the next line then threw on. A
  // tournament with no events is ordinary — one that has been created but not yet built out — and
  // analysis of it should return empty, not crash.
  const eventDraws = (tournamentRecord.events ?? [])
    .flatMap((event: Event) => {
      const eventId = event.eventId;
      eventsMap[eventId] = event;
      return (event?.drawDefinitions ?? []).map((drawDefinition: DrawDefinition) => ({
        drawDefinition,
        eventId,
      }));
    })
    .filter(Boolean);

  eventDraws.forEach(({ drawDefinition, eventId }) => {
    let positionsAssignedCount = 0;
    let matchUpsWithWinningSideCount = 0;
    let matchUpsNoOutcomeCount = 0;
    const { allStructuresLinked } = getStructureGroups({ drawDefinition });

    const event = eventsMap[eventId];
    const structures = drawDefinition?.structures ?? [];
    const structuresData = structures.map((structure) => {
      const { stage, stageSequence, structureId } = structure;
      const orderNumber = stageOrder[stage];
      // an AD_HOC structure has no draw positions, so the position profile refuses it: its matchUps are read directly
      const inContextStructureMatchUps: HydratedMatchUp[] = isAdHoc({ structure })
        ? getAllStructureMatchUps({ drawDefinition, structure, event, inContext: true }).matchUps
        : getStructureDrawPositionProfiles({ drawDefinition, structureId, structure, event })
            .inContextStructureMatchUps;
      const matchUpsWithWinningSide = inContextStructureMatchUps.filter(
        ({ winningSide }: HydratedMatchUp) => winningSide,
      );

      const winningSideCount = matchUpsWithWinningSide.length;

      // this structure's own count: the draw's running total, subtracted here, under-counted every structure after
      // the first (a FIRST_MATCH_LOSER_CONSOLATION 8 with three round 1 results reported 6 matchUps without an
      // outcome, not 9)
      matchUpsWithWinningSideCount += winningSideCount;
      matchUpsNoOutcomeCount += inContextStructureMatchUps.length - winningSideCount;

      // spread: Math.max of an ARRAY is NaN for two or more values. 0 when no first round matchUp has a winner.
      const maxWinningSideFirstRoundPosition = Math.max(
        0,
        ...matchUpsWithWinningSide
          .filter(({ roundNumber }: HydratedMatchUp) => roundNumber === 1)
          .map(({ roundPosition }: HydratedMatchUp) => roundPosition ?? 0),
      );

      const { positionAssignments } = getPositionAssignments({ structure });
      const positionsAssigned = positionAssignments?.filter(({ participantId }) => participantId);
      positionsAssignedCount += positionsAssigned?.length ?? 0;

      const unassignedPositionsCount = (positionAssignments?.length ?? 0) - (positionsAssigned?.length ?? 0);

      const { roundMatchUps, roundProfile, roundNumbers, maxMatchUpsCount } = getRoundMatchUps({
        matchUps: inContextStructureMatchUps,
      });

      const activeRounds =
        roundProfile &&
        (Object.keys(roundProfile) as `${number}`[])
          .filter((roundNumber) => !roundProfile[roundNumber].inactiveRound)
          .map((roundNumber) => Number.parseInt(roundNumber));
      const inactiveRounds =
        roundProfile &&
        (Object.keys(roundProfile) as `${number}`[])
          .filter((roundNumber) => roundProfile[roundNumber].inactiveRound)
          .map((roundNumber) => Number.parseInt(roundNumber));
      const inactiveStructure = roundProfile && Object.values(roundProfile).every((profile) => profile.inactiveRound);

      return {
        positionsAssignedCount: positionsAssigned?.length ?? 0,
        maxWinningSideFirstRoundPosition,
        unassignedPositionsCount,
        inactiveStructure,
        maxMatchUpsCount,
        inactiveRounds,
        roundMatchUps,
        activeRounds,
        roundNumbers,
        roundProfile,
        structureId,

        stageSequence,
        orderNumber,
        stage,
      };
    });

    const mainStructure = structuresData.find(
      (data: StructureAnalysis) => data.orderNumber === 2 && data.stageSequence === 1,
    );

    const activeStructuresCount = structuresData.filter(
      ({ inactiveStructure }: StructureAnalysis) => !inactiveStructure,
    ).length;

    // a draw with no MAIN stageSequence 1 structure is reported without its main-structure analysis: it is neither
    // match play nor prunable
    const links = mainStructure
      ? getStructureLinks({ structureId: mainStructure.structureId, drawDefinition }).links
      : undefined;

    const isMatchPlay =
      !!mainStructure?.activeRounds &&
      ensureInt(mainStructure.activeRounds[0]) === 1 &&
      mainStructure.activeRounds.length === 1 &&
      activeStructuresCount === 1;

    const inactiveDraw = structuresData?.every(({ inactiveStructure }: StructureAnalysis) => inactiveStructure);

    // a round robin MAIN is a CONTAINER of groups: it has no draw size to reduce, so it is never prunable
    const mainIsRoundRobin = !!structuresOf(
      structures.find((structure: Structure) => structure.structureId === mainStructure?.structureId),
    );
    // a MAIN that feeds another structure (a consolation, a playoff) is never prunable: its links are `{ source, target }`,
    // and only the outgoing ones carry participants out of it. Inactive matchUps are read from the first round the
    // structure records, which is not round 1 in a stored bracket that starts later.
    const firstRoundNumber = mainStructure?.roundNumbers?.[0];
    const canBePruned =
      mainStructure &&
      !mainIsRoundRobin &&
      !links?.source?.length &&
      mainStructure.activeRounds?.length &&
      ((firstRoundNumber !== undefined && mainStructure.roundProfile?.[firstRoundNumber]?.inactiveCount) ||
        mainStructure.inactiveRounds?.length);

    const drawId = drawDefinition.drawId;

    if (positionsAssignedCount && !matchUpsWithWinningSideCount) drawsAnalysis.positionsNoOutcomes.push(drawId);
    if (inactiveDraw) drawsAnalysis.inactive.push(drawId);
    if (isMatchPlay) drawsAnalysis.matchPlay.push(drawId);
    if (canBePruned) drawsAnalysis.canBePruned.push(drawId);

    const drawAnalysis: DrawAnalysis = {
      matchUpsWithWinningSideCount,
      matchUpsNoOutcomeCount,
      positionsAssignedCount,
      allStructuresLinked,
      structuresData,
      inactiveDraw,
      isMatchPlay,
      drawId,
    };

    drawsAnalysis.drawAnalysis[drawId] = drawAnalysis;
  });

  return { ...SUCCESS, drawsAnalysis };
}

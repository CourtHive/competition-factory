/**
 * Builds up an exhaustive map of all matchUpIds on which a matchUpId is depdendent
 * Optionally builds up an exhaustive map of all potential participantIds for each matchUpId
 */

import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { isRoundWinnerLink, traversesByFinishingPosition } from '@Helpers/drawTopology/linkTraversal';
import { getIndividualParticipantIds } from '@Query/matchUp/getIndividualParticipantIds';
import { resolveTournamentRecords } from '@Helpers/parameters/resolveTournamentRecords';
import { derivedGoesToOrLinkError, GoesToMap } from '@Query/matchUps/addGoesTo';
import { matchUpSort } from '@Functions/sorters/matchUpSort';
import { allCompetitionMatchUps } from './getAllCompetitionMatchUps';
import { allDrawMatchUps } from './getAllDrawMatchUps';
import { findEvent } from '@Acquire/findEvent';

// constants and types
import { ErrorType, MISSING_DRAW_ID, MISSING_MATCHUPS, MISSING_MATCHUP_IDS } from '@Constants/errorConditionConstants';
import { DrawDefinition, DrawLink, Structure, Tournament } from '@Types/tournamentTypes';
import { TournamentRecords } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { GroupedMatchUp, HydratedMatchUp } from '@Types/hydrated';

/** MatchUpDependencies as getMatchUpDependencies builds them: every list present */
export type ResolvedMatchUpDependencies = {
  [matchUpId: string]: {
    /** the matchUps that must be played before this one */
    matchUpIds: string[];
    /** the matchUps that follow from this one */
    dependentMatchUpIds: string[];
    participantIds: string[];
    sources: string[][];
  };
};

type GetMatchUpDependenciesArgs = {
  includeParticipantDependencies?: boolean;
  tournamentRecords?: TournamentRecords;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  matchUps?: HydratedMatchUp[]; // requires matchUps { inContext: true }
  matchUpIds?: string[]; // will restrict dependency checking if prior matchUpIds are not included
  drawIds?: string[];
  /**
   * the given matchUps cover every draw of the records (`getLeanMatchUpDependencies`): position links read them, not a
   * hydration of the competition
   */
  coversAllDraws?: boolean;
  /** the competition's matchUps, as the scheduling projection gives them: position links read them, not a hydration */
  competitionMatchUps?: HydratedMatchUp[];
  /**
   * false: only the edges the matchUps carry (winner and loser); the qualifying and position links between structures
   * are not followed. A seat's position profile asks this: a qualifier seat may be filled from ANY matchUp of the
   * qualifying round, which would make every qualifying seat look played once one qualifier plays in MAIN.
   */
  linkedStructures?: boolean;
};

export function getMatchUpDependencies(params: GetMatchUpDependenciesArgs): {
  /** by matchUpId, the matchUps whose participants arrive in it */
  sourceMatchUpIds?: { [matchUpId: string]: string[] };
  /**
   * The matchUps read: hydrated when read from the records, when given, or with `includeParticipantDependencies`;
   * a draw given or named by `drawId` is otherwise read stored, with no parent ids and no `schedule`.
   */
  matchUps?: GroupedMatchUp[];
  /** by structureId, the matchUps a position-linked structure waits for */
  positionDependencies?: { [structureId: string]: string[] };
  matchUpDependencies?: ResolvedMatchUpDependencies;
  error?: ErrorType;
  success?: boolean;
} {
  let tournamentRecords = resolveTournamentRecords(params);
  const targetMatchUps = params.matchUps ?? []; // requires matchUps { inContext: true }
  let drawIds = params.drawIds ?? [];

  const { includeParticipantDependencies, tournamentRecord, drawDefinition } = params;

  if (!Array.isArray(targetMatchUps)) return { error: MISSING_MATCHUPS };
  if (!Array.isArray(drawIds)) return { error: MISSING_DRAW_ID };

  const matchUpIds = params.matchUpIds?.length ? params.matchUpIds : targetMatchUps.map((matchUp) => matchUp.matchUpId);
  if (!Array.isArray(matchUpIds)) return { error: MISSING_MATCHUP_IDS };

  const positionDependencies: Record<string, string[]> = {};
  const matchUpDependencies: ResolvedMatchUpDependencies = {};
  const sourceStructureIdMap: Record<string, string[]> = {};
  const sourceMatchUpIds: Record<string, string[]> = {};

  if (tournamentRecord && !Object.keys(tournamentRecords).length)
    tournamentRecords = { [tournamentRecord.tournamentId]: tournamentRecord };

  const allTournamentRecords: Tournament[] = Object.values(tournamentRecords);

  const recordDrawDefinitions: DrawDefinition[] = allTournamentRecords.flatMap((tournamentRecord) =>
    (tournamentRecord.events ?? []).flatMap((event) => event.drawDefinitions ?? []),
  );
  // a draw given without the record that holds it (the schedule checks pass the draw alone) is read for its links too:
  // read only from the records, its qualifying and group to playoff links were never followed
  const allDrawDefinitions =
    drawDefinition && !recordDrawDefinitions.some(({ drawId }) => drawId === drawDefinition.drawId)
      ? recordDrawDefinitions.concat(drawDefinition)
      : recordDrawDefinitions;
  const linkedDrawDefinitions = params.linkedStructures === false ? [] : allDrawDefinitions;
  const { containerOf, drawOf, qualifierSeats, stageOf } = indexStructures(allDrawDefinitions);
  // the structure the links and stages name: a round robin group's container. A raw matchUp names no structure
  const structureOf = (matchUp: GroupedMatchUp): string =>
    matchUp.containerStructureId ||
    containerOf.get(matchUp.structureId ?? matchUp.matchUpId) ||
    matchUp.structureId ||
    '';

  // each link is classified with its own draw in view: a link out of a round robin traverses by finishing position,
  // labelled POSITION or WINNER (linkTraversal.ts)
  const linksOf = (predicate: (link: DrawLink, drawDefinition: DrawDefinition) => boolean): DrawLink[] =>
    linkedDrawDefinitions.flatMap((drawDefinition) =>
      (drawDefinition.links ?? []).filter((link) => predicate(link, drawDefinition)),
    );

  const positionLinks = linksOf((link, drawDefinition) => traversesByFinishingPosition(link, drawDefinition));
  // a WINNER link between two structures feeds the winners of a qualifying round into qualifier positions
  const qualifyingLinks = linksOf(
    (link, drawDefinition) =>
      isRoundWinnerLink(link, drawDefinition) &&
      !!link.source?.structureId &&
      !!link.target?.structureId &&
      link.source.structureId !== link.target.structureId,
  );

  let matchUps: GroupedMatchUp[] | undefined = targetMatchUps;

  // The given draw's own matchUps. Participant dependencies are read from the participants hydration places on each
  // matchUp (its sides, and the potential participants `nextMatchUps` adds), so they are read in context, as the
  // records' matchUps are; with the draw's record, when there is one, for the pairs' individual participants.
  // Otherwise the stored matchUps, which `structureOf` places by matchUpId.
  const readDrawMatchUps = (): GroupedMatchUp[] | undefined =>
    includeParticipantDependencies
      ? allDrawMatchUps({
          tournamentRecord: recordHolding(allTournamentRecords, drawDefinition) ?? tournamentRecord,
          nextMatchUps: true,
          inContext: true,
          drawDefinition,
        }).matchUps
      : // a stored matchUp is a grouped one with none of the keys hydration adds
        (allDrawMatchUps({ drawDefinition }).matchUps as GroupedMatchUp[] | undefined);

  if (positionLinks.length) {
    // without a record, the links are the given draw's: its own matchUps are the ones the links read
    const drawMatchUps = () => (matchUps?.length ? matchUps : readDrawMatchUps());
    if (!params.coversAllDraws)
      matchUps =
        params.competitionMatchUps ??
        (allTournamentRecords.length
          ? allCompetitionMatchUps({ nextMatchUps: true, tournamentRecords }).matchUps
          : drawMatchUps());

    buildPositionDependencies({
      positionLinks,
      sourceStructureIdMap,
      positionDependencies,
      structureOf,
      matchUps,
    });
  }

  // a seat a qualifier fills, placed or not: read from the structure, as a matchUp without context has no sides
  const holdsQualifierSeat = (matchUp: GroupedMatchUp): boolean =>
    !!matchUp.sides?.some((side) => side?.qualifier) ||
    !!matchUp.drawPositions?.some((drawPosition) => qualifierSeats.get(structureOf(matchUp))?.has(drawPosition));
  // who sits in each qualifier seat this matchUp holds: undefined while the seat is unfilled
  const seatOccupants = (matchUp: GroupedMatchUp): (string | undefined)[] => {
    const seats = qualifierSeats.get(structureOf(matchUp));
    return (matchUp.drawPositions ?? []).filter((drawPosition) => seats?.has(drawPosition)).map((dp) => seats?.get(dp));
  };

  // the winner of a qualifying matchUp: read from its sides, or from the draw hydrated once for a matchUp without them
  const hydratedWinners = new Map<string, Map<string, string | undefined>>();
  const winnerOf = (matchUp: GroupedMatchUp): string | undefined => {
    if (!matchUp.winningSide) return undefined;
    if (matchUp.sides) return matchUp.sides.find(({ sideNumber }) => sideNumber === matchUp.winningSide)?.participantId;
    const draw = drawOf.get(structureOf(matchUp));
    if (!draw) return undefined;
    if (!hydratedWinners.has(draw.drawId)) {
      const hydrated = allDrawMatchUps({ drawDefinition: draw, inContext: true }).matchUps ?? [];
      const winners = new Map(hydrated.map((m) => [m.matchUpId, m.sides?.find((s) => s.sideNumber === m.winningSide)]));
      hydratedWinners.set(draw.drawId, new Map([...winners].map(([id, side]) => [id, side?.participantId])));
    }
    return hydratedWinners.get(draw.drawId)?.get(matchUp.matchUpId);
  };

  /**
   * The qualifying matchUps a qualifier position of this matchUp depends on (G2). An unfilled seat can be filled by the
   * winner of ANY matchUp of the linked qualifying round. A filled seat depends only on the matchUp of that round its
   * occupant won; where none is found (a lucky loser, or a qualifier placed by hand with no win recorded) it keeps them
   * all, never none.
   */
  const getQualifyingSourceMatchUpIds = (matchUp: GroupedMatchUp): string[] => {
    if (!qualifyingLinks.length || !holdsQualifierSeat(matchUp)) return [];
    const { roundNumber } = matchUp;
    const structureId = structureOf(matchUp);
    const roundMatchUps = qualifyingLinks
      .filter(({ target }) => target.structureId === structureId && (target.roundNumber ?? 1) === roundNumber)
      .flatMap(({ source }) =>
        (matchUps ?? [])
          .filter((sourceMatchUp) => structureOf(sourceMatchUp) === source.structureId)
          .filter((sourceMatchUp) => !source.roundNumber || sourceMatchUp.roundNumber === source.roundNumber),
      );
    const anyOf = roundMatchUps.map(({ matchUpId }) => matchUpId);
    const occupants = seatOccupants(matchUp);
    const won = occupants.map((participantId) =>
      participantId ? roundMatchUps.filter((sourceMatchUp) => winnerOf(sourceMatchUp) === participantId) : [],
    );
    if (!occupants.length || won.some((matchUpsWon) => !matchUpsWon.length)) return anyOf;
    return [...new Set(won.flat().map(({ matchUpId }) => matchUpId))];
  };

  const initializeMatchUpId = (matchUpId: string) => {
    if (!matchUpDependencies[matchUpId]) {
      matchUpDependencies[matchUpId] = {
        dependentMatchUpIds: [],
        participantIds: [],
        matchUpIds: [],
        sources: [],
      };
      sourceMatchUpIds[matchUpId] = [];
    }
  };

  // where winner and loser paths converge (consolation draws) the same dependency arrives twice: each list keeps it once
  const listed = new Map<string[], Set<string>>();
  const pushOnce = (list: string[], id: string) => {
    let seen = listed.get(list);
    if (!seen) listed.set(list, (seen = new Set(list)));
    if (seen.has(id)) return;
    seen.add(id);
    list.push(id);
  };

  const propagateDependencies = (matchUpId: string, targetMatchUpId: string) => {
    const target = matchUpDependencies[targetMatchUpId];
    // push all existing dependents onto target dependents
    for (const matchUpIdDependency of matchUpDependencies[matchUpId].matchUpIds) {
      pushOnce(target.matchUpIds, matchUpIdDependency);
    }
    pushOnce(target.matchUpIds, matchUpId);
    pushOnce(matchUpDependencies[matchUpId].dependentMatchUpIds, targetMatchUpId);

    if (includeParticipantDependencies) {
      for (const participantIdDependency of matchUpDependencies[matchUpId].participantIds) {
        pushOnce(target.participantIds, participantIdDependency);
      }
    }
  };

  // the edges of a draw that does not store them, derived on a copy: a matchUp read from that draw carries none
  const derivedGoesTo: GoesToMap = { winnerMatchUpIds: {}, loserMatchUpIds: {} };
  const readGoesTo = (drawDefinition: DrawDefinition) => {
    const result = derivedGoesToOrLinkError({ drawDefinition });
    if (result?.error) return result;
    Object.assign(derivedGoesTo.winnerMatchUpIds, result?.goesToMap?.winnerMatchUpIds);
    Object.assign(derivedGoesTo.loserMatchUpIds, result?.goesToMap?.loserMatchUpIds);
    return undefined;
  };

  const processMatchUps = (matchUpsToProcess?: GroupedMatchUp[]) => {
    const processSourceStructures = Object.keys(positionDependencies).length;

    for (const matchUp of matchUpsToProcess ?? []) {
      const { matchUpId } = matchUp;
      const winnerMatchUpId = matchUp.winnerMatchUpId ?? derivedGoesTo.winnerMatchUpIds[matchUpId];
      const loserMatchUpId = matchUp.loserMatchUpId ?? derivedGoesTo.loserMatchUpIds[matchUpId];

      // only process specified matchUps
      if (!matchUpIds.length || matchUpIds.includes(matchUpId)) {
        initializeMatchUpId(matchUpId);

        // a matchUp's own participants JOIN those its sources have already pushed onto it (G1: assigning them
        // replaced the inherited ones, so participant dependencies never reached past one round)
        if (includeParticipantDependencies) {
          const { individualParticipantIds } = getIndividualParticipantIds(matchUp);
          const participantIds = matchUpDependencies[matchUpId].participantIds;
          individualParticipantIds.forEach((participantId) => {
            if (!participantIds.includes(participantId)) participantIds.push(participantId);
          });
        }

        // G2: a qualifier position is filled by the winner of ANY matchUp in the linked qualifying round. Taken before
        // the winner and loser edges, so the rounds that follow inherit it: taken after, it stopped at the seat's matchUp
        const qualifyingMatchUpIds = getQualifyingSourceMatchUpIds(matchUp);
        for (const qualifyingMatchUpId of qualifyingMatchUpIds) {
          initializeMatchUpId(qualifyingMatchUpId);
          propagateDependencies(qualifyingMatchUpId, matchUpId);
        }

        if (winnerMatchUpId) {
          initializeMatchUpId(winnerMatchUpId);
          propagateDependencies(matchUpId, winnerMatchUpId);
          sourceMatchUpIds[winnerMatchUpId].push(matchUpId);
        }
        if (loserMatchUpId) {
          initializeMatchUpId(loserMatchUpId);
          propagateDependencies(matchUpId, loserMatchUpId);
          sourceMatchUpIds[loserMatchUpId].push(matchUpId);
        }

        matchUpDependencies[matchUpId].sources.push(sourceMatchUpIds[matchUpId]);
        const s1 = sourceMatchUpIds[matchUpId].map((id) => matchUpDependencies[id].sources[0]).flat();
        const s2 = sourceMatchUpIds[matchUpId].map((id) => matchUpDependencies[id].sources[1]).flat();
        matchUpDependencies[matchUpId].sources.push(...[s1, s2]);

        sourceMatchUpIds[matchUpId].push(...qualifyingMatchUpIds);

        if (processSourceStructures) {
          // every structure that feeds this one by position (two group containers can feed one playoff)
          for (const sourceStructureId of sourceStructureIdMap[structureOf(matchUp)] ?? []) {
            for (const matchUpDependency of positionDependencies[sourceStructureId] ?? []) {
              initializeMatchUpId(matchUpDependency);
              propagateDependencies(matchUpDependency, matchUpId);
              // the group's matchUp is a source of the playoff's
              sourceMatchUpIds[matchUpId].push(matchUpDependency);
            }
          }
        }
      }
    }
  };

  if (drawDefinition) {
    // the edges are read from the stored matchUps, derived on a copy for a draw that does not store them; a
    // malformed round link is refused either way
    const goesTo = readGoesTo(drawDefinition);
    if (goesTo?.error) return goesTo;
    if (!matchUps?.length) matchUps = readDrawMatchUps();
    // sources before the matchUps they feed, as the competition branch sorts them: a qualifying structure added to a
    // draw follows MAIN in its structures, and its seats then inherited none of the qualifying round's own sources
    const stageKey = (matchUp: GroupedMatchUp) => ({ ...stageOf.get(structureOf(matchUp)), ...matchUp });
    processMatchUps((matchUps ?? []).map(stageKey).sort(matchUpSort));
  } else {
    if (!matchUps?.length) {
      matchUps = allCompetitionMatchUps({
        nextMatchUps: true,
        tournamentRecords,
      }).matchUps;
    }

    if (!drawIds.length) {
      drawIds = gatherAllDrawIds(allTournamentRecords);
    }

    for (const drawId of drawIds) {
      const result = processDrawMatchUps({
        matchUps,
        drawId,
        tournamentRecords,
        processMatchUps,
        readGoesTo,
      });
      if (result?.error) return result;
    }
  }

  return {
    positionDependencies,
    matchUpDependencies,
    sourceMatchUpIds,
    matchUps,
    ...SUCCESS,
  };
}

/** the record whose events hold the draw */
function recordHolding(tournamentRecords: Tournament[], drawDefinition?: DrawDefinition): Tournament | undefined {
  if (!drawDefinition) return undefined;
  return tournamentRecords.find((record) =>
    record.events?.some((event) => event.drawDefinitions?.some(({ drawId }) => drawId === drawDefinition.drawId)),
  );
}

/**
 * By structureId, the stage and draw of each structure and the seats qualifiers fill, with who sits there.
 * `containerOf` gives the structure that links name, for a round robin group's structureId and for the matchUpId of
 * every matchUp, as a raw matchUp names none.
 */
function indexStructures(drawDefinitions: DrawDefinition[]) {
  const stageOf = new Map<string, Pick<Structure, 'stage' | 'stageSequence'>>();
  const qualifierSeats = new Map<string, Map<number, string | undefined>>();
  const drawOf = new Map<string, DrawDefinition>();
  const containerOf = new Map<string, string>();
  for (const drawDefinition of drawDefinitions) {
    for (const structure of drawDefinition.structures ?? []) {
      const { structureId, stage, stageSequence } = structure;
      const groups: Structure[] = structuresOf(structure) ?? [];
      const seats = [structure, ...groups]
        .flatMap((member) => positionAssignmentsOf(member) ?? [])
        .filter(({ qualifier }) => qualifier)
        .map(({ drawPosition, participantId }): [number, string | undefined] => [drawPosition, participantId]);
      stageOf.set(structureId, { stage, stageSequence });
      drawOf.set(structureId, drawDefinition);
      if (seats.length) qualifierSeats.set(structureId, new Map(seats));
      for (const group of groups) containerOf.set(group.structureId, structureId);
      for (const { matchUpId } of [structure, ...groups].flatMap((member) => matchUpsOf(member) ?? []))
        containerOf.set(matchUpId, structureId);
    }
  }
  return { containerOf, drawOf, qualifierSeats, stageOf };
}

function buildPositionDependencies({
  positionDependencies,
  sourceStructureIdMap,
  positionLinks,
  structureOf,
  matchUps,
}: {
  positionDependencies: { [structureId: string]: string[] };
  sourceStructureIdMap: { [structureId: string]: string[] };
  structureOf: (matchUp: GroupedMatchUp) => string;
  matchUps?: GroupedMatchUp[];
  positionLinks: DrawLink[];
}) {
  const sourceStructureIds = positionLinks.reduce((structureIds: string[], link) => {
    const sourceStructureId = link.source?.structureId;
    const targetStructureId = link.target?.structureId;
    if (sourceStructureId && targetStructureId) {
      const sources = (sourceStructureIdMap[targetStructureId] ??= []);
      if (!sources.includes(sourceStructureId)) sources.push(sourceStructureId);
    }
    if (sourceStructureId && !structureIds.includes(sourceStructureId)) structureIds.push(sourceStructureId);
    return structureIds;
  }, []);

  for (const sourceStructureId of sourceStructureIds) {
    positionDependencies[sourceStructureId] = [];
  }
  for (const matchUp of matchUps ?? []) {
    const sourceStructureId = structureOf(matchUp);
    if (sourceStructureIds.includes(sourceStructureId)) {
      positionDependencies[sourceStructureId].push(matchUp.matchUpId);
    }
  }
}

function gatherAllDrawIds(allTournamentRecords: Tournament[]) {
  return allTournamentRecords?.length
    ? (allTournamentRecords
        .map(({ events = [] }) => events.map(({ drawDefinitions = [] }) => drawDefinitions.map(({ drawId }) => drawId)))
        .flat(Infinity) as string[])
    : [];
}

function processDrawMatchUps({
  matchUps,
  drawId,
  tournamentRecords,
  processMatchUps,
  readGoesTo,
}: {
  readGoesTo: (draw: DrawDefinition) => { error: ErrorType } | undefined;
  processMatchUps: (matchUps?: GroupedMatchUp[]) => void;
  tournamentRecords: TournamentRecords;
  matchUps?: GroupedMatchUp[];
  drawId: string;
}) {
  const drawMatchUps = matchUps?.filter((matchUp) => matchUp.drawId === drawId).sort(matchUpSort);

  const isRoundRobin = drawMatchUps?.find(({ roundPosition }) => !roundPosition);
  if (!isRoundRobin) {
    const hasTournamentId = drawMatchUps?.find(({ tournamentId }) => tournamentId);
    // An empty draw has no tournament ID; its lookup supplies no record to findEvent.
    const { drawDefinition } = findEvent({
      tournamentRecord: tournamentRecords[hasTournamentId?.tournamentId as string],
      drawId,
    });
    const goesTo = drawDefinition && readGoesTo(drawDefinition);
    if (goesTo?.error) return goesTo;
  }

  processMatchUps(drawMatchUps);
  return undefined;
}

import { tallyParticipantResults } from '@Query/matchUps/roundRobinTally/tallyParticipantResults';
import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { finishingPositionsOf } from '@Helpers/drawTopology/linkTraversal';
import { getDrawId, getMatchUpId, getParticipantIds } from '@Functions/global/extractors';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getEventSeedAssignments } from '@Query/event/getEventSeedAssignments';
import { getPolicyDefinitions } from '@Query/extensions/getAppliedPolicies';
import { processEventEntry } from '@Query/participant/processEventEntry';
import { allEventMatchUps } from '@Query/matchUps/getAllEventMatchUps';
import { createSubOrderMap } from '@Query/structure/createSubOrderMap';
import { type EventView, getPublishedEventView, getWholeEventView } from '@Query/publishing/getPublishedEventView';
import { withholdUnshownNextMatchUps } from '@Query/participants/withholdUnshownNextMatchUps';
import { getPublishState } from '@Query/publishing/getPublishState';
import { eventWithDerivedGoesTo } from '@Query/matchUps/addGoesTo';
import { addScheduleItem } from '@Query/matchUps/addScheduleItem';
import { lineScheduleOf } from '@Query/participants/lineSchedule';
import { structureSort } from '@Functions/sorters/structureSort';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { filterMatchUps } from '@Query/filterMatchUps';
import { timeStringMinutes } from '@Tools/dateTime';
import { definedAttributes } from '@Tools/definedAttributes';
import { extensionsToAttributes } from '@Tools/makeDeepCopy';
import { processSides } from '@Query/matchUps/processSides';
import { stringSort } from '@Functions/sorters/stringSort';
import { idRecord, ownArray } from '@Tools/plainRecord';
import { isExit } from '@Validators/isExit';
import { isObject } from '@Tools/objects';

// constants and types
import { CONTAINER, MAIN, PLAY_OFF, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_ROUND_ROBIN_TALLY } from '@Constants/policyConstants';
import { UNGROUPED, UNPAIRED } from '@Constants/entryStatusConstants';
import type { EventPublishStateEntry } from '@Types/viewTypes';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import type { getParticipants } from './getParticipants';
import { WIN_RATIO } from '@Constants/statsConstants';
import { HydratedMatchUp } from '@Types/hydrated';
import { unique } from '@Tools/arrays';
import type {
  Flight,
  MappedParticipant,
  ParticipantMap,
  PolicyDefinitions,
  ScheduleConflict,
} from '@Types/factoryTypes';
import type {
  Category,
  DrawDefinition,
  DrawTypeUnion,
  Entry,
  Event,
  EventTypeUnion,
  GenderUnion,
  MatchUpStatusUnion,
  PositionAssignment,
  SeedAssignment,
  StageTypeUnion,
  Structure,
  Tournament,
  WheelchairClassUnion,
} from '@Types/tournamentTypes';

/** an event as the participant queries describe it, keyed by eventId; `convertExtensions` adds each extension as `_name` */
export type DerivedEventInfo = {
  [eventId: string]: {
    eventId: string;
    eventName?: string;
    eventType?: EventTypeUnion;
    category?: Category;
    gender?: GenderUnion;
    wheelchairClass?: WheelchairClassUnion;
    startDate?: string;
    endDate?: string;
    [extension: `_${string}`]: unknown;
  };
};

/** a seed by participantId, from a structure's seedAssignments */
export type SeedingMap = { [participantId: string]: { seedValue?: number | string; seedNumber?: number } };

/** a draw as the participant queries describe it, keyed by drawId */
export type DerivedDrawInfo = {
  [drawId: string]: {
    qualifyingPositionAssignments?: PositionAssignment[];
    qualifyingSeedAssignments?: SeedAssignment[];
    mainPositionAssignments?: PositionAssignment[];
    mainSeedAssignments?: SeedAssignment[];
    qualifyingSeedingMap?: SeedingMap;
    mainSeedingMap?: SeedingMap;
    /** the draw's structureIds, and each container's group structureIds, in structure order */
    orderedStructureIds: string[];
    flightNumber?: number;
    linksCount: number;
    drawOrder?: number;
    drawName?: string;
    drawType?: DrawTypeUnion;
    drawSize: number;
    drawId: string;
    stages: StageTypeUnion[];
    startDate?: string;
    endDate?: string;
  };
};

/** an event's publish state as `getPublishState({ event })` answers it, keyed by eventId */
export type EventsPublishStatuses = {
  [eventId: string]: EventPublishStateEntry;
};

type RRContainerInfo = {
  [containerStructureId: string]: { drawDefinition: DrawDefinition; drawId: string; event: Event };
};
type RRGroupPlace = { structureId: string; groupOrder: number; groupSize: number };

type ParticipantEntryArgs = Parameters<typeof getParticipants>[0] & { participantMap: ParticipantMap };
type ParticipantEventEntry = NonNullable<MappedParticipant['participant']['events']>[number];
type ParticipantDrawEntry = NonNullable<MappedParticipant['participant']['draws']>[number];
type RankingParticipant = Pick<MappedParticipant, 'participant'> & {
  draws: Record<string, ParticipantDrawEntry>;
  structureParticipation: Record<
    string,
    NonNullable<ParticipantDrawEntry['structureParticipation']>[number] & Pick<HydratedMatchUp, 'stage'>
  >;
};
type RankingLookup = (args: {
  eventType: EventTypeUnion | undefined;
  scaleNames: (string | undefined)[];
  participantId: string;
}) => ParticipantEventEntry['ranking'];
type RelevantParticipantIds = (participantId: string) => string[];
type RoundRobinResults = ReturnType<typeof computeRRFinishingPositions>;
type ParticipantEntryOptions = Pick<
  ParticipantEntryArgs,
  | 'withPotentialMatchUps'
  | 'withRankingProfile'
  | 'withScheduleItems'
  | 'withTeamMatchUps'
  | 'withStatistics'
  | 'withMatchUps'
  | 'withOpponents'
  | 'withSeeding'
  | 'withEvents'
  | 'withDraws'
  | 'scheduleAnalysis'
  | 'participantMap'
>;

export function getParticipantEntries(params: ParticipantEntryArgs) {
  const {
    participantFilters,
    convertExtensions,
    policyDefinitions,
    tournamentRecord,
    usePublishState,
    contextFilters,
    matchUpFilters,
    participantMap,
    contextProfile,

    withPotentialMatchUps,
    withRankingProfile,
    withScheduleItems,
    scheduleAnalysis,
    withTeamMatchUps,
    withStatistics,
    withOpponents,
    withMatchUps,
    withSeeding,
    withEvents,
    withDraws,
  } = params;

  const targetParticipantIds = participantFilters?.participantIds;
  const getRelevantParticipantIds: RelevantParticipantIds = (participantId) => {
    const relevantParticipantIds = [participantId];
    participantMap[participantId]?.participant.individualParticipantIds?.forEach((individualParticiapntId) =>
      relevantParticipantIds.push(individualParticiapntId),
    );

    return relevantParticipantIds.some((id) => !targetParticipantIds?.length || targetParticipantIds.includes(id))
      ? relevantParticipantIds
      : [];
  };

  const withOpts = {
    withMatchUps: withMatchUps || withRankingProfile,
    withEvents: withEvents || withRankingProfile,
    withDraws: withDraws || withRankingProfile,
    withPotentialMatchUps,
    withRankingProfile,
    withScheduleItems,
    scheduleAnalysis,
    withTeamMatchUps,
    withStatistics,
    participantMap,
    withOpponents,
    withSeeding,
  };

  const participantIdsWithConflicts: string[] = [];
  const mappedMatchUps: { [key: string]: HydratedMatchUp } = {};
  const matchUps: HydratedMatchUp[] = [];
  const eventsPublishStatuses: EventsPublishStatuses = {};
  const derivedEventInfo: DerivedEventInfo = {};
  const derivedDrawInfo: DerivedDrawInfo = {};

  // RR group matchUp collection for tally-based finishing positions
  const rrGroupMatchUps: { [structureId: string]: HydratedMatchUp[] } = idRecord();
  const rrContainerInfo: RRContainerInfo = idRecord();

  // an event type is a record value: "constructor" or "toString" must read as no rankings, not as a built-in
  const getRanking: RankingLookup = ({ eventType, scaleNames, participantId }) => {
    const rankings:
      Record<string, NonNullable<MappedParticipant['participant']['rankings']>[EventTypeUnion]> | undefined =
      participantMap[participantId]?.participant?.rankings;
    // an event without an eventType reads the key "undefined", as an absent key always has
    const rankingKey = String(eventType);
    if (!rankings || !Object.hasOwn(rankings, rankingKey)) return undefined;
    return rankings[rankingKey]?.find((ranking) => scaleNames.includes(ranking.scaleName))?.scaleValue;
  };

  for (const event of tournamentRecord?.events ?? []) {
    if (participantFilters?.eventIds && !participantFilters.eventIds.includes(event.eventId)) continue;

    processEvent({
      convertExtensions,
      eventsPublishStatuses,
      derivedEventInfo,
      derivedDrawInfo,
      participantMap,
      getRanking,
      withOpts,
      event,
      getRelevantParticipantIds,
      withPotentialMatchUps,
      withRankingProfile,
      withScheduleItems,
      scheduleAnalysis,
      withTeamMatchUps,
      policyDefinitions,
      tournamentRecord,
      withStatistics,
      rrContainerInfo,
      rrGroupMatchUps,
      mappedMatchUps,
      contextFilters,
      matchUpFilters,
      contextProfile,
      withOpponents,
      usePublishState,
      withMatchUps,
      withSeeding,
      withEvents,
      withDraws,
      matchUps,
    });
  }

  const { rrFinishingPositions, rrGroupPlaces } = computeRRFinishingPositions({
    policyDefinitions,
    tournamentRecord,
    withRankingProfile,
    rrContainerInfo,
    rrGroupMatchUps,
  });

  if (withStatistics || withRankingProfile || !!scheduleAnalysis) {
    const conflicts = computeStatisticsAndRankingProfile({
      rrFinishingPositions,
      rrGroupPlaces,
      withRankingProfile,
      scheduleAnalysis,
      withStatistics,
      derivedDrawInfo,
      participantMap,
    });
    participantIdsWithConflicts.push(...conflicts);
  }

  return {
    participantIdsWithConflicts,
    eventsPublishStatuses,
    derivedEventInfo,
    derivedDrawInfo,
    mappedMatchUps,
    participantMap,
    matchUps,
  };
}

function processEvent({
  convertExtensions,
  eventsPublishStatuses,
  derivedEventInfo,
  derivedDrawInfo,
  participantMap,
  getRanking,
  withOpts,
  event,
  getRelevantParticipantIds,
  withPotentialMatchUps,
  withRankingProfile,
  withScheduleItems,
  scheduleAnalysis,
  withTeamMatchUps,
  policyDefinitions,
  tournamentRecord,
  withStatistics,
  rrContainerInfo,
  rrGroupMatchUps,
  mappedMatchUps,
  contextFilters,
  matchUpFilters,
  contextProfile,
  withOpponents,
  usePublishState,
  withMatchUps,
  withSeeding,
  withEvents,
  withDraws,
  matchUps,
}: ParticipantEntryArgs & {
  eventsPublishStatuses: EventsPublishStatuses;
  derivedEventInfo: DerivedEventInfo;
  derivedDrawInfo: DerivedDrawInfo;
  getRanking: RankingLookup;
  withOpts: ParticipantEntryOptions;
  event: Event;
  getRelevantParticipantIds: RelevantParticipantIds;
  rrContainerInfo: RRContainerInfo;
  rrGroupMatchUps: Record<string, HydratedMatchUp[]>;
  mappedMatchUps: Record<string, HydratedMatchUp>;
  matchUps: HydratedMatchUp[];
}) {
  const { extensions = [], wheelchairClass, eventType, eventName, category, entries = [], startDate, endDate } = event;
  const { eventId, gender } = event;

  // The published view reads nothing of an event that is not published, and of a published event only the draws,
  // structures and rounds that are: an entry, a matchUp, an opponent, a schedule item or a statistic drawn from
  // anything else would tell what has not been published.
  const view = usePublishState ? getPublishedEventView({ event }) : getWholeEventView();
  if (!view) return;
  const storedDrawDefinitions = event.drawDefinitions ?? [];

  const { flightProfile } = getFlightProfile({ event });
  const flights = flightProfile?.flights ?? [];

  const publishStatuses = getPublishState({ event }).publishState;
  if (publishStatuses) eventsPublishStatuses[eventId] = publishStatuses;
  const publishedSeeding = publishStatuses?.status?.publishedSeeding;

  if (withEvents || withSeeding || withRankingProfile) {
    const extensionConversions = convertExtensions
      ? Object.assign({}, ...extensionsToAttributes(extensions ?? []))
      : {};

    derivedEventInfo[eventId] = {
      ...extensionConversions,
      wheelchairClass,
      eventName,
      eventType,
      startDate,
      category,
      endDate,
      eventId,
      gender,
    };

    const scaleNames = [category?.categoryName, category?.ageCategoryCode].filter(Boolean);

    for (const entry of entries) {
      const { participantId } = entry;
      if (!participantId || !participantMap[participantId]) continue;

      const ranking = getRanking({ eventType, scaleNames, participantId });

      let seedAssignments: ParticipantEventEntry['seedAssignments'], seedValue: ParticipantEventEntry['seedValue'];
      if (withSeeding) {
        const participant = participantMap[participantId].participant;
        ({ seedAssignments, seedValue } = getEventSeedAssignments({
          publishedSeeding,
          usePublishState,
          withSeeding,
          participant,
          event,
        }));
      }

      const addEventEntry = (id: string) => {
        if ((participantMap[id]?.events as Record<string, ParticipantEventEntry> | undefined)?.[eventId]) return;
        const participant = participantMap[id];
        processEventEntry({
          convertExtensions,
          seedAssignments,
          participant,
          withSeeding,
          seedValue,
          eventId,
          ranking,
          entry,
        });
      };

      addEventEntry(participantId);
      const individualParticipantIds = participantMap[participantId].participant.individualParticipantIds ?? [];
      individualParticipantIds.forEach(addEventEntry);
    }
  }
  const eventPublishedSeeding = eventsPublishStatuses?.[eventId]?.status?.publishedSeeding;

  // Draw entries are read with each draw's structures in `structureSort` order, and everything after them reads that
  // order too. It was the STORED array, sorted in place: a query that reordered the record. Sorted here on a
  // view of the draw, so what follows reads the same order and the record keeps its own.
  const readsDrawEntries = withDraws || withRankingProfile || withSeeding;
  const drawDefinitions = readsDrawEntries
    ? storedDrawDefinitions.map((drawDefinition) => ({
        ...drawDefinition,
        structures: [...(drawDefinition.structures ?? [])].sort((a, b) => structureSort(a, b)),
      }))
    : storedDrawDefinitions;
  // matchUps are read from the draws the view shows
  const shownDrawDefinitions = drawDefinitions.filter(({ drawId }) => view.showsDraw(drawId));
  const readEvent = readsDrawEntries || usePublishState ? { ...event, drawDefinitions: shownDrawDefinitions } : event;

  if (readsDrawEntries) {
    const drawIds = unique([...drawDefinitions.map(getDrawId), ...flights.map(getDrawId)]);

    for (const drawId of drawIds) {
      // Seeding is published on its own, so a draw that is not shown is still read for its published seeding; its
      // entries, and the entries of a player placed only in a stage or structure that is not shown, are not listed.
      const drawShown = view.showsDraw(drawId);
      if (!drawShown && !withSeeding) continue;

      processDrawEntries({
        shownDraw: view.shownDraw,
        drawDefinitions,
        drawShown,
        participantMap,
        derivedDrawInfo,
        eventPublishedSeeding,
        usePublishState,
        withRankingProfile,
        withSeeding,
        withDraws,
        eventType,
        category,
        eventId,
        flights,
        drawId,
        getRanking,
      });
    }
  }

  if (
    withRankingProfile ||
    withScheduleItems ||
    scheduleAnalysis ||
    withTeamMatchUps ||
    withStatistics ||
    withOpponents ||
    withMatchUps ||
    withDraws
  ) {
    const nextMatchUps = !!scheduleAnalysis || withPotentialMatchUps;
    const eventMatchUps = readEventMatchUps({
      // a draw that does not store its edges is read from a copy carrying them; the record is never written
      event: eventWithDerivedGoesTo(readEvent),
      policyDefinitions,
      tournamentRecord,
      scheduleAnalysis,
      usePublishState,
      participantMap,
      contextFilters,
      matchUpFilters,
      contextProfile,
      nextMatchUps,
      view,
    });
    // a round robin's finishing positions are read from the draw as it is shown: a playoff that is not shown, and
    // the link to it, would change the range of every player in the groups
    const rankedDrawDefinitions = shownDrawDefinitions.map(view.shownDraw);

    // a line is listed for its players once, with its dual, which gives it its team context; its own flattened copy
    // stands for it only when its dual is not among these matchUps
    const linesWithDual = new Set(eventMatchUps.flatMap((matchUp) => matchUp.tieMatchUps ?? []).map(getMatchUpId));

    for (const matchUp of eventMatchUps) {
      recordEventMatchUp({
        drawDefinitions: rankedDrawDefinitions,
        withRankingProfile,
        rrContainerInfo,
        rrGroupMatchUps,
        mappedMatchUps,
        matchUp,
        event,
      });
      if (linesWithDual.has(matchUp.matchUpId)) continue;

      processEventMatchUp({
        getRelevantParticipantIds,
        withScheduleItems,
        tournamentRecord,
        scheduleAnalysis,
        participantMap,
        nextMatchUps,
        withOpts,
        matchUp,
      });
    }

    matchUps.push(...eventMatchUps);
  }
}

/** the event's matchUps as the read shows them, in context */
function readEventMatchUps({
  policyDefinitions,
  tournamentRecord,
  scheduleAnalysis,
  usePublishState,
  participantMap,
  contextFilters,
  matchUpFilters,
  contextProfile,
  nextMatchUps,
  event,
  view,
}: Pick<
  ParticipantEntryArgs,
  | 'policyDefinitions'
  | 'tournamentRecord'
  | 'scheduleAnalysis'
  | 'usePublishState'
  | 'participantMap'
  | 'contextFilters'
  | 'matchUpFilters'
  | 'contextProfile'
> & { nextMatchUps?: boolean; event: Event; view: EventView }): HydratedMatchUp[] {
  // Next matchUps are worked out over every matchUp of a draw. What a matchUp that is not shown leaves on one that
  // is can be withheld only while both are at hand, so in the published view the filters are applied afterwards,
  // as the read itself applies them when it adds next matchUps.
  const withholdNext = !!usePublishState && !!nextMatchUps;
  const filterAfter = withholdNext && (!!matchUpFilters || !!contextFilters);
  const hydratedMatchUps =
    allEventMatchUps({
      afterRecoveryTimes: !!scheduleAnalysis,
      // the published view withholds what the event's publish status withholds of a schedule
      publishStatus: view.publishStatus,
      policyDefinitions,
      tournamentRecord,
      usePublishState,
      inContext: true,
      participantMap,
      contextFilters: filterAfter ? undefined : contextFilters,
      matchUpFilters: filterAfter ? undefined : matchUpFilters,
      contextProfile,
      nextMatchUps,
      event,
    })?.matchUps ?? [];
  if (!withholdNext) return hydratedMatchUps.filter(view.showsMatchUp);

  let matchUps = withholdUnshownNextMatchUps({ matchUps: hydratedMatchUps, shows: view.showsMatchUp });
  if (matchUpFilters) matchUps = filterMatchUps({ matchUps, ...matchUpFilters });
  if (contextFilters) matchUps = filterMatchUps({ matchUps, ...contextFilters, processContext: true });
  return matchUps;
}

function getSeedingMap(assignments?: SeedAssignment[]): SeedingMap | undefined {
  // a seed not yet assigned to a participant has nobody to map
  return assignments
    ? Object.assign(
        {},
        ...assignments
          .filter(({ participantId }) => participantId)
          .map(({ participantId, seedValue, seedNumber }) => ({
            [participantId as string]: { seedValue, seedNumber },
          })),
      )
    : undefined;
}

function addParticipantDrawEntrySeedings({
  participantMap,
  id,
  participantId,
  eventId,
  eventType,
  drawId,
  mainSeedingMap,
  qualifyingSeedingMap,
  seedingPublished,
  withSeeding,
}: {
  participantMap: ParticipantMap;
  id: string;
  participantId: string;
  eventId: string;
  eventType: EventTypeUnion | undefined;
  drawId: string;
  mainSeedingMap: SeedingMap | undefined;
  qualifyingSeedingMap: SeedingMap | undefined;
  seedingPublished: boolean | undefined;
  withSeeding: boolean | undefined;
}) {
  const includeSeeding = withSeeding && seedingPublished;

  const seedAssignments: ParticipantEventEntry['seedAssignments'] = includeSeeding ? {} : undefined;
  // a seed value of 0 is a value: only an absent seed value falls back to the seed number
  const mainSeeding = includeSeeding
    ? (mainSeedingMap?.[participantId]?.seedValue ?? mainSeedingMap?.[participantId]?.seedNumber)
    : undefined;
  const mainSeedingAssignments = mainSeeding != null ? mainSeedingMap?.[participantId] : undefined;
  const qualifyingSeeding = includeSeeding
    ? (qualifyingSeedingMap?.[participantId]?.seedValue ?? qualifyingSeedingMap?.[participantId]?.seedNumber)
    : undefined;
  const qualifyingSeedingAssignments = qualifyingSeeding != null ? qualifyingSeedingMap?.[participantId] : undefined;

  if (seedAssignments && mainSeedingAssignments) seedAssignments[MAIN] = mainSeedingAssignments;
  if (seedAssignments && qualifyingSeedingAssignments) seedAssignments[QUALIFYING] = qualifyingSeedingAssignments;

  const seedValue = mainSeeding ?? qualifyingSeeding;
  if (seedValue != null) {
    // seedings is returned as built, so an event type is an own key of a plain object rather than an idRecord key
    // getParticipantMap gives every participant its seedings; an event without an eventType keeps the key "undefined"
    const seedings = participantMap[id].participant.seedings!;
    const eventSeedings = ownArray(seedings, String(eventType));

    if (mainSeedingAssignments) {
      eventSeedings.push({
        ...mainSeedingAssignments,
        scaleName: drawId,
      });
    }
    if (qualifyingSeedingAssignments) {
      eventSeedings.push({
        ...qualifyingSeedingAssignments,
        scaleName: drawId,
      });
    }

    if (seedAssignments) {
      // keyed by eventId while the entries are gathered: getParticipants returns the values as an array
      const eventEntry = (participantMap[id].events as Record<string, ParticipantEventEntry>)[eventId];
      const eventSeedAssignments = (eventEntry.seedAssignments ??= {});

      Object.keys(seedAssignments).forEach((stage) => (eventSeedAssignments[stage] = seedAssignments[stage]));
    }
  }

  return { seedAssignments, seedValue };
}

function processDrawEntries({
  drawDefinitions,
  shownDraw,
  drawShown,
  participantMap,
  derivedDrawInfo,
  eventPublishedSeeding,
  usePublishState,
  withRankingProfile,
  withSeeding,
  withDraws,
  eventType,
  category,
  eventId,
  flights,
  drawId,
  getRanking,
}: Pick<ParticipantEntryArgs, 'usePublishState' | 'withRankingProfile' | 'withSeeding' | 'withDraws'> & {
  /** the draw as the read shows it: the draw itself, unless it is a published view that withholds some structure */
  shownDraw: (drawDefinition: DrawDefinition) => DrawDefinition;
  /** whether the read shows the draw; a draw that is not shown is read for its published seeding alone */
  drawShown: boolean;
  drawDefinitions: DrawDefinition[];
  participantMap: ParticipantMap;
  derivedDrawInfo: DerivedDrawInfo;
  eventPublishedSeeding: EventPublishStateEntry['status']['publishedSeeding'];
  eventType: EventTypeUnion | undefined;
  category: Category | undefined;
  eventId: string;
  flights: Flight[];
  drawId: string;
  getRanking: RankingLookup;
}) {
  const drawDefinition = drawDefinitions.find((drawDefinition: DrawDefinition) => drawDefinition.drawId === drawId);
  const scaleNames = [category?.categoryName, category?.ageCategoryCode].filter(Boolean);
  const { structures = [], drawOrder, drawName, drawType, startDate, endDate } = drawDefinition ?? {};
  const flight = flights?.find((flight: Flight) => flight.drawId === drawId);
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
  const entries = drawDefinition?.entries || flight?.drawEntries || [];
  const flightNumber = flight?.flightNumber;

  // already in structureSort order: processEvent reads a sorted view of the draw
  const shownDrawDefinition = drawShown && drawDefinition ? shownDraw(drawDefinition) : undefined;
  const shownStructures: Structure[] = shownDrawDefinition?.structures ?? [];
  const orderedStructureIds = shownStructures.flatMap(
    ({ structureId, structures }: Structure & { structures?: Structure[] }) => {
      return [structureId, ...(structures ?? []).map(({ structureId }) => structureId)];
    },
  );

  let qualifyingPositionAssignments,
    qualifyingSeedAssignments,
    mainPositionAssignments,
    mainSeedAssignments,
    drawSize = 0;

  // the players whose place in the draw is shown, in whichever structure: only they have a draw entry to list
  const shownParticipantIds = new Set<string | undefined>(
    shownStructures.flatMap((structure) =>
      getParticipantIds(getPositionAssignments({ structure }).positionAssignments),
    ),
  );
  let seededInMain: SeedAssignment[] | undefined, seededInQualifying: SeedAssignment[] | undefined;

  const assignedParticipantIds = new Set(
    structures
      .filter(({ stage, stageSequence }: Structure) => (stage === MAIN && stageSequence === 1) || stage === QUALIFYING)
      .flatMap((structure: Structure) => {
        const { positionAssignments } = getPositionAssignments({ structure });
        const { seedAssignments, stageSequence, stage } = structure;
        const shown = shownStructures.includes(structure);

        if (stage === MAIN) {
          seededInMain = seedAssignments;
          if (shown) {
            drawSize = positionAssignments?.length ?? 0;
            mainPositionAssignments = positionAssignments;
            mainSeedAssignments = seedAssignments;
          }
        } else if (stageSequence === 1) {
          seededInQualifying = seedAssignments;
          if (shown) {
            qualifyingPositionAssignments = positionAssignments;
            qualifyingSeedAssignments = seedAssignments;
          }
        }
        return positionAssignments;
      })
      .map(({ participantId }: PositionAssignment) => participantId)
      .filter(Boolean),
  );

  // a participant's seeding is read from every structure: what is shown of it is decided by the published seeding
  const mainSeedingMap = getSeedingMap(seededInMain);
  const qualifyingSeedingMap = getSeedingMap(seededInQualifying);
  const entryShown = (participantId: string) =>
    drawShown && (!drawDefinition || shownParticipantIds.has(participantId));

  const relevantEntries = drawDefinition
    ? entries.filter(({ participantId }: Entry) => assignedParticipantIds.has(participantId))
    : entries;

  const seedingPublished =
    !usePublishState ||
    (eventPublishedSeeding?.published &&
      (eventPublishedSeeding?.drawIds?.length === 0 || eventPublishedSeeding?.drawIds?.includes(drawId)));

  for (const entry of relevantEntries) {
    if (!participantMap[entry.participantId]) continue;
    const { entryStatus, entryStage, entryPosition, participantId } = entry;

    const ranking = getRanking({
      participantId,
      scaleNames,
      eventType,
    });

    const addParticipantDrawEntry = (id: string) => {
      if (!participantMap[id]) return;
      // keyed by drawId while the entries are gathered: getParticipants returns the values as an array
      const participantDraws = participantMap[id].draws as Record<string, ParticipantDrawEntry> | undefined;
      if (participantDraws?.[drawId]) return;

      const { seedAssignments, seedValue } = addParticipantDrawEntrySeedings({
        participantMap,
        id,
        participantId,
        eventId,
        eventType,
        drawId,
        mainSeedingMap,
        qualifyingSeedingMap,
        seedingPublished,
        withSeeding,
      });

      if ((withDraws || withRankingProfile) && entryShown(participantId)) {
        (participantMap[id].draws as Record<string, ParticipantDrawEntry>)[drawId] = definedAttributes(
          {
            seedAssignments,
            entryPosition,
            entryStatus,
            entryStage,
            seedValue,
            eventId,
            ranking,
            drawId,
          },
          false,
          false,
          true,
        );
      }
    };

    if (!([UNGROUPED, UNPAIRED] as Entry['entryStatus'][]).includes(entryStatus)) {
      addParticipantDrawEntry(participantId);

      const individualParticipantIds = participantMap[participantId].participant.individualParticipantIds ?? [];
      individualParticipantIds?.forEach(addParticipantDrawEntry);
    }
  }

  if (!drawShown) return;

  // `stage` is required, but an imported structure may omit it: there is then no stage to list
  const stages = shownStructures.reduce((stages: StageTypeUnion[], structure: Structure) => {
    if (structure.stage && !stages.includes(structure.stage)) stages.push(structure.stage);
    return stages;
  }, []);

  // only the links between structures that are shown: a link to any other would tell that it exists
  const linksCount = (shownDrawDefinition?.links ?? []).length;

  derivedDrawInfo[drawId] = {
    qualifyingPositionAssignments,
    qualifyingSeedAssignments,
    mainPositionAssignments,
    qualifyingSeedingMap: getSeedingMap(qualifyingSeedAssignments),
    mainSeedAssignments,
    orderedStructureIds,
    mainSeedingMap: getSeedingMap(mainSeedAssignments),
    flightNumber,
    linksCount,
    drawOrder,
    drawName,
    drawType,
    startDate,
    drawSize,
    endDate,
    drawId,
    stages,
  };
}

/** every matchUp of an event is kept by matchUpId, and a round robin group's matchUps by group, for the tallies */
function recordEventMatchUp({
  withRankingProfile,
  drawDefinitions,
  rrContainerInfo,
  rrGroupMatchUps,
  mappedMatchUps,
  matchUp,
  event,
}: {
  withRankingProfile?: boolean;
  drawDefinitions: DrawDefinition[];
  rrContainerInfo: RRContainerInfo;
  rrGroupMatchUps: { [structureId: string]: HydratedMatchUp[] };
  mappedMatchUps: { [key: string]: HydratedMatchUp };
  matchUp: HydratedMatchUp;
  event: Event;
}) {
  const { containerStructureId, structureId, matchUpId, drawId } = matchUp;
  mappedMatchUps[matchUpId] = matchUp;

  if (withRankingProfile && containerStructureId && structureId && drawId) {
    if (!rrGroupMatchUps[structureId]) rrGroupMatchUps[structureId] = [];
    rrGroupMatchUps[structureId].push(matchUp);
    if (!rrContainerInfo[containerStructureId]) {
      const drawDef = drawDefinitions.find((dd) => dd.drawId === drawId);
      if (drawDef) rrContainerInfo[containerStructureId] = { drawDefinition: drawDef, drawId, event };
    }
  }
}

function processEventMatchUp({
  getRelevantParticipantIds,
  withScheduleItems,
  tournamentRecord,
  scheduleAnalysis,
  participantMap,
  nextMatchUps,
  withOpts,
  matchUp,
}: Pick<ParticipantEntryArgs, 'withScheduleItems' | 'tournamentRecord' | 'scheduleAnalysis' | 'participantMap'> & {
  getRelevantParticipantIds: RelevantParticipantIds;
  nextMatchUps?: boolean;
  withOpts: ParticipantEntryOptions;
  matchUp: HydratedMatchUp;
}) {
  const {
    finishingPositionRange,
    potentialParticipants,
    tieMatchUps = [],
    sides = [],
    winningSide,
    matchUpType,
    matchUpId,
    eventId,
    drawId,
    collectionId,
    containerStructureId,
    stageSequence,
    finishingRound,
    matchUpStatus,
    roundPosition,
    roundNumber,
    structureId,
    schedule,
    score,
    stage,
  } = matchUp;

  const baseAttrs = {
    finishingPositionRange,
    containerStructureId,
    finishingRound,
    stageSequence,
    roundPosition,
    collectionId,
    roundNumber,
    structureId,
    schedule,
    eventId,
    drawId,
    score,
    stage,
  };

  processSides({
    ...baseAttrs,
    ...withOpts,
    matchUpStatus,
    winningSide,
    matchUpType,
    matchUpId,
    sides,
  });

  for (const tieMatchUp of tieMatchUps) {
    const {
      winningSide: tieMatchUpWinningSide,
      sides: tieMatchUpSides = [],
      matchUpId: tieMatchUpId,
      collectionPosition,
      collectionId: tieCollectionId,
      schedule: lineSchedule,
      score: lineScore,
      matchUpStatus,
      matchUpType,
    } = tieMatchUp;
    processSides({
      ...baseAttrs,
      ...withOpts,
      // a line is on court where and when its own schedule says; what it does not say is its dual's
      schedule: lineScheduleOf({ lineSchedule, dualSchedule: schedule }),
      // whether a walked-over line was played is read from its own score, never from the dual's
      score: lineScore,
      winningSide: tieMatchUpWinningSide,
      tieWinningSide: winningSide,
      matchUpTieId: matchUpId,
      matchUpId: tieMatchUpId,
      sides: tieMatchUpSides,
      collectionId: tieCollectionId,
      collectionPosition,
      matchUpSides: sides,
      matchUpStatus,
      matchUpType,
    });
  }

  if (Array.isArray(potentialParticipants) && (nextMatchUps || !!scheduleAnalysis || withScheduleItems)) {
    processPotentialParticipants({
      getRelevantParticipantIds,
      potentialParticipants,
      withScheduleItems,
      tournamentRecord,
      scheduleAnalysis,
      participantMap,
      matchUpStatus,
      roundPosition,
      structureId,
      matchUpType,
      roundNumber,
      matchUpId,
      schedule,
      eventId,
      drawId,
      score,
    });
  }
}

function processPotentialParticipants({
  getRelevantParticipantIds,
  potentialParticipants,
  withScheduleItems,
  tournamentRecord,
  scheduleAnalysis,
  participantMap,
  matchUpStatus,
  roundPosition,
  structureId,
  matchUpType,
  roundNumber,
  matchUpId,
  schedule,
  eventId,
  drawId,
  score,
}: Pick<
  HydratedMatchUp,
  | 'matchUpStatus'
  | 'roundPosition'
  | 'structureId'
  | 'matchUpType'
  | 'roundNumber'
  | 'matchUpId'
  | 'schedule'
  | 'eventId'
  | 'drawId'
  | 'score'
> &
  Pick<ParticipantEntryArgs, 'withScheduleItems' | 'tournamentRecord' | 'scheduleAnalysis' | 'participantMap'> & {
    getRelevantParticipantIds: RelevantParticipantIds;
    potentialParticipants: NonNullable<HydratedMatchUp['potentialParticipants']>;
  }) {
  const potentialParticipantIds: string[] = getParticipantIds(potentialParticipants.flat());
  potentialParticipantIds?.forEach((participantId) => {
    const relevantParticipantIds: string[] = getRelevantParticipantIds(participantId);

    relevantParticipantIds?.forEach((relevantParticipantId) => {
      if (!participantMap[relevantParticipantId]) {
        return;
      }
      participantMap[relevantParticipantId].potentialMatchUps[matchUpId] = definedAttributes({
        tournamentId: tournamentRecord?.tournamentId,
        matchUpId,
        eventId,
        drawId,
      });
    });

    if (!!scheduleAnalysis || withScheduleItems) {
      addScheduleItem({
        potential: true,
        participantMap,
        participantId,
        matchUpStatus,
        roundPosition,
        structureId,
        matchUpType,
        roundNumber,
        matchUpId,
        schedule,
        drawId,
        score,
      });
    }
  });
}

function calculateRRRange({
  drawPositionsCount,
  containerStructureId,
  bracketsCount,
  playoffStructure,
  drawDefinition,
  bracketSize,
  order,
}: {
  drawPositionsCount: number;
  containerStructureId: string;
  bracketsCount: number;
  playoffStructure: Structure | undefined;
  drawDefinition: DrawDefinition;
  bracketSize: number;
  order: number | undefined;
}) {
  if (drawPositionsCount === bracketSize && order) {
    return [order, order];
  }
  if (bracketsCount > 1 && order && !playoffStructure) {
    return [1, bracketsCount];
  }
  if (bracketsCount > 1 && order && playoffStructure) {
    const advancingPositions = finishingPositionsOf(
      drawDefinition.links?.find((link) => link.source.structureId === containerStructureId)?.source,
    );
    if (advancingPositions) {
      const totalAdvancing = advancingPositions.length * bracketsCount;
      if (advancingPositions.includes(order)) {
        return [1, totalAdvancing];
      }
      const finishingOffset = (bracketSize - order) * bracketsCount;
      return [totalAdvancing + 1, drawPositionsCount - finishingOffset];
    }
  }
  return undefined;
}

function processRRBracket({
  containedStructure,
  rrGroupMatchUps,
  drawPositionsCount,
  containerStructureId,
  bracketsCount,
  playoffStructure,
  drawDefinition,
  drawPositions,
  groupPlaces,
  tallyPolicies,
  matchUpFormat,
}: {
  tallyPolicies?: PolicyDefinitions;
  matchUpFormat?: string;
  containedStructure: Structure;
  rrGroupMatchUps: { [structureId: string]: HydratedMatchUp[] };
  drawPositionsCount: number;
  containerStructureId: string;
  bracketsCount: number;
  playoffStructure?: Structure;
  drawDefinition: DrawDefinition;
  drawPositions: { [participantId: string]: number[] };
  groupPlaces: { [participantId: string]: RRGroupPlace };
}) {
  const childStructureId = containedStructure.structureId;
  const groupMatchUps = rrGroupMatchUps[childStructureId];
  if (!groupMatchUps?.length) return;

  const positionAssignments = positionAssignmentsOf(containedStructure);
  // participants are tallied from the positions they are assigned: a group with matchUps to tally has assignments
  if (!positionAssignments) return;
  const bracketSize = positionAssignments.length;
  const { subOrderMap } = createSubOrderMap({ positionAssignments });

  // the group is ordered as the draw orders it: by the tally policy in force and the group's matchUpFormat
  const tallyResult = tallyParticipantResults({
    matchUpFormat: containedStructure.matchUpFormat ?? matchUpFormat,
    policyDefinitions: tallyPolicies,
    matchUps: groupMatchUps,
    subOrderMap,
  });
  if (!tallyResult?.participantResults) return;

  for (const [participantId, result] of Object.entries(tallyResult.participantResults)) {
    const order = result.groupOrder || result.provisionalOrder;
    if (!order) continue;

    const range = calculateRRRange({
      drawPositionsCount,
      containerStructureId,
      bracketsCount,
      playoffStructure,
      drawDefinition,
      bracketSize,
      order,
    });

    if (range) drawPositions[participantId] = range;

    // The place within the group, for awards keyed by it (AwardProfile.groupOrderPoints). Only a resolved
    // groupOrder counts: a provisional order is a guess about an unfinished group.
    if (result.groupOrder && bracketSize) {
      groupPlaces[participantId] = {
        structureId: childStructureId,
        groupOrder: result.groupOrder,
        groupSize: bracketSize,
      };
    }
  }
}

function computeRRFinishingPositions({
  policyDefinitions,
  tournamentRecord,
  withRankingProfile,
  rrContainerInfo,
  rrGroupMatchUps,
}: {
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  withRankingProfile?: boolean;
  rrContainerInfo: RRContainerInfo;
  rrGroupMatchUps: { [structureId: string]: HydratedMatchUp[] };
}) {
  // keyed by ids from the record and used only within this query: nothing is inherited, so a drawId, structureId or
  // participantId of "__proto__", "constructor" or "toString" is an ordinary key, never a built-in that writes land on
  const rrFinishingPositions: { [drawId: string]: { [participantId: string]: number[] } } = idRecord();
  const rrGroupPlaces: { [drawId: string]: { [participantId: string]: RRGroupPlace } } = idRecord();

  if (!withRankingProfile) return { rrFinishingPositions, rrGroupPlaces };

  for (const [containerStructureId, containerInfo] of Object.entries(rrContainerInfo)) {
    const { drawDefinition, drawId, event } = containerInfo;
    // a tally policy passed with the call is used, as refreshParticipantResults uses it; otherwise the one attached
    const tallyPolicies = policyDefinitions?.[POLICY_TYPE_ROUND_ROBIN_TALLY]
      ? policyDefinitions
      : getPolicyDefinitions({ policyTypes: [POLICY_TYPE_ROUND_ROBIN_TALLY], tournamentRecord, drawDefinition, event })
          .policyDefinitions;
    const mainStructure = drawDefinition.structures?.find(
      (s) => s.structureType === CONTAINER && s.stage === MAIN && s.stageSequence === 1,
    );
    const containedStructures = structuresOf(mainStructure);
    if (!containedStructures) continue;

    const bracketsCount = containedStructures.length;
    const drawPositionsCount = containedStructures.reduce((sum, s) => sum + (positionAssignmentsOf(s)?.length || 0), 0);
    const playoffStructure = drawDefinition.structures?.find((s) => s.stage === PLAY_OFF);

    if (!rrFinishingPositions[drawId]) rrFinishingPositions[drawId] = idRecord();
    if (!rrGroupPlaces[drawId]) rrGroupPlaces[drawId] = idRecord();

    for (const containedStructure of containedStructures) {
      processRRBracket({
        containedStructure,
        rrGroupMatchUps,
        drawPositionsCount,
        containerStructureId,
        bracketsCount,
        playoffStructure,
        drawDefinition,
        drawPositions: rrFinishingPositions[drawId],
        groupPlaces: rrGroupPlaces[drawId],
        matchUpFormat: mainStructure?.matchUpFormat,
        tallyPolicies,
      });
    }
  }

  return { rrFinishingPositions, rrGroupPlaces };
}

const isUnplayedExit = (scheduleItem: { matchUpStatus?: MatchUpStatusUnion; checkScoreHasValue?: boolean }) =>
  isExit(scheduleItem.matchUpStatus) && !scheduleItem.checkScoreHasValue;

/**
 * Orders schedule items by scheduled date, then by the minutes of their scheduled time. The items are objects, so they
 * are compared on their fields: a comparator for time strings would read every item as midnight and leave them unsorted.
 */
export function scheduleItemSort(
  a: { scheduledDate?: string; scheduledTime?: string },
  b: { scheduledDate?: string; scheduledTime?: string },
): number {
  const dateA = a.scheduledDate ?? '';
  const dateB = b.scheduledDate ?? '';
  if (dateA !== dateB) return dateA < dateB ? -1 : 1;
  return timeStringMinutes(a.scheduledTime) - timeStringMinutes(b.scheduledTime);
}

function detectScheduleConflicts({
  scheduleItems,
  potentialMatchUps,
  scheduleAnalysis,
}: Pick<MappedParticipant, 'scheduleItems' | 'potentialMatchUps'> & Pick<ParticipantEntryArgs, 'scheduleAnalysis'>) {
  const scheduledMinutesDifference =
    typeof scheduleAnalysis === 'object' && isObject(scheduleAnalysis)
      ? scheduleAnalysis.scheduledMinutesDifference
      : 0;
  const scheduleConflicts: { [key: string]: ScheduleConflict } = {};

  const dateItems = scheduleItems.reduce((dateItems: Record<string, typeof scheduleItems>, scheduleItem) => {
    // addScheduleItem always writes a scheduledDate: '' for a matchUp with none
    const { scheduledDate = '', scheduledTime } = scheduleItem;
    if (!dateItems[scheduledDate]) dateItems[scheduledDate] = [];
    if (scheduledTime) dateItems[scheduledDate].push(scheduleItem);

    return dateItems;
  }, idRecord());

  Object.values(dateItems).forEach((items) => items.sort(scheduleItemSort));

  for (const scheduleItem of scheduleItems) {
    const { typeChangeTimeAfterRecovery, timeAfterRecovery, scheduledDate = '', scheduledTime } = scheduleItem;

    const scheduleItemsToConsider = dateItems[scheduledDate];
    const scheduledMinutes = timeStringMinutes(scheduledTime);

    // a walkover or a default with no score was not played: it is passed over, before or after the other matchUp
    if (isUnplayedExit(scheduleItem)) continue;

    for (const consideredItem of scheduleItemsToConsider) {
      const ignoreItem = consideredItem.matchUpId === scheduleItem.matchUpId || isUnplayedExit(consideredItem);
      if (ignoreItem) continue;

      const typeChange = scheduleItem.matchUpType !== consideredItem.matchUpType;

      const notBeforeTime = typeChange ? typeChangeTimeAfterRecovery || timeAfterRecovery : timeAfterRecovery;

      const sameDraw = scheduleItem.drawId === consideredItem.drawId;

      const bothPotential = potentialMatchUps[scheduleItem.matchUpId] && potentialMatchUps[consideredItem.matchUpId];

      const consideredMinutes = timeStringMinutes(consideredItem.scheduledTime);
      const minutesDifference = Math.abs(consideredMinutes - scheduledMinutes);
      const itemIsPrior = consideredMinutes >= scheduledMinutes;

      const timeOverlap =
        scheduledMinutesDifference && !Number.isNaN(scheduledMinutesDifference)
          ? minutesDifference <= scheduledMinutesDifference
          : itemIsPrior && timeStringMinutes(consideredItem.scheduledTime) < timeStringMinutes(notBeforeTime);

      if (timeOverlap && !(bothPotential && sameDraw) && itemIsPrior) {
        const key = [scheduleItem.matchUpId, consideredItem.matchUpId].sort(stringSort).join('|');
        scheduleConflicts[key] = {
          priorScheduledMatchUpId: scheduleItem.matchUpId,
          matchUpIdWithConflict: consideredItem.matchUpId,
        };
      }
    }
  }

  return scheduleConflicts;
}

function computeStatisticsAndRankingProfile({
  rrFinishingPositions,
  rrGroupPlaces,
  withRankingProfile,
  scheduleAnalysis,
  withStatistics,
  derivedDrawInfo,
  participantMap,
}: RoundRobinResults &
  Pick<ParticipantEntryArgs, 'withRankingProfile' | 'scheduleAnalysis' | 'withStatistics' | 'participantMap'> & {
    derivedDrawInfo: DerivedDrawInfo;
  }) {
  const participantIdsWithConflicts: string[] = [];
  const aggregators: any[] = Object.values(participantMap);

  for (const participantAggregator of aggregators) {
    const {
      wins,
      losses,
      [SINGLES]: { wins: singlesWins, losses: singlesLosses },
      [DOUBLES]: { wins: doublesWins, losses: doublesLosses },
    } = participantAggregator.counters;

    const addStatValue = (statCode: string, wins: number, losses: number) => {
      const denominator = wins + losses;
      const numerator = wins;

      const statValue = denominator && numerator / denominator;

      participantAggregator.statistics[statCode] = {
        denominator,
        numerator,
        statValue,
        statCode,
      };
    };

    if (withStatistics) {
      addStatValue(WIN_RATIO, wins, losses);
      addStatValue(`${WIN_RATIO}.${SINGLES}`, singlesWins, singlesLosses);
      addStatValue(`${WIN_RATIO}.${DOUBLES}`, doublesWins, doublesLosses);
    }

    if (withRankingProfile) {
      computeRankingProfileForParticipant({
        participantAggregator,
        derivedDrawInfo,
        rrFinishingPositions,
        rrGroupPlaces,
      });
    }

    if (scheduleAnalysis) {
      computeScheduleConflictsForParticipant({
        participantAggregator,
        scheduleAnalysis,
        participantMap,
        participantIdsWithConflicts,
      });
    }
  }

  return participantIdsWithConflicts;
}

function computeRankingProfileForParticipant({
  participantAggregator,
  derivedDrawInfo,
  rrFinishingPositions,
  rrGroupPlaces,
}: RoundRobinResults & { participantAggregator: RankingParticipant; derivedDrawInfo: DerivedDrawInfo }) {
  const diff = (range: number[] = []) => Math.abs(range[0] - range[1]);
  const participantId = participantAggregator.participant.participantId;

  for (const drawId of Object.keys(participantAggregator.draws)) {
    const { orderedStructureIds = [], flightNumber } = derivedDrawInfo[drawId] ?? {};
    if (!participantAggregator.structureParticipation || !orderedStructureIds.length) continue;
    const groupOrder: RRGroupPlace | undefined = rrGroupPlaces[drawId]?.[participantId];

    let finishingPositionRange: number[] | undefined;
    let nonQualifyingOrder = 0;

    const orderedParticipation = orderedStructureIds
      .map((structureId) => {
        const participation = participantAggregator.structureParticipation[structureId];
        if (!participation) return undefined;

        // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value is replaced, as before
        if (!finishingPositionRange) finishingPositionRange = participation?.finishingPositionRange;
        if (diff(finishingPositionRange) > diff(participation?.finishingPositionRange))
          finishingPositionRange = participation?.finishingPositionRange;

        const notQualifying = participation.stage !== QUALIFYING;
        if (notQualifying) nonQualifyingOrder += 1;

        const participationOrder = notQualifying ? nonQualifyingOrder : undefined;

        // the participation in a round robin group carries the place within that group
        const inGroup = groupOrder?.structureId === structureId ? groupOrder : undefined;

        return definedAttributes({
          ...participation,
          participationOrder,
          flightNumber,
          groupOrder: inGroup?.groupOrder,
          groupSize: inGroup?.groupSize,
        });
      })
      .filter(Boolean);

    if (participantAggregator.draws[drawId]) {
      const rrRange = rrFinishingPositions[drawId]?.[participantId];
      if (rrRange) finishingPositionRange = rrRange;

      participantAggregator.draws[drawId].finishingPositionRange = finishingPositionRange;
      participantAggregator.draws[drawId].structureParticipation = orderedParticipation;
    }
  }
}

function computeScheduleConflictsForParticipant({
  participantAggregator,
  scheduleAnalysis,
  participantMap,
  participantIdsWithConflicts,
}: Pick<ParticipantEntryArgs, 'scheduleAnalysis' | 'participantMap'> & {
  participantAggregator: MappedParticipant;
  participantIdsWithConflicts: string[];
}) {
  const scheduleItems = participantAggregator.scheduleItems ?? [];
  const potentialMatchUps = participantAggregator.potentialMatchUps ?? {};

  participantAggregator.scheduleConflicts = detectScheduleConflicts({
    scheduleAnalysis,
    scheduleItems,
    potentialMatchUps,
  });

  const pid = participantAggregator.participant.participantId;
  if (Object.keys(participantAggregator.scheduleConflicts).length) {
    participantIdsWithConflicts.push(pid);
  }

  participantMap[pid].scheduleConflicts = participantAggregator.scheduleConflicts;
}

import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { isCompetitorRole } from '@Helpers/participants/participantRoleOf';
import { getParticipants } from '@Query/participants/getParticipants';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getDetailsWTN } from '@Query/scales/getDetailsWTN';
import { filterMatchUps } from '@Query/filterMatchUps';

// constants and types
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { STRUCTURE_SELECTED_STATUSES, WITHDRAWN } from '@Constants/entryStatusConstants';
import { DOUBLES_MATCHUP, SINGLES_MATCHUP } from '@Constants/matchUpTypes';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { DOUBLES_EVENT } from '@Constants/eventConstants';
import { ParticipantMap } from '@Types/factoryTypes';
import type { Entry, Event, Structure, Tournament } from '@Types/tournamentTypes';
import type { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';

type GetEntryStatusReportsArgs = {
  tournamentRecord: Tournament;
};

export function getEntryStatusReports({ tournamentRecord }: GetEntryStatusReportsArgs) {
  return buildEntryStatusReports({ tournamentRecord });
}

type BuildEntryStatusReportsArgs = GetEntryStatusReportsArgs & {
  /** built with scale values, events, seeding and draws, as a report context's is; built here when absent */
  participantMap?: ParticipantMap;
  /** all of the record's hydrated matchUps, as a report context's are; built here when absent */
  matchUps?: HydratedMatchUp[];
};

type ReportEntry = Pick<Entry, 'participantId' | 'entryStatus' | 'entryStage'> & {
  drawId: string;
  qualifyingSeeding?: number | string;
  mainSeeding?: number | string;
};
type EntryCounts = Record<string, { count: number; pct?: number }>;
type EventDetailsMap = Exclude<ParticipantMap[string]['events'], unknown[]>;
type DrawDetailsMap = Exclude<ParticipantMap[string]['draws'], unknown[]>;
type EventStatusReport = { tournamentId: string; eventId: string } & {
  [key: `${string}_count` | `${string}_pct`]: number | undefined;
};
type ParticipantEntryReport = ReportEntry &
  ReturnType<typeof getDetailsWTN> & {
    participantType?: HydratedParticipant['participantType'];
    eventType?: Event['eventType'];
    tournamentId: string;
    eventId: string;
    ranking?: unknown;
  };

/** `getEntryStatusReports` from a participantMap and hydrated matchUps already built, as a report context carries them */
export function buildEntryStatusReports({ tournamentRecord, participantMap, matchUps }: BuildEntryStatusReportsArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const tournamentId = tournamentRecord.tournamentId;
  participantMap ??= getParticipants({
    withScaleValues: true,
    withEvents: true, // so that event rankings will be present
    withSeeding: true,
    tournamentRecord,
    withDraws: true,
  }).participantMap;

  const matchUpFilters = { matchUpTypes: [SINGLES_MATCHUP, DOUBLES_MATCHUP] };
  const nonTeamMatchUps =
    (matchUps
      ? filterMatchUps({ matchUps, ...matchUpFilters })
      : allTournamentMatchUps({ tournamentRecord, matchUpFilters }).matchUps) ?? [];

  const nonTeamEnteredParticipantIds = nonTeamMatchUps
    .flatMap(({ sides, matchUpType }) =>
      sides
        ?.flatMap((side: any) =>
          matchUpType === DOUBLES_MATCHUP
            ? side?.participant?.individualParticipantIds
            : side?.participant?.participantId || side.participantId,
        )
        .filter(Boolean),
    )
    .filter(Boolean);

  const withDrawnParticipantIds: string[] = [];
  const participantEntryReports: Record<string, ParticipantEntryReport[]> = {};
  const entryStatusReports: Record<string, EventStatusReport> = {};
  const eventReports: Record<
    string,
    {
      tournamentId: string;
      eventId: string;
      entries: (ReportEntry | undefined)[];
      entryStatuses: EntryCounts;
      withoutStatusCount: number;
    }
  > = {};

  let drawDefinitionsCount = 0;

  const pushEntryReport = ({
    id,
    entry,
    eventId,
    eventType,
  }: {
    id: string;
    entry: ReportEntry | undefined;
    eventId: string;
    eventType?: Event['eventType'];
  }) => {
    const { qualifyingSeeding, mainSeeding, entryStatus, entryStage, drawId } = entry!;

    if (!participantEntryReports[id]) participantEntryReports[id] = [];

    const { participant, events } = participantMap?.[id] ?? {};
    const entryDetailsWTN = getDetailsWTN({ participant, eventType });
    const ranking = (events as EventDetailsMap | undefined)?.[eventId]?.ranking;

    // matched on the WITHDRAWN entry status, the same status the entryStatuses counts use
    if (entryStatus === WITHDRAWN) withDrawnParticipantIds.push(id);

    participantEntryReports[id].push({
      participantType: participant?.participantType,
      participantId: id,
      tournamentId,
      eventType,
      eventId,
      drawId,
      entryStatus,
      entryStage,
      ...entryDetailsWTN,
      ranking,
      mainSeeding,
      qualifyingSeeding,
    });
  };

  // Who was in a draw and how they got there...
  for (const event of tournamentRecord.events ?? []) {
    const entryStatuses: EntryCounts = {};
    // an entry without a status (an imported record) adds no status column: it is counted apart, so the counts
    // reconcile with the entries listed, and no status is invented for it
    let withoutStatusCount = 0;
    const countEntryStatus = (entryStatus: Entry['entryStatus']) => {
      if (entryStatus == null) {
        withoutStatusCount += 1;
        return;
      }
      entryStatuses[entryStatus] ??= { count: 0 };
      entryStatuses[entryStatus].count += 1;
    };

    const { drawDefinitions = [], eventType, eventId } = event;
    const entries = drawDefinitions.flatMap((params) => {
      const { drawId, entries } = params;
      drawDefinitionsCount += 1;

      // build up assignedParticipantIds array
      // to ensure that only assignedParticipants are included
      const stageFilter = ({ stage, stageSequence }: Structure) =>
        (stage === MAIN && stageSequence === 1) || stage === QUALIFYING;
      // a round-robin container holds its assignments on its groups; getPositionAssignments reads both shapes
      const structures: Structure[] = params.structures ?? [];
      const assignedParticipantIds = structures
        .filter(stageFilter)
        .flatMap((structure) => getPositionAssignments({ structure }).positionAssignments)
        .filter(Boolean)
        .map(({ participantId }) => participantId);

      const entryFilter = ({ participantId }: Entry) => assignedParticipantIds.includes(participantId);

      const createEntryProfile = (params: Entry) => {
        const { participantId, entryStatus, entryStage } = params;
        countEntryStatus(entryStatus);

        const seedAssignments = (participantMap?.[participantId]?.draws as DrawDetailsMap | undefined)?.[drawId]
          ?.seedAssignments;
        const mainSeeding = seedAssignments?.[MAIN]?.seedValue ?? seedAssignments?.[MAIN]?.seedNumber;
        const qualifyingSeeding = seedAssignments?.[QUALIFYING]?.seedValue ?? seedAssignments?.[QUALIFYING]?.seedNumber;

        return {
          qualifyingSeeding,
          participantId,
          mainSeeding,
          entryStatus,
          entryStage,
          drawId,
        };
      };

      // a draw without an entries list contributes no entries
      return (entries ?? []).filter(entryFilter).map(createEntryProfile);
    });

    const createEntryMap = (entry: ReportEntry | undefined) => {
      const participantId = entry!.participantId;
      const individualParticipantIds = participantMap?.[participantId].participant.individualParticipantIds?.filter(
        // ensure that for TEAM events individuals who did not compete are not included
        (id) => nonTeamEnteredParticipantIds.includes(id),
      );
      return participantId && { [participantId]: { individualParticipantIds } };
    };

    const processDoublesEvent = () => {
      const participantEntriesMap = Object.assign({}, ...entries.map(createEntryMap).filter(Boolean));

      const processIndividuals = (entry: ReportEntry | undefined) => {
        participantEntriesMap[entry!.participantId].individualParticipantIds.forEach(
          (individualParticipantId: string) => {
            pushEntryReport({
              id: individualParticipantId,
              eventType,
              eventId,
              entry,
            });
          },
        );
      };

      // add entry details into participantEntryReports
      entries.forEach(processIndividuals);
    };

    if (eventType === DOUBLES_EVENT) {
      processDoublesEvent();
    } else {
      // add entry details into participantEntryReports
      entries.forEach((entry) => {
        pushEntryReport({
          id: entry?.participantId as string,
          eventType,
          eventId,
          entry,
        });
      });
    }

    // percentages are of the entries that carry a status; withoutStatusCount reconciles the counts with the entries
    const totalEntries: number = Object.values(entryStatuses).reduce((p, c) => p + c.count, 0);
    Object.keys(entryStatuses).forEach((key) => {
      entryStatuses[key].pct = (entryStatuses[key].count / totalEntries) * 100;
    });

    // for each entry of each event get their WTN and eventRanking
    eventReports[eventId] = { tournamentId, eventId, entries, entryStatuses, withoutStatusCount };

    const selectedStatuses = Object.assign(
      {},
      ...STRUCTURE_SELECTED_STATUSES.flatMap((entryStatus) => {
        return [
          {
            [entryStatus + '_count']: entryStatuses[entryStatus]?.count,
          },
          {
            [entryStatus + '_pct']: entryStatuses[entryStatus]?.pct,
          },
        ];
      }),
    );
    entryStatusReports[eventId] = {
      tournamentId,
      eventId,
      ...selectedStatuses,
      // only an event with status-less entries carries the column
      ...(withoutStatusCount ? { withoutStatus_count: withoutStatusCount } : {}),
    };
  }

  const individualParticipants = Object.values(participantMap ?? {}).filter(
    ({ participant }) => participant.participantType === INDIVIDUAL && isCompetitorRole(participant),
  );
  const nonParticipatingParticipantIds = individualParticipants
    .filter(({ participant }) => !nonTeamEnteredParticipantIds.includes(participant.participantId))
    .map(({ participant }) => participant.participantId);

  const tournamentEntryReport = {
    nonParticipatingEntriesCount: nonParticipatingParticipantIds.length,
    individualParticipantsCount: individualParticipants.length,
    eventsCount: Object.values(eventReports).length,
    nonParticipatingParticipantIds,
    drawDefinitionsCount,
    tournamentId,
  };

  // The public report exposes these three collections as unknown arrays.
  return {
    entryStatusReports: Object.values<unknown>(entryStatusReports).flat(),
    participantEntryReports: Object.values<unknown>(participantEntryReports).flat(),
    eventReports: Object.values<unknown>(eventReports).flat(),
    withDrawnParticipantIds,
    tournamentEntryReport,
  };
}

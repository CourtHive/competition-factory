import { canPreFilter, getMissingParticipantIds, getPreFilteredParticipants } from './getPreFilteredParticipants';
import { attributeFilter, type AttributeFilterArgs } from '@Tools/attributeFilter';
import { resolveParticipantTemplate } from './participantPrivacy';
import { plainParticipantMap } from './getParticipantMap';
import { getParticipantEntries } from '@Query/participants/getParticipantEntries';
import { filterParticipants } from '@Query/participants/filterParticipants';
import { withPublishedSeedingScales } from '@Query/publishing/publishedSeedingScales';
import { getPublishedEvent } from '@Query/publishing/getPublishedEventView';
import { getParticipantMap } from '@Query/participants/getParticipantMap';
import type { AttributeFilterTemplate } from '@Types/policyShapes';
import { decorateResult } from '@Functions/global/decorateResult';
import { definedAttributes } from '@Tools/definedAttributes';
import { isObject } from '@Tools/objects';
import type {
  DerivedDrawInfo,
  DerivedEventInfo,
  EventsPublishStatuses,
} from '@Query/participants/getParticipantEntries';
import {
  applyParticipantPrivacyToMap,
  stripCheckInAttribution,
  stripPresenceAttribution,
  stripPresenceAttributionFromMap,
} from '@Query/participants/participantPrivacy';

// constants and types
import { MISSING_TOURNAMENT_RECORD, ErrorType } from '@Constants/errorConditionConstants';
import { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import { POLICY_TYPE_PARTICIPANT } from '@Constants/policyConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { Tournament } from '@Types/tournamentTypes';
import {
  ContextProfile,
  ParticipantFilters,
  PolicyDefinitions,
  ScheduleAnalysis,
  ParticipantMap,
  MatchUpFilters,
  MappedParticipant,
} from '@Types/factoryTypes';

/** the privacy-filter arguments; a short name keeps the filtering line, and so the emitted JavaScript, as it was */
type F = AttributeFilterArgs<HydratedParticipant>;

type GetParticipantsArgs = {
  /** add each grouping's individual participants; a template keeps only the attributes it names */
  withIndividualParticipants?: boolean | AttributeFilterTemplate;
  participantFilters?: ParticipantFilters;
  scheduleAnalysis?: ScheduleAnalysis;
  policyDefinitions?: PolicyDefinitions;
  withPotentialMatchUps?: boolean;
  contextFilters?: MatchUpFilters;
  matchUpFilters?: MatchUpFilters;
  returnParticipantMap?: boolean; // defaults to true
  contextProfile?: ContextProfile;
  tournamentRecord: Tournament;
  withRankingProfile?: boolean;
  convertExtensions?: boolean;
  withScheduleItems?: boolean;
  withSignInStatus?: boolean;
  withTeamMatchUps?: boolean;
  withScaleValues?: boolean;
  usePublishState?: boolean;
  returnMatchUps?: boolean; // defaults to true
  withStatistics?: boolean;
  withOpponents?: boolean;
  withMatchUps?: boolean;
  internalUse?: boolean;
  withSeeding?: boolean;
  withEvents?: boolean;
  withDraws?: boolean;
  withISO2?: boolean;
  withIOC?: boolean;
};
/** the record with only its published events, each with only what is published of its draws and flights */
function publishedRecordView(tournamentRecord: Tournament): Tournament {
  const events = (tournamentRecord.events ?? []).flatMap((event) => getPublishedEvent({ event }) ?? []);
  return { ...tournamentRecord, events };
}

export function getParticipants(params: GetParticipantsArgs): {
  eventsPublishStatuses?: EventsPublishStatuses;
  participantIdsWithConflicts?: string[];
  participants?: HydratedParticipant[];
  missingParticipantIds?: string[];
  participantMap?: ParticipantMap;
  matchUps?: HydratedMatchUp[];
  derivedEventInfo?: DerivedEventInfo;
  derivedDrawInfo?: DerivedDrawInfo;
  mappedMatchUps?: { [matchUpId: string]: HydratedMatchUp };
  error?: ErrorType;
  success?: boolean;
} {
  const {
    withIndividualParticipants,
    participantFilters = {},
    withPotentialMatchUps,
    withRankingProfile,
    convertExtensions,
    policyDefinitions,
    withScheduleItems,
    scheduleAnalysis,
    withSignInStatus,
    withTeamMatchUps,
    withScaleValues,
    usePublishState,
    withStatistics,
    contextFilters,
    matchUpFilters,
    contextProfile,
    withOpponents,
    withMatchUps,
    internalUse,
    withSeeding,
    withEvents,
    withDraws,
    withISO2,
    withIOC,
  } = params;

  const stack = 'getParticipants';

  if (!params.tournamentRecord) return decorateResult({ stack, result: { error: MISSING_TOURNAMENT_RECORD } });

  // In the published view a participant is read without the seeding of an event or draw whose seeding is not
  // published: the scale item would name the event and tell the seed.
  const tournamentRecord = usePublishState
    ? withPublishedSeedingScales(params.tournamentRecord)
    : params.tournamentRecord;

  // In the published view a filter reads entries and positions from published events and what is published of
  // their draws alone, so whom it keeps tells nothing of the others.
  const filters = usePublishState && Object.keys(participantFilters).length > 0;
  const filterRecord = filters ? publishedRecordView(tournamentRecord) : tournamentRecord;

  // when the map is not returned, only the participants the filters can keep are built (with their groupings); the
  // filters below still decide, so what is returned is what building the whole pool returned
  const preFilter = canPreFilter(params);
  const mapResult = getParticipantMap({
    tournamentRecord: preFilter
      ? {
          ...tournamentRecord,
          participants: getPreFilteredParticipants({ participantFilters, tournamentRecord: filterRecord }),
        }
      : tournamentRecord,
    convertExtensions,
    withSignInStatus,
    withScaleValues,
    internalUse,
    withISO2,
    withIOC,
  });

  let { participantMap } = mapResult;

  const entriesResult = getParticipantEntries({
    withMatchUps: withMatchUps ?? withRankingProfile,
    withEvents: withEvents ?? withRankingProfile,
    withDraws: withDraws ?? withRankingProfile,
    withPotentialMatchUps,
    participantFilters,
    withRankingProfile,
    convertExtensions,
    withScheduleItems,
    policyDefinitions,
    tournamentRecord,
    scheduleAnalysis,
    withTeamMatchUps,
    usePublishState,
    withStatistics,
    contextFilters,
    matchUpFilters,
    participantMap,
    withOpponents,
    contextProfile,
    withSeeding,
  });

  const { participantIdsWithConflicts, eventsPublishStatuses, derivedEventInfo, derivedDrawInfo, mappedMatchUps } =
    entriesResult;

  const matchUps = entriesResult.matchUps;

  participantMap = entriesResult.participantMap;

  const nextMatchUps = scheduleAnalysis ?? withPotentialMatchUps;

  const processParticipant = ({
    potentialMatchUps,
    scheduleConflicts,
    scheduleItems,
    participant,
    statistics,
    opponents,
    matchUps,
    events,
    draws,
  }: MappedParticipant): HydratedParticipant => {
    const participantDraws = Object.values(draws);
    const participantOpponents = Object.values(opponents);
    if (withOpponents) {
      participantDraws?.forEach((draw) => {
        draw.opponents = participantOpponents.filter((opponent) => opponent.drawId === draw.drawId);
      });
    }

    return definedAttributes(
      {
        ...participant,
        scheduleConflicts: scheduleAnalysis ? Object.values(scheduleConflicts) : undefined,
        draws: withDraws || withRankingProfile ? participantDraws : undefined,
        events: withEvents || withRankingProfile ? Object.values(events) : undefined,
        matchUps: withMatchUps || withRankingProfile ? Object.values(matchUps) : undefined,
        opponents: withOpponents ? participantOpponents : undefined,
        potentialMatchUps: nextMatchUps ? Object.values(potentialMatchUps) : undefined,
        statistics: withStatistics ? Object.values(statistics) : undefined,
        scheduleItems: withScheduleItems ? scheduleItems : undefined,
      },
      false,
      false,
      true,
    );
  };

  const ppMap = new Map<string, HydratedParticipant>();
  for (const participantId of Object.keys(participantMap)) {
    ppMap.set(participantId, processParticipant(participantMap[participantId]));
  }

  const processedParticipants: HydratedParticipant[] = [...ppMap.values()];

  const template = resolveParticipantTemplate(policyDefinitions?.[POLICY_TYPE_PARTICIPANT]?.participant);

  // filter must be last so attributes can be used for reporting & etc.
  const filteredParticipants = filterParticipants({
    participants: processedParticipants,
    tournamentRecord: filterRecord,
    participantFilters,
  });

  if (withIndividualParticipants) {
    const template = isObject(withIndividualParticipants) ? withIndividualParticipants : undefined;
    for (const participant of filteredParticipants) {
      for (const individualParticipantId of participant.individualParticipantIds ?? []) {
        participant.individualParticipants ??= [];
        const source = ppMap.get(String(individualParticipantId));
        if (!source) continue;
        const individualParticipant = template ? attributeFilter({ template, source } as F) : source;
        // a privacy template may remove attributes; the participant queries still emit a HydratedParticipant
        participant.individualParticipants.push(individualParticipant as HydratedParticipant);
      }
    }
  }

  const policyFiltered: HydratedParticipant[] = template
    ? filteredParticipants.map((source) => attributeFilter({ source, template }) as HydratedParticipant)
    : filteredParticipants;

  // UNCONDITIONAL, and deliberately outside the policy branch above (D-PRIV). A presence attester can
  // be somebody who is not in the record at all, so it must not depend on a policy that this very
  // function makes optional — `template` is undefined whenever no policy was supplied, and the public
  // participants route supplies none.
  const participants = stripPresenceAttribution(policyFiltered) as HydratedParticipant[];

  // The map is a second emission of the same people. It was returned raw, so a caller that supplied a
  // privacy policy and spread the whole result — as the public schedule route does — published every
  // attribute the policy denies, while `participants` beside it was correctly filtered.
  const emittedParticipantMap = stripPresenceAttributionFromMap(
    applyParticipantPrivacyToMap({ participantMap, template }),
  );

  return {
    participantMap: params.returnParticipantMap !== false ? plainParticipantMap(emittedParticipantMap) : undefined,
    mappedMatchUps: params.returnMatchUps !== false ? mappedMatchUps : undefined,
    matchUps: params.returnMatchUps !== false ? stripCheckInAttribution(matchUps) : undefined,
    missingParticipantIds: preFilter
      ? getMissingParticipantIds(tournamentRecord.participants ?? [])
      : mapResult.missingParticipantIds,
    participantIdsWithConflicts,
    eventsPublishStatuses,
    derivedEventInfo,
    derivedDrawInfo,
    participants,
    ...SUCCESS,
  };
}

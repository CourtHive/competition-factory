import { getPolicyDefinitions } from '@Query/extensions/getAppliedPolicies';
import { allEventMatchUps } from '@Query/matchUps/getAllEventMatchUps';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { getStageEntries } from './stageGetter';

// constants and types
import { MAIN, PLAY_OFF, QUALIFYING, VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { ErrorType, MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_VOLUNTARY_CONSOLATION } from '@Constants/policyConstants';
import { UNGROUPED, WITHDRAWN } from '@Constants/entryStatusConstants';
import { DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { HydratedMatchUp, HydratedParticipant, HydratedSide } from '@Types/hydrated';
import { PolicyDefinitions } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  DrawDefinition,
  Event,
  MatchUpStatusUnion,
  Participant,
  StageTypeUnion,
  Tournament,
} from '@Types/tournamentTypes';

type GetEligibleVoluntaryConsolationParticipantsArgs = {
  excludedMatchUpStatuses?: MatchUpStatusUnion[];
  policyDefinitions?: PolicyDefinitions;
  includeEventParticipants?: boolean;
  includeQualifyingStage?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  finishingRoundLimit?: number;
  roundNumberLimit?: number;
  matchUpsLimit?: number;
  requirePlay?: boolean;
  requireLoss?: boolean;
  allEntries?: boolean;
  winsLimit?: number;
  event?: Event;
};

export function getEligibleVoluntaryConsolationParticipants({
  excludedMatchUpStatuses = [],
  includeEventParticipants, // boolean - consider event entries rather than draw entries (if event is present)
  includeQualifyingStage,
  finishingRoundLimit,
  policyDefinitions,
  roundNumberLimit,
  tournamentRecord,
  drawDefinition,
  matchUpsLimit,
  requirePlay,
  requireLoss,
  allEntries, // boolean - consider all entries, regardless of whether placed in draw
  winsLimit,
  event,
}: GetEligibleVoluntaryConsolationParticipantsArgs): {
  eligibleParticipants?: Participant[];
  losingParticipantIds?: string[];
  error?: ErrorType;
} {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const stages: StageTypeUnion[] = [MAIN, PLAY_OFF];
  if (includeQualifyingStage) stages.push(QUALIFYING);

  const matchUps = fetchMatchUps({
    includeEventParticipants,
    tournamentRecord,
    drawDefinition,
    stages,
    event,
  });

  const voluntaryConsolationEntries = getStageEntries({
    stage: VOLUNTARY_CONSOLATION,
    drawDefinition,
  });
  const voluntaryConsolationEntryIds = new Set(voluntaryConsolationEntries.map(({ participantId }) => participantId));

  const resolvedPolicy = resolvePolicy({
    excludedMatchUpStatuses,
    includeEventParticipants,
    finishingRoundLimit,
    policyDefinitions,
    roundNumberLimit,
    tournamentRecord,
    drawDefinition,
    matchUpsLimit,
    requirePlay,
    requireLoss,
    allEntries,
    winsLimit,
    event,
  });

  const { participantMatchUps, participantPlayed, losingParticipants, matchUpParticipants, participantWins } =
    buildParticipantMatchUpData({
      excludedMatchUpStatuses: resolvedPolicy.excludedMatchUpStatuses,
      finishingRoundLimit: resolvedPolicy.finishingRoundLimit,
      roundNumberLimit: resolvedPolicy.roundNumberLimit,
      requirePlay: resolvedPolicy.requirePlay,
      matchUps,
    });

  const losingParticipantIds = Object.keys(losingParticipants);

  const consideredParticipants = getConsideredParticipants({
    includeEventParticipants: resolvedPolicy.includeEventParticipants,
    requireLoss: resolvedPolicy.requireLoss,
    requirePlay: resolvedPolicy.requirePlay,
    allEntries: resolvedPolicy.allEntries,
    matchUpParticipants,
    losingParticipants,
    tournamentRecord,
    drawDefinition,
    event,
  });

  const losingParticipantIdSet = new Set(losingParticipantIds);

  const eligibleParticipants = consideredParticipants
    .filter((participant) => {
      return isParticipantEligible({
        voluntaryConsolationEntryIds,
        losingParticipantIdSet,
        participantMatchUps,
        participantPlayed,
        participantWins,
        resolvedPolicy,
        participant,
      });
    })
    .map((participant) => {
      return {
        ...participant,
        individualParticipants: participant.individualParticipantIds?.map((participantId) =>
          tournamentRecord?.participants?.find((individual) => individual.participantId === participantId),
        ),
      };
    });

  return { eligibleParticipants, losingParticipantIds, ...SUCCESS };
}

function isParticipantEligible({
  voluntaryConsolationEntryIds,
  losingParticipantIdSet,
  participantMatchUps,
  participantPlayed,
  participantWins,
  resolvedPolicy,
  participant,
}: {
  voluntaryConsolationEntryIds: Set<string>;
  losingParticipantIdSet: Set<string>;
  participantMatchUps: Record<string, number>;
  participantPlayed: Record<string, number>;
  participantWins: Record<string, number>;
  resolvedPolicy: ReturnType<typeof resolvePolicy>;
  participant: Participant | HydratedParticipant;
}) {
  const pid = participant.participantId;
  const lossOk = resolvedPolicy.requireLoss ? losingParticipantIdSet.has(pid) : true;
  // requirePlay: at least one matchUp actually played; a walkover is not play, nor is a matchUp whose status is excluded
  const playOk = resolvedPolicy.requirePlay ? (participantPlayed[pid] || 0) > 0 : true;
  // A limit of 0 is a real limit (winsLimit 0 means "no wins"); only an unset limit is no limit
  const { winsLimit, matchUpsLimit } = resolvedPolicy;
  const winsOk = isLimit(winsLimit) ? (participantWins[pid] || 0) <= winsLimit : true;
  const matchUpsOk = isLimit(matchUpsLimit) ? (participantMatchUps[pid] || 0) <= matchUpsLimit : true;
  const notSelected = !voluntaryConsolationEntryIds.has(pid);
  return lossOk && playOk && winsOk && matchUpsOk && notSelected;
}

function fetchMatchUps({
  includeEventParticipants,
  tournamentRecord,
  drawDefinition,
  stages,
  event,
}: GetEligibleVoluntaryConsolationParticipantsArgs & { stages: StageTypeUnion[] }) {
  const eventMatchUpFilters = event?.eventType ? { matchUpTypes: [event.eventType] } : undefined;
  const drawMatchUpFilters = drawDefinition?.matchUpType ? { matchUpTypes: [drawDefinition.matchUpType] } : undefined;

  if (includeEventParticipants && event) {
    return (
      allEventMatchUps({
        contextFilters: { stages },
        matchUpFilters: eventMatchUpFilters,
        tournamentRecord,
        inContext: true,
        event,
      })?.matchUps ?? []
    );
  }

  return (
    allDrawMatchUps({
      contextFilters: { stages },
      matchUpFilters: drawMatchUpFilters,
      tournamentRecord,
      inContext: true,
      drawDefinition,
    })?.matchUps ?? []
  );
}

function resolvePolicy({
  excludedMatchUpStatuses,
  includeEventParticipants,
  finishingRoundLimit,
  policyDefinitions,
  roundNumberLimit,
  tournamentRecord,
  drawDefinition,
  matchUpsLimit,
  requirePlay,
  requireLoss,
  allEntries,
  winsLimit,
  event,
}: GetEligibleVoluntaryConsolationParticipantsArgs & { excludedMatchUpStatuses: MatchUpStatusUnion[] }) {
  const resolvedPolicyDefs =
    policyDefinitions ??
    getPolicyDefinitions({
      policyTypes: [POLICY_TYPE_VOLUNTARY_CONSOLATION],
      tournamentRecord,
      drawDefinition,
      event,
    }).policyDefinitions;

  const policy = resolvedPolicyDefs?.[POLICY_TYPE_VOLUNTARY_CONSOLATION];

  const resolvedExcludedMatchUpStatuses =
    (excludedMatchUpStatuses.length && excludedMatchUpStatuses) || (policy?.excludedMatchUpStatuses ?? []);

  return {
    includeEventParticipants: includeEventParticipants ?? policy?.includeEventParticipants,
    finishingRoundLimit: finishingRoundLimit ?? policy?.finishingRoundLimit,
    excludedMatchUpStatuses: resolvedExcludedMatchUpStatuses,
    roundNumberLimit: roundNumberLimit ?? policy?.roundNumberLimit,
    matchUpsLimit: matchUpsLimit ?? policy?.matchUpsLimit,
    requirePlay: requirePlay ?? policy?.requirePlay ?? true,
    requireLoss: requireLoss ?? policy?.requireLoss ?? true,
    allEntries: allEntries ?? policy?.allEntries,
    winsLimit: winsLimit ?? policy?.winsLimit,
  };
}

function buildParticipantMatchUpData({
  excludedMatchUpStatuses,
  finishingRoundLimit,
  roundNumberLimit,
  requirePlay,
  matchUps,
}: {
  excludedMatchUpStatuses: string[];
  finishingRoundLimit?: number;
  roundNumberLimit?: number;
  requirePlay?: boolean;
  matchUps: HydratedMatchUp[];
}) {
  const participantMatchUps: Record<string, number> = {};
  const participantPlayed: Record<string, number> = {};
  const losingParticipants: Record<string, HydratedParticipant> = {};
  const matchUpParticipants: Record<string, HydratedParticipant> = {};
  const participantWins: Record<string, number> = {};

  const excludedSet = new Set<string>(excludedMatchUpStatuses);

  for (const matchUp of matchUps) {
    if (!isMatchUpRelevant({ matchUp, finishingRoundLimit, roundNumberLimit })) continue;

    processMatchUpSides({
      matchUp,
      requirePlay,
      excludedSet,
      participantMatchUps,
      participantPlayed,
      losingParticipants,
      matchUpParticipants,
      participantWins,
    });
  }

  return { participantMatchUps, participantPlayed, losingParticipants, matchUpParticipants, participantWins };
}

function isMatchUpRelevant({
  matchUp,
  finishingRoundLimit,
  roundNumberLimit,
}: {
  matchUp: HydratedMatchUp;
  finishingRoundLimit?: number;
  roundNumberLimit?: number;
}) {
  // Both limits bound the considered rounds to the early part of the draw, from opposite ends. finishingRound counts
  // back from the final (final = 1), so finishingRoundLimit 3 considers the QF and earlier ("doesn't consider past QF");
  // roundNumberLimit 2 considers rounds 1 and 2. Up to 7.42.0 the first comparison was inverted and the second read
  // finishingRound.
  if (matchUp.finishingRound && isLimit(finishingRoundLimit) && matchUp.finishingRound < finishingRoundLimit) {
    return false;
  }
  if (matchUp.roundNumber && isLimit(roundNumberLimit) && matchUp.roundNumber > roundNumberLimit) return false;
  return true;
}

// Every numeric limit here is set when it is a number, 0 included: truthiness tests made 0 mean "no limit"
function isLimit(limit?: number): limit is number {
  return typeof limit === 'number' && !Number.isNaN(limit);
}

function processMatchUpSides({
  matchUp,
  requirePlay,
  excludedSet,
  participantMatchUps,
  participantPlayed,
  losingParticipants,
  matchUpParticipants,
  participantWins,
}: {
  matchUp: HydratedMatchUp;
  requirePlay?: boolean;
  excludedSet: Set<string>;
  participantMatchUps: Record<string, number>;
  participantPlayed: Record<string, number>;
  losingParticipants: Record<string, HydratedParticipant>;
  matchUpParticipants: Record<string, HydratedParticipant>;
  participantWins: Record<string, number>;
}) {
  const status = matchUp.matchUpStatus;
  const counted = !!status && !excludedSet.has(status);
  const played = counted && status !== WALKOVER && status !== DOUBLE_WALKOVER;
  const countPlay = (participantId: string) => {
    if (played) participantPlayed[participantId] = (participantPlayed[participantId] || 0) + 1;
  };

  const losingSide = matchUp.sides?.find(
    ({ sideNumber }) => matchUp.winningSide && sideNumber === 3 - matchUp.winningSide,
  ) as HydratedSide;
  const winningSide = matchUp.sides?.find(
    ({ sideNumber }) => matchUp.winningSide && sideNumber === matchUp.winningSide,
  ) as HydratedSide;

  matchUp.sides?.forEach((side: HydratedSide) => {
    const participant = side?.participant;
    const participantId = participant?.participantId;
    if (participant && participantId) {
      matchUpParticipants[participantId] = participant;
      if (matchUp.matchUpStatus === DOUBLE_WALKOVER && !requirePlay) {
        losingParticipants[participantId] = participant;
        if (!participantMatchUps[participantId]) participantMatchUps[participantId] = 0;
        if (!matchUp.matchUpStatus || !excludedSet.has(matchUp.matchUpStatus)) participantMatchUps[participantId] += 1;
      }
    }
  });

  if (losingSide?.participant) {
    const participantId = losingSide.participant.participantId;
    losingParticipants[participantId] = losingSide.participant;
    if (!participantMatchUps[participantId]) participantMatchUps[participantId] = 0;
    if (counted) participantMatchUps[participantId] += 1;
    countPlay(participantId);
  }

  if (winningSide?.participant) {
    const participantId = winningSide.participant.participantId;
    if (!participantWins[participantId]) participantWins[participantId] = 0;
    participantWins[participantId] += 1;
    if (!participantMatchUps[participantId]) participantMatchUps[participantId] = 0;
    if (counted) participantMatchUps[participantId] += 1;
    countPlay(participantId);
  }
}

function getConsideredParticipants({
  includeEventParticipants,
  matchUpParticipants,
  losingParticipants,
  tournamentRecord,
  drawDefinition,
  requireLoss,
  requirePlay,
  allEntries,
  event,
}: GetEligibleVoluntaryConsolationParticipantsArgs & {
  matchUpParticipants: Record<string, HydratedParticipant>;
  losingParticipants: Record<string, HydratedParticipant>;
}): (Participant | HydratedParticipant)[] {
  const considerEntered = tournamentRecord?.participants && !requirePlay && !requireLoss && allEntries;

  let entriesSource;
  if (includeEventParticipants && event) {
    entriesSource = event.entries;
  } else {
    entriesSource = drawDefinition.entries;
  }

  const excludedStatuses = new Set([WITHDRAWN, UNGROUPED]);
  const enteredParticipantIds = considerEntered
    ? (entriesSource ?? [])
        .filter((entry: any) => !excludedStatuses.has(entry.entryStatus))
        .map(({ participantId }) => participantId)
    : [];

  if (considerEntered) {
    const enteredSet = new Set(enteredParticipantIds);
    return (tournamentRecord?.participants ?? []).filter(({ participantId }) => enteredSet.has(participantId));
  }

  if (requireLoss) {
    return Object.values(losingParticipants);
  }

  return Object.values(matchUpParticipants);
}

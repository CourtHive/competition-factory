import { addStructureParticipation } from '@Query/matchUps/addStructureParticipation';
import { addScheduleItem } from '@Query/matchUps/addScheduleItem';
import { pushGlobalLog } from '@Functions/global/globalLog';

import type { MappedParticipant, ParticipantMap, ScheduleAnalysis } from '@Types/factoryTypes';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';

// constants
import { PAIR, TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/matchUpTypes';

// The participant query builds maps keyed by id before it emits the corresponding arrays.
type IndexedParticipant = Omit<MappedParticipant, 'matchUps' | 'draws' | 'events' | 'opponents'> & {
  opponents: Exclude<MappedParticipant['opponents'], unknown[]>;
  matchUps: Exclude<MappedParticipant['matchUps'], unknown[]>;
  draws: Exclude<MappedParticipant['draws'], unknown[]>;
  events: Exclude<MappedParticipant['events'], unknown[]>;
};
type IndexedParticipants = Record<string, IndexedParticipant>;
// the matchUp types a participant's results are counted under
type CountedType = typeof SINGLES | typeof DOUBLES | typeof TEAM;

type ProcessSidesArgs = Pick<
  HydratedMatchUp,
  | 'finishingPositionRange'
  | 'collectionPosition'
  | 'finishingRound'
  | 'matchUpStatus'
  | 'stageSequence'
  | 'roundPosition'
  | 'collectionId'
  | 'matchUpType'
  | 'roundNumber'
  | 'winningSide'
  | 'matchUpId'
  | 'schedule'
  | 'eventId'
  | 'drawId'
  | 'score'
  | 'stage'
> & {
  scheduleAnalysis?: ScheduleAnalysis;
  withRankingProfile?: boolean;
  withScheduleItems?: boolean;
  withTeamMatchUps?: boolean;
  participantMap: ParticipantMap;
  withOpponents?: boolean;
  withMatchUps?: boolean;
  withEvents?: boolean;
  withDraws?: boolean;
  /** a line of a TEAM matchUp: the dual's id, winner and sides */
  matchUpSides?: HydratedSide[];
  tieWinningSide?: number;
  structureId?: string;
  matchUpTieId?: string;
  sides: HydratedSide[];
};

export function processSides(params: ProcessSidesArgs) {
  const {
    withScheduleItems,
    scheduleAnalysis,
    withTeamMatchUps,
    withOpponents,
    withMatchUps,
    withEvents,
    withDraws,

    finishingPositionRange,
    finishingRound,
    matchUpStatus,
    stageSequence,
    roundNumber,
    structureId,
    score,
    stage,

    withRankingProfile,
    collectionPosition,
    tieWinningSide,
    roundPosition,
    matchUpTieId,
    matchUpSides,
    collectionId,
    matchUpType,
    winningSide,
    matchUpId,
    schedule,
    eventId,
    drawId,
    sides,
  } = params;
  // the participant query aggregates into maps keyed by id, and emits them as arrays afterwards
  const participantMap = params.participantMap as IndexedParticipants;
  const opponents =
    withOpponents &&
    sides?.length === 2 &&
    Object.assign(
      {},
      ...sides
        .map(({ sideNumber }: HydratedSide, i: number) => {
          const opponentParticipantId = sides[1 - i].participantId;
          return (
            sideNumber && {
              [sideNumber]: opponentParticipantId,
            }
          );
        })
        .filter(Boolean),
    );

  for (const side of sides) {
    const { participantId, sideNumber, bye } = side;
    if (bye) continue;

    const participantWon = winningSide === sideNumber;

    const getOpponentInfo = (opponentParticipantId?: string) => {
      // an undecided opponent (the opposite side not yet assigned) is no opponent: it has no info to report
      if (!opponentParticipantId) return [];

      const opponent = participantMap[opponentParticipantId]?.participant;
      const participantType = opponent?.participantType;
      const info = [
        {
          participantId: opponentParticipantId,
          participantType,
        },
      ];

      if (participantType !== TEAM_PARTICIPANT) {
        for (const participantId of opponent?.individualParticipantIds ?? []) {
          const participant = participantMap[participantId]?.participant;
          info.push({
            participantType: participant?.participantType,
            participantId,
          });
        }
      }

      return info;
    };

    const addMatchUp = (participantId: string, opponentParticipantId: string | undefined) => {
      if (withMatchUps) {
        participantMap[participantId].matchUps[matchUpId] = {
          participantWon,
          matchUpType,
          structureId,
          sideNumber,
          matchUpId,
          eventId,
          drawId,
          stage,
        };
        if (withOpponents) {
          const opponentParticipantInfo = getOpponentInfo(opponentParticipantId);
          participantMap[participantId].matchUps[matchUpId].opponentParticipantInfo = opponentParticipantInfo;
        }
        if (collectionId) {
          participantMap[participantId].matchUps[matchUpId].collectionId = collectionId;
        }
      }

      if (withOpponents && opponentParticipantId) {
        participantMap[participantId].opponents[opponentParticipantId] = {
          participantId: opponentParticipantId,
          matchUpId,
          eventId,
          drawId,
        };
      }

      // a matchUp read in context always names its structure, which participation and schedule items are filed under
      if (withRankingProfile && winningSide && structureId) {
        addStructureParticipation({
          finishingPositionRange,
          collectionPosition,
          participantMap,
          participantWon,
          collectionId,
          finishingRound,
          matchUpStatus,
          participantId,
          stageSequence,
          roundNumber,
          structureId,
          matchUpId,
          drawId,
          stage,
        });
      }

      if ((scheduleAnalysis || withScheduleItems) && structureId) {
        addScheduleItem({
          participantMap,
          participantId,
          matchUpStatus,
          roundPosition,
          matchUpType,
          roundNumber,
          structureId,
          matchUpId,
          schedule,
          drawId,
          score,
        });
      }
    };

    const addPartner = ({
      participant,
      partnerParticipantId,
    }: {
      participant: IndexedParticipant;
      partnerParticipantId?: string;
    }) => {
      const addPartnerParticiapntId = (
        element: { partnerParticipantIds?: (string | undefined)[] } | undefined,
        partnerParticipantId: string | undefined,
      ) => {
        if (element) {
          element.partnerParticipantIds ??= [];
          if (!element.partnerParticipantIds.includes(partnerParticipantId))
            element.partnerParticipantIds.push(partnerParticipantId);
        }
      };

      if (withDraws) addPartnerParticiapntId(participant?.draws?.[drawId], partnerParticipantId);
      if (withEvents) {
        addPartnerParticiapntId(participant?.events?.[eventId], partnerParticipantId);
      }
      if (withMatchUps) {
        addPartnerParticiapntId(participant?.matchUps?.[matchUpId], partnerParticipantId);
      }
    };

    if (participantId && participantMap[participantId]) {
      const opponentParticipantId = sideNumber === undefined ? undefined : opponents?.[sideNumber];

      addMatchUp(participantId, opponentParticipantId);

      const isPair = participantMap[participantId]?.participant.participantType === PAIR;
      const individualParticipantIds = participantMap[participantId]?.participant.individualParticipantIds ?? [];

      if (matchUpTieId) {
        processTieMatchUpData({
          individualParticipantIds,
          tieWinningSide,
          withTeamMatchUps,
          participantMap,
          matchUpSides,
          matchUpTieId,
          sideNumber,
          participantId,
          withDraws,
          eventId,
          drawId,
        });
      }

      if (isPair) {
        processPairParticipants({
          individualParticipantIds,
          opponentParticipantId,
          participantMap,
          matchUpSides,
          participantId,
          sideNumber,
          withEvents,
          addMatchUp,
          addPartner,
          eventId,
        });
      }

      if (winningSide) {
        updateWinLossCounters({
          individualParticipantIds,
          participantMap,
          participantWon,
          matchUpStatus,
          participantId,
          matchUpType,
        });
      }
    }
  }
}

function processTieMatchUpData({
  individualParticipantIds,
  tieWinningSide,
  withTeamMatchUps,
  participantMap,
  matchUpSides,
  matchUpTieId,
  sideNumber,
  participantId,
  withDraws,
  eventId,
  drawId,
}: Pick<
  ProcessSidesArgs,
  'tieWinningSide' | 'withTeamMatchUps' | 'matchUpSides' | 'withDraws' | 'eventId' | 'drawId'
> & {
  participantMap: IndexedParticipants;
  individualParticipantIds: string[];
  participantId: string;
  matchUpTieId: string;
  sideNumber?: number;
}) {
  if (withTeamMatchUps) {
    const addTeamMatchUp = (id: string) =>
      (participantMap[id].matchUps[matchUpTieId] = {
        participantWon: tieWinningSide === sideNumber,
        matchUpId: matchUpTieId,
        matchUpType: TEAM,
        sideNumber,
      });
    addTeamMatchUp(participantId);
    // an individual missing from the record has no entry in the participant map to write to
    individualParticipantIds.forEach((id: string) => participantMap[id] && addTeamMatchUp(id));
  }

  if (withDraws && !participantMap[participantId].draws[drawId]) {
    const teamParticipantId = matchUpSides?.find((s) => s.sideNumber === sideNumber)?.participant?.participantId;
    const teamEntryStatus = teamParticipantId
      ? participantMap[teamParticipantId]?.draws?.[drawId]?.entryStatus
      : undefined;

    const addDrawData = (id: string) =>
      (participantMap[id].draws[drawId] = {
        entryStatus: teamEntryStatus,
        eventId,
        drawId,
      });
    addDrawData(participantId);
    individualParticipantIds.forEach((id: string) => participantMap[id] && addDrawData(id));
  }
}

function processPairParticipants({
  individualParticipantIds,
  opponentParticipantId,
  participantMap,
  matchUpSides,
  participantId,
  sideNumber,
  withEvents,
  addMatchUp,
  addPartner,
  eventId,
}: {
  individualParticipantIds: string[];
  opponentParticipantId?: string;
  participantMap: IndexedParticipants;
  matchUpSides?: HydratedSide[];
  participantId: string;
  sideNumber?: number;
  withEvents?: boolean;
  addMatchUp: (id: string, opponentId?: string) => void;
  addPartner: (args: { participant: IndexedParticipant; partnerParticipantId?: string }) => void;
  eventId: string;
}) {
  individualParticipantIds.forEach((id) => participantMap[id] && addMatchUp(id, opponentParticipantId));

  // a pair playing a TEAM line is in its team's event: its players take the team's entry, keeping the partners they
  // have played with in it, before this line's partner is added
  if (withEvents && matchUpSides) {
    const teamParticipantId = matchUpSides.find((s) => s.sideNumber === sideNumber)?.participant?.participantId;
    if (teamParticipantId) {
      const teamEntry = participantMap[teamParticipantId]?.events[eventId];

      if (teamEntry) {
        participantMap[participantId].events[eventId] = { ...teamEntry };
        individualParticipantIds.forEach((individualParticipantId) => {
          const events = participantMap[individualParticipantId]?.events;
          if (!events) return;
          const partnerParticipantIds = events[eventId]?.partnerParticipantIds;
          events[eventId] = { ...teamEntry, ...(partnerParticipantIds && { partnerParticipantIds }) };
        });
      } else {
        pushGlobalLog({ method: 'processSides', issue: 'missing teamEntry', eventId, teamParticipantId });
      }
    }
  }

  individualParticipantIds.forEach((id, i) => {
    // a pair with fewer than two individuals has no partner to record
    const partnerParticipantId = individualParticipantIds[1 - i];
    const participant = participantMap[id];
    if (participant && partnerParticipantId) addPartner({ participant, partnerParticipantId });
  });
}

function updateWinLossCounters({
  individualParticipantIds,
  participantMap,
  participantWon,
  matchUpStatus,
  participantId,
  matchUpType,
}: Pick<ProcessSidesArgs, 'matchUpStatus' | 'matchUpType'> & {
  participantMap: IndexedParticipants;
  individualParticipantIds: string[];
  participantWon: boolean;
  participantId: string;
}) {
  const processParticipantId = (id: string) => {
    // an individual missing from the record has no counters to record its result on
    const counters = participantMap[id]?.counters;
    if (!counters) return;
    // matchUpType comes from the record: only a type the counters hold is counted, never an inherited key such as
    // "__proto__" or "constructor", whose counts would land on Object.prototype or the Object built-in
    const typeCounters =
      matchUpType !== undefined && Object.hasOwn(counters, matchUpType)
        ? counters[matchUpType as CountedType]
        : undefined;
    if (participantWon) {
      if (typeCounters) typeCounters.wins += 1;
      counters.wins += 1;
      if (matchUpStatus === WALKOVER) {
        if (typeCounters) typeCounters.walkoverWins += 1;
        counters.walkoverWins += 1;
      }
      if (matchUpStatus === DEFAULTED) {
        if (typeCounters) typeCounters.defaultWins += 1;
        counters.defaultWins += 1;
      }
    } else {
      if (typeCounters) typeCounters.losses += 1;
      counters.losses += 1;
      if (matchUpStatus === WALKOVER) {
        if (typeCounters) typeCounters.walkovers += 1;
        counters.walkovers += 1;
      }
      if (matchUpStatus === DEFAULTED) {
        if (typeCounters) typeCounters.defaults += 1;
        counters.defaults += 1;
      }
    }
  };
  processParticipantId(participantId);
  individualParticipantIds.forEach(processParticipantId);
}

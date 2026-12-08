import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';

// types
import type { MatchUpFinishingPositionRange, MatchUpStatusUnion, StageTypeUnion } from '@Types/tournamentTypes';
import type { HydratedParticipant } from '@Types/hydrated';
import type { ParticipantMap } from '@Types/factoryTypes';

type DrawParticipation = NonNullable<
  NonNullable<HydratedParticipant['draws']>[number]['structureParticipation']
>[number];
// While the participant query aggregates, participation is keyed by structureId (it is returned as a list), and an
// entry holds the stage and stageSequence its matchUps carry, which a matchUp may be without.
type ParticipationLedger = Record<
  string,
  Omit<DrawParticipation, 'rankingStage' | 'stageSequence'> &
    Partial<Pick<DrawParticipation, 'rankingStage' | 'stageSequence'>>
>;

export function addStructureParticipation({
  finishingPositionRange: matchUpFinishingPositionRanges = { winner: [], loser: [] },
  collectionPosition,
  participantMap,
  finishingRound,
  participantWon,
  collectionId,
  matchUpStatus,
  participantId,
  stageSequence,
  roundNumber,
  structureId,
  matchUpId,
  drawId,
  stage,
}: {
  finishingPositionRange?: MatchUpFinishingPositionRange;
  matchUpStatus?: MatchUpStatusUnion;
  participantMap: ParticipantMap;
  collectionPosition?: number;
  participantWon: boolean;
  collectionId?: string;
  stageSequence?: number;
  finishingRound?: number;
  stage?: StageTypeUnion;
  participantId: string;
  roundNumber?: number;
  structureId: string;
  matchUpId: string;
  drawId: string;
}) {
  const participantAggregator = participantMap[participantId];
  const diff = (range: number[]) => Math.abs(range[0] - range[1]);

  const participationLedger = participantAggregator.structureParticipation as ParticipationLedger;

  if (!participationLedger[structureId]) {
    participationLedger[structureId] = {
      rankingStage: stage,
      walkoverWinCount: 0,
      defaultWinCount: 0,
      stageSequence,
      winCount: 0,
      structureId,
      drawId,
    };
  }

  const structureParticipation = participationLedger[structureId];

  const { winner, loser } = matchUpFinishingPositionRanges;
  // an empty range carries no position: it is not recorded, so it cannot block a later range
  const range = participantWon ? winner : loser;
  const finishingPositionRange = range?.length ? range : undefined;
  if (participantWon) {
    structureParticipation.winCount += 1;
    if (matchUpStatus === WALKOVER) {
      structureParticipation.walkoverWinCount += 1;
    }
    if (matchUpStatus === DEFAULTED) {
      structureParticipation.defaultWinCount += 1;
    }
  }

  if (
    finishingPositionRange &&
    (!structureParticipation.finishingPositionRange ||
      diff(finishingPositionRange) < diff(structureParticipation.finishingPositionRange))
  ) {
    structureParticipation.finishingPositionRange = finishingPositionRange;
  }

  if (finishingRound) {
    if (!structureParticipation.finishingRound || finishingRound < structureParticipation.finishingRound) {
      structureParticipation.finishingMatchUpId = matchUpId;
      structureParticipation.finishingRound = finishingRound;
      structureParticipation.roundNumber = roundNumber;
    }
    if (finishingRound === 1) {
      // participant won the structure
      structureParticipation.participantWon = participantWon;
    }
  }

  if (collectionPosition) {
    structureParticipation.lineParticipation ??= [];
    structureParticipation.lineParticipation.push({
      collectionPosition,
      collectionId,
      won: participantWon,
    });
  }
}

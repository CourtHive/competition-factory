import { replaceTieMatchUpParticipantId } from '@Mutate/matchUps/lineUps/replaceTieMatchUpParticipant';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getParticipantId } from '@Functions/global/extractors';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';

// constants and types
import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import {
  INVALID_MATCHUP,
  INVALID_PARTICIPANT_ID,
  MATCHUP_NOT_FOUND,
  MISSING_DRAW_DEFINITION,
  MISSING_MATCHUP_ID,
  MISSING_PARTICIPANT_ID,
} from '@Constants/errorConditionConstants';

export type SubstituteParticipantArgs = {
  substituteParticipantId: string;
  existingParticipantId: string;
  drawDefinition: DrawDefinition;
  tournamentRecord: Tournament;
  /** the side the existing participant is on; found from the matchUp when omitted */
  sideNumber?: number;
  matchUpId: string;
  event: Event;
};

export function substituteParticipant({
  substituteParticipantId,
  existingParticipantId,
  tournamentRecord,
  drawDefinition,
  sideNumber,
  matchUpId,
  event,
}: SubstituteParticipantArgs) {
  const stack = 'substituteParticipant';

  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!matchUpId) return { error: MISSING_MATCHUP_ID };
  if (!existingParticipantId || !substituteParticipantId)
    return decorateResult({ result: { error: MISSING_PARTICIPANT_ID }, stack });

  const { matchUp } = findDrawMatchUp({
    drawDefinition,
    matchUpId,
    event,
  });

  if (!matchUp) return { error: MATCHUP_NOT_FOUND };
  if (!matchUp.collectionId) return decorateResult({ result: { error: INVALID_MATCHUP }, stack });

  const matchUpsMap = getMatchUpsMap({ drawDefinition });

  const { matchUps: inContextDrawMatchUps } = getAllDrawMatchUps({
    tournamentParticipants: tournamentRecord?.participants,
    inContext: true,
    drawDefinition,
    matchUpsMap,
  });

  const inContextMatchUp = inContextDrawMatchUps?.find((drawMatchUp) => drawMatchUp.matchUpId === matchUpId);

  const inContextDualMatchUp = inContextDrawMatchUps?.find(
    (drawMatchUp) => drawMatchUp.matchUpId === inContextMatchUp?.matchUpTieId,
  );

  // ensure that existingParticipantId and substituteParticipantId are on the same team
  const relevantSide = inContextDualMatchUp?.sides?.find((side: any) =>
    side.participant.individualParticipants.some(
      ({ participantId }: { participantId: string }) => participantId === existingParticipantId,
    ),
  );

  if (!relevantSide || (sideNumber && relevantSide.sideNumber !== sideNumber)) return { error: INVALID_PARTICIPANT_ID };

  // if no sideNumber is provided, segregate available by sideNumber and specify sideNumber
  const availableParticipantIds = relevantSide.participant?.individualParticipants
    ?.map(getParticipantId)
    .filter((participantId) => participantId !== existingParticipantId);

  if (!availableParticipantIds?.includes(substituteParticipantId))
    return decorateResult({ result: { error: INVALID_PARTICIPANT_ID }, stack });

  return replaceTieMatchUpParticipantId({
    newParticipantId: substituteParticipantId,
    tieMatchUpId: matchUpId,
    existingParticipantId,
    substitution: true,
    tournamentRecord,
    drawDefinition,
    event,
  });
}

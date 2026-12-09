import { resolveScaleValueNumber, hasScaleValueNumber } from './resolveScaleValue';
import { getDetailsWTN } from './getDetailsWTN';

// constants and types
import type { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import type { EventTypeUnion } from '@Types/tournamentTypes';
import { WTN } from '@Constants/ratingConstants';

type GetAvgWTNArgs = {
  matchUps: HydratedMatchUp[];
  eventType?: EventTypeUnion;
  eventId?: string;
  drawId: string;
};
export function getAvgWTN({ eventType, matchUps, eventId, drawId }: GetAvgWTNArgs) {
  const matchUpFormatCounts: Record<string, number> = {};

  const countMatchUpFormat = (params: HydratedMatchUp) => {
    const matchUpFormat = params?.matchUpFormat;
    if (!matchUpFormat) return;
    if (!matchUpFormatCounts[matchUpFormat]) matchUpFormatCounts[matchUpFormat] = 0;
    matchUpFormatCounts[matchUpFormat] += 1;
  };
  const mappedParticipants = matchUps
    .filter((matchUp) => (eventId ? matchUp.eventId === eventId : matchUp.drawId === drawId))
    .reduce<Record<string, HydratedParticipant>>((participants, matchUp) => {
      countMatchUpFormat(matchUp);
      (matchUp.sides ?? [])
        .flatMap((side: any) => (side?.participant?.individualParticipants || [side?.participant]).filter(Boolean))
        .forEach((participant: HydratedParticipant) => (participants[participant.participantId] = participant));
      return participants;
    }, {});
  const eventParticipants = Object.values(mappedParticipants);
  // `getDetailsWTN` returns the value exactly as stored, which for ingested
  // records is a STRING. Accumulating those with `+=` concatenates instead of
  // adding ('0' + '4.13' + '5.20' -> '04.135.20'), so avgWTN came out NaN for
  // any field of two or more rated players — and that NaN reaches published
  // structure reports via structureReport.ts. Normalize once, here.
  const wtnRatings = eventParticipants
    .map((participant) => getDetailsWTN({ participant, eventType }))
    .filter(({ wtnRating }) => hasScaleValueNumber(wtnRating, { scaleName: WTN }));

  // a draw with no placed participants has nobody without a rating
  const pctNoRating = eventParticipants.length
    ? ((eventParticipants.length - wtnRatings.length) / eventParticipants.length) * 100
    : 0;

  const wtnTotals = wtnRatings.reduce(
    (totals, wtnDetails) => {
      const { wtnRating, confidence } = wtnDetails;
      totals.totalWTN += resolveScaleValueNumber(wtnRating, { scaleName: WTN }) ?? 0;
      totals.totalConfidence += resolveScaleValueNumber(confidence) ?? 0;
      return totals;
    },
    { totalWTN: 0, totalConfidence: 0 },
  );
  const avgWTN = wtnRatings?.length ? wtnTotals.totalWTN / wtnRatings.length : 0;
  const avgConfidence = wtnRatings?.length ? wtnTotals.totalConfidence / wtnRatings.length : 0;

  const counts: number[] = Object.values(matchUpFormatCounts);
  const matchUpsCount = counts.reduce((p: number, c) => {
    return p + (c || 0);
  }, 0);

  return {
    matchUpFormatCounts,
    matchUpsCount,
    avgConfidence,
    pctNoRating,
    avgWTN,
  };
}

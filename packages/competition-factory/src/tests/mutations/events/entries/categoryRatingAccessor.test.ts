import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_PARTICIPANT_IDS } from '@Constants/errorConditionConstants';
import { PSA, WTN } from '@Constants/ratingConstants';
import { RATING } from '@Constants/scaleConstants';
import { SINGLES } from '@Constants/matchUpTypes';

/**
 * A category that bounds a rating reads the participant's rating as a number. An object scale value is read through
 * the rating type's accessor (`wtnRating` for WTN), so `{ wtnRating: 8 }` is judged exactly as `8` is; a scale value
 * from which no number can be read is no rating, and a bounded category refuses it.
 */
function enterWithRating({
  scaleValue,
  ratingType = WTN,
  category = { ratingMin: 9, ratingMax: 12 },
}: {
  scaleValue?: unknown;
  ratingType?: string;
  category?: { ratingMin?: number; ratingMax?: number };
}) {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 1 },
    startDate: '2024-08-01',
    setState: true,
  });
  const participantId = tournamentEngine.getParticipants().participants[0].participantId;

  if (scaleValue !== undefined) {
    const result = tournamentEngine.setParticipantScaleItem({
      scaleItem: { scaleType: RATING, scaleName: ratingType, scaleValue, eventType: SINGLES, scaleDate: '2024-07-01' },
      participantId,
    });
    expect(result.success).toEqual(true);
  }

  const {
    event: { eventId },
  } = tournamentEngine.addEvent({
    event: { eventName: 'Rated', eventType: SINGLES, category: { categoryName: 'Rated', ratingType, ...category } },
  });

  const result = tournamentEngine.addEventEntries({ participantIds: [participantId], enforceCategory: true, eventId });
  const entered = tournamentEngine
    .getEvent({ eventId })
    .event.entries?.some((entry: any) => entry.participantId === participantId);
  return { result, entered, reason: result.context?.categoryRejections?.[0]?.rejectionReasons?.[0] };
}

describe('a bounded category reads a rating through the rating type accessor', () => {
  it('refuses a numeric rating below the minimum', () => {
    const { result, entered, reason } = enterWithRating({ scaleValue: 8 });
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(reason.details.ratingValue).toEqual(8);
    expect(entered).toEqual(false);
  });

  it('refuses an object rating below the minimum, as it refuses the same number', () => {
    const { result, entered, reason } = enterWithRating({ scaleValue: { wtnRating: 8, confidence: 90 } });
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(reason.reason).toContain('below minimum');
    expect(reason.details.ratingValue).toEqual(8);
    expect(entered).toEqual(false);
  });

  it('refuses an object rating above the maximum', () => {
    const { result, reason } = enterWithRating({ scaleValue: { wtnRating: 14 } });
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(reason.details.ratingValue).toEqual(14);
  });

  it('accepts an object rating within the bounds', () => {
    const { result, entered } = enterWithRating({ scaleValue: { wtnRating: 10, confidence: 90 } });
    expect(result.success).toEqual(true);
    expect(entered).toEqual(true);
  });

  it('refuses an object from which no rating can be read', () => {
    const { result, entered, reason } = enterWithRating({ scaleValue: { wtnRating: '' } });
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(reason.indeterminate).toEqual(true);
    expect(entered).toEqual(false);
  });

  it('refuses a participant with no rating', () => {
    const { result, entered, reason } = enterWithRating({});
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(reason.reason).toContain('Missing WTN rating');
    expect(entered).toEqual(false);
  });

  it('reads a rating of zero as a rating, not as none', () => {
    const { result, entered } = enterWithRating({ scaleValue: 0, ratingType: PSA, category: { ratingMax: 100 } });
    expect(result.success).toEqual(true);
    expect(entered).toEqual(true);
  });
});

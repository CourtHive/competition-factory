import type { HydratedMatchUp } from '@Types/hydrated';

// this was used to float matchUps with checked in participants to the top of the sorted matchUps
export function getFloatValue(matchUp?: Pick<HydratedMatchUp, 'allParticipantsCheckedIn' | 'checkedInParticipantIds'>) {
  const allParticipantsCheckedIn = matchUp?.allParticipantsCheckedIn && 100;
  const checkedInParticipantsCount = (matchUp?.checkedInParticipantIds?.length || 0) * 10;

  // floatValue ensures that allParticipantsCheckedIn always floats to top as millisecond
  // differences are not always enough to differentiate
  // without the flag the sum is not a number, as it always has been
  return checkedInParticipantsCount + Number(allParticipantsCheckedIn);
}

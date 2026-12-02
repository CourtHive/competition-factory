import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { MISSING_TOURNAMENT_RECORD, type ErrorType } from '@Constants/errorConditionConstants';
import { RegistrationProfile, Tournament } from '@Types/tournamentTypes';

export function getRegistrationProfile(params?: { tournamentRecord: Tournament }): {
  registrationProfile?: RegistrationProfile;
  error?: ErrorType;
} {
  if (!params?.tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const { tournamentRecord } = params;
  const registrationProfile = tournamentRecord.registrationProfile
    ? makeDeepCopy(tournamentRecord.registrationProfile)
    : undefined;

  return { registrationProfile };
}

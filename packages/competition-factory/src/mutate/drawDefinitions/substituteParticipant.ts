import {
  substituteParticipant as participantSubstitution,
  type SubstituteParticipantArgs,
} from './positionGovernor/substituteParticipant';

export function substituteParticipant(params: SubstituteParticipantArgs) {
  return participantSubstitution(params);
}

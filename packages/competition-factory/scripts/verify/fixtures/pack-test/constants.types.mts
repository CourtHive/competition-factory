import { matchUpStatusConstants, homeParticipantConstants } from 'competition-factory/constants';
import type { HomeParticipantBasis } from 'competition-factory/constants';

const completed: 'COMPLETED' = matchUpStatusConstants.COMPLETED;
const basis: HomeParticipantBasis = homeParticipantConstants.EXPLICIT;
export const read = [completed, basis] as const;

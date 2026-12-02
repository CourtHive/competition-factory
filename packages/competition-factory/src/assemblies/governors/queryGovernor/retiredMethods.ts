import { retiredQueryRoutes } from '../retiredAdministrationRoutes';
import { retiredParticipantQueries } from '../participantGovernor/retiredMethods';
import { retiredMatchUpQueries } from '../matchUpGovernor/retiredMethods';
import { retiredEntryQueries } from '../entriesGovernor/retiredMethods';
import { retiredEventQueries } from '../eventGovernor/retiredMethods';

export const retiredQueryMethods = [
  ...retiredQueryRoutes.methods,
  ...retiredMatchUpQueries,
  ...retiredParticipantQueries,
  ...retiredEntryQueries,
  ...retiredEventQueries,
] as const;

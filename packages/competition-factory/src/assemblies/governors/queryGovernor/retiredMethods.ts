import { retiredQueryRoutes } from '../retiredAdministrationRoutes';
import { retiredParticipantQueries } from '../participantGovernor/retiredMethods';
import { retiredMatchUpQueries } from '../matchUpGovernor/retiredMethods';
import { retiredEntryQueries } from '../entriesGovernor/retiredMethods';
import { retiredEventQueries } from '../eventGovernor/retiredMethods';
import { retiredPublishingQueries } from '../publishingGovernor/retiredMethods';
import { retiredDrawTypePredicates } from '../drawsGovernor/retiredMethods';

export const retiredQueryMethods = [
  ...retiredQueryRoutes.methods,
  ...retiredMatchUpQueries,
  ...retiredParticipantQueries,
  ...retiredEntryQueries,
  ...retiredEventQueries,
  ...retiredPublishingQueries,
  ...retiredDrawTypePredicates,
] as const;

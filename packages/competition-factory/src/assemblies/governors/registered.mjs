import {
  retiredLadderRoutes,
  retiredScheduleRoutes,
  retiredTieFormatRoutes,
  retiredTournamentRoutes,
  retiredVenueRoutes,
} from './retiredAdministrationRoutes.ts';
import { retiredOfficiatingRoutes, retiredSanctioningRoutes } from './retiredSpecialistRoutes.ts';
import { retiredAvailabilityMethods } from './availabilityGovernor/retiredMethods.ts';
import { participantRetirements } from './participantGovernor/retiredMethods.ts';
import { scoreRetirements } from './scoreGovernor/retiredMethods.ts';
import { publishingRetirements } from './publishingGovernor/retiredMethods.ts';
import { drawRetirements } from './drawsGovernor/retiredMethods.ts';
import { matchUpRetirements } from './matchUpGovernor/retiredMethods.ts';
import { retiredQueryMethods } from './queryGovernor/retiredMethods.ts';
import { entryRetirements } from './entriesGovernor/retiredMethods.ts';
import { eventRetirements } from './eventGovernor/retiredMethods.ts';
import { registerBuiltinPreviewMethods } from '../../forge/previewMethods.ts';
import * as namespaces from './namespaces.ts';

// Keep this boundary in native ESM so consumer bundlers receive its purity annotations.
// An unused governor needs no registration. A used governor must register its raw functions.
export const competitionGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.competitionGovernor);
export const drawsGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.drawsGovernor, drawRetirements);
export const entriesGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.entriesGovernor,
  entryRetirements,
);
export const eventGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.eventGovernor, eventRetirements);
export const generationGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.generationGovernor);
export const ladderGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.ladderGovernor,
  retiredLadderRoutes,
);
export const matchUpGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.matchUpGovernor,
  matchUpRetirements,
);
export const mocksGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.mocksGovernor);
export const participantGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.participantGovernor,
  participantRetirements,
);
export const policyGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.policyGovernor);
export const publishingGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.publishingGovernor,
  publishingRetirements,
);
export const queryGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.queryGovernor,
  retiredQueryMethods,
);
export const rankingGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.rankingGovernor);
export const reportGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.reportGovernor);
export const sanctioningGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.sanctioningGovernor,
  retiredSanctioningRoutes,
);
export const scheduleGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.scheduleGovernor,
  retiredScheduleRoutes,
);
export const seasonGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.seasonGovernor);
export const scoreGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.scoreGovernor, scoreRetirements);
export const simulationGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.simulationGovernor);
export const tieFormatGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.tieFormatGovernor,
  retiredTieFormatRoutes,
);
export const tournamentGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.tournamentGovernor,
  retiredTournamentRoutes,
);
export const availabilityGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.availabilityGovernor,
  retiredAvailabilityMethods,
);
export const officiatingGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.officiatingGovernor,
  retiredOfficiatingRoutes,
);
export const practiceGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(namespaces.practiceGovernor);
export const venueGovernor = /* @__PURE__ */ registerBuiltinPreviewMethods(
  namespaces.venueGovernor,
  retiredVenueRoutes,
);

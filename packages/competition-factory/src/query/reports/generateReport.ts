import { wrapParticipantExperienceReport } from './wrappers/wrapParticipantExperienceReport';
import { wrapCallTimingVarianceReport } from './wrappers/wrapCallTimingVarianceReport';
import { wrapParticipantResultsReport } from './wrappers/wrapParticipantResultsReport';
import { wrapSeedingPerformanceReport } from './wrappers/wrapSeedingPerformanceReport';
import { wrapCompetitivenessReport } from './wrappers/wrapCompetitivenessReport';
import { wrapMatchUpStatusReport } from './wrappers/wrapMatchUpStatusReport';
import { wrapMatchResultsReport } from './wrappers/wrapMatchResultsReport';
import { wrapRecoveryTimeReport } from './wrappers/wrapRecoveryTimeReport';
import { wrapEntryStatusReport } from './wrappers/wrapEntryStatusReport';
import { wrapParticipantStats } from './wrappers/wrapParticipantStats';
import { wrapStructureReport } from './wrappers/wrapStructureReport';
import { wrapVenuesReport } from './wrappers/wrapVenuesReport';

// constants and types
import { ErrorType, INVALID_VALUES, MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { ReportParameters, ReportResult } from '@Types/reportTypes';
import { Tournament } from '@Types/tournamentTypes';

// constants
import {
  CALL_TIMING_VARIANCE_REPORT,
  COMPETITIVENESS_REPORT,
  PARTICIPANT_EXPERIENCE_REPORT,
  PARTICIPANT_RECOVERY_REPORT,
  ENTRY_STATUS_REPORT,
  MATCH_RESULTS_REPORT,
  MATCHUP_STATUS_REPORT,
  PARTICIPANT_RESULTS_REPORT,
  PARTICIPANT_STATS_REPORT,
  SEEDING_PERFORMANCE_REPORT,
  STRUCTURE_REPORT,
  VENUE_UTILIZATION_REPORT,
} from '@Constants/reportConstants';

type GenerateReportArgs = {
  tournamentRecord: Tournament;
  reportId: string;
  parameters?: ReportParameters;
};

type WrapperArgs = { tournamentRecord: Tournament; parameters?: ReportParameters };

const wrapperMap: Record<string, (args: WrapperArgs) => ReportResult | { error: ErrorType | string }> = {
  [ENTRY_STATUS_REPORT]: wrapEntryStatusReport,
  [STRUCTURE_REPORT]: wrapStructureReport,
  [MATCH_RESULTS_REPORT]: wrapMatchResultsReport,
  [MATCHUP_STATUS_REPORT]: wrapMatchUpStatusReport,
  [COMPETITIVENESS_REPORT]: wrapCompetitivenessReport,
  [PARTICIPANT_RESULTS_REPORT]: wrapParticipantResultsReport,
  [SEEDING_PERFORMANCE_REPORT]: wrapSeedingPerformanceReport,
  [PARTICIPANT_STATS_REPORT]: wrapParticipantStats,
  [VENUE_UTILIZATION_REPORT]: wrapVenuesReport,
  [CALL_TIMING_VARIANCE_REPORT]: wrapCallTimingVarianceReport,
  [PARTICIPANT_RECOVERY_REPORT]: wrapRecoveryTimeReport,
  [PARTICIPANT_EXPERIENCE_REPORT]: wrapParticipantExperienceReport,
};

export function generateReport({
  tournamentRecord,
  reportId,
  parameters,
}: GenerateReportArgs): ReportResult | { error: ErrorType | string; context?: { reportId: string } } {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const wrapper = wrapperMap[reportId];
  if (!wrapper) return { error: INVALID_VALUES, context: { reportId } };

  return wrapper({ tournamentRecord, parameters });
}

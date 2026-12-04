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
import { ReportContext, ReportParameters, ReportResult, ReportWrapperArgs } from '@Types/reportTypes';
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
  /** from `buildReportContext`, built from this tournament since its last mutation */
  context?: ReportContext;
};

type GenerateReportRefusal = {
  error: ErrorType | string;
  context?: { reportId?: string; tournamentId?: string; contextTournamentId?: string };
};

const wrapperMap: Record<string, (args: ReportWrapperArgs) => ReportResult | { error: ErrorType | string }> = {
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

/**
 * Generates one report. A `context` from `buildReportContext` lets several reports share its participantMap, hydrated
 * matchUps and venues instead of each building its own; the report is the same with or without it. A context reflects
 * the record when it was built, so build a new one after any mutation; one built from another tournament is refused.
 */
export function generateReport({
  tournamentRecord,
  reportId,
  parameters,
  context,
}: GenerateReportArgs): ReportResult | GenerateReportRefusal {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const wrapper = wrapperMap[reportId];
  if (!wrapper) return { error: INVALID_VALUES, context: { reportId } };

  if (context != null) {
    const refusal = contextRefusal(tournamentRecord, context);
    if (refusal) return refusal;
  }

  return wrapper({ tournamentRecord, parameters, context: context ?? undefined });
}

// a context must be a report context of the tournament being reported on
function contextRefusal(tournamentRecord: Tournament, context: unknown): GenerateReportRefusal | undefined {
  const candidate = (typeof context === 'object' ? context : undefined) as Partial<ReportContext> | undefined;
  const contextTournamentId = candidate?.tournamentRecord?.tournamentId;
  const { tournamentId } = tournamentRecord;
  const malformed =
    (candidate?.matchUps != null && !Array.isArray(candidate.matchUps)) ||
    (candidate?.participantMap != null && typeof candidate.participantMap !== 'object');
  if (contextTournamentId === tournamentId && !malformed) return undefined;
  return { error: INVALID_VALUES, context: { tournamentId, contextTournamentId } };
}

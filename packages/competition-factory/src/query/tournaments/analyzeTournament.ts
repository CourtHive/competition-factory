import { FORMAT_VERDICT, FormatReportEntry, getMatchUpFormatReport } from '@Query/tournaments/getMatchUpFormatReport';
import { getExtensionAnomalies, type ExtensionAnomaly } from '@Query/tournaments/getExtensionAnomalies';
import { getParticipants } from '@Query/participants/getParticipants';
import { analyzeDraws } from '@Query/tournaments/analyzeDraws';
import { checkIsDual } from '@Query/tournaments/checkIsDual';

// constants
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import type { Tournament } from '@Types/tournamentTypes';

/** what analyzeTournament reports; the optional lists are present only when they hold something */
export type TournamentAnalysis = {
  isDual: boolean;
  drawsAnalysis: ReturnType<typeof analyzeDraws>['drawsAnalysis'];
  missingParticipantIds?: string[];
  extensionAnomalies?: ExtensionAnomaly[];
  matchUpFormatIssues?: FormatReportEntry[];
};

type AnalyzeTournamentArgs = {
  tournamentRecord?: Tournament;
};
export function analyzeTournament({ tournamentRecord }: AnalyzeTournamentArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const { drawsAnalysis } = analyzeDraws({ tournamentRecord });

  const analysis: TournamentAnalysis = {
    isDual: checkIsDual(tournamentRecord),
    drawsAnalysis,
  };

  const participantResult = getParticipants({ tournamentRecord });
  if (participantResult.missingParticipantIds?.length) {
    analysis.missingParticipantIds = participantResult.missingParticipantIds;
  }

  // Extensions after the first of a given name are unreachable — every reader resolves with
  // `.find()`. Only present when there is something to report, matching `missingParticipantIds`.
  const extensionAnomalies = getExtensionAnomalies({ tournamentRecord });
  if (extensionAnomalies.length) {
    analysis.extensionAnomalies = extensionAnomalies;
  }

  // stored matchUpFormat codes that are MALFORMED or REFUSED_FOR_NEW_USE; the full list, VALID codes included, is
  // `getMatchUpFormatReport`. Only present when there is something to report, matching `extensionAnomalies`.
  const formatReport = getMatchUpFormatReport({ tournamentRecord });
  const matchUpFormatIssues = 'entries' in formatReport ? formatReport.entries.filter(isFormatIssue) : [];
  if (matchUpFormatIssues.length) {
    analysis.matchUpFormatIssues = matchUpFormatIssues;
  }

  return { ...SUCCESS, analysis };
}

function isFormatIssue(entry: FormatReportEntry): boolean {
  return entry.verdict !== FORMAT_VERDICT.VALID;
}

import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { getParticipants } from '@Query/participants/getParticipants';

// constants and types
import { MISSING_TOURNAMENT_RECORD, type ErrorType } from '@Constants/errorConditionConstants';
import { Tournament } from '@Types/tournamentTypes';
import { ReportContext } from '@Types/reportTypes';

type BuildReportContextArgs = {
  tournamentRecord: Tournament;
};

export function buildReportContext({ tournamentRecord }: BuildReportContextArgs): ReportContext | { error: ErrorType } {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const { participantMap } = getParticipants({
    withScaleValues: true,
    withSeeding: true,
    withEvents: true,
    withDraws: true,
    tournamentRecord,
  });

  const { matchUps } = allTournamentMatchUps({ tournamentRecord });

  return {
    venues: tournamentRecord.venues ?? [],
    participantMap: participantMap ?? {},
    matchUps: matchUps ?? [],
    tournamentRecord,
  };
}

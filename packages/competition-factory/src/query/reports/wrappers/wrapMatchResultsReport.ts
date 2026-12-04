import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { nowIso } from '@Tools/clock';

// constants and types
import { ErrorType, MISSING_MATCHUPS } from '@Constants/errorConditionConstants';
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { MATCH_RESULTS_REPORT } from '@Constants/reportConstants';
import { ReportContext, ReportResult } from '@Types/reportTypes';
import { Tournament } from '@Types/tournamentTypes';
import { HydratedMatchUp } from '@Types/hydrated';

export function wrapMatchResultsReport({
  tournamentRecord,
  context,
}: {
  tournamentRecord: Tournament;
  context?: ReportContext;
}): ReportResult | { error: ErrorType } {
  const matchUps = context?.matchUps ?? allTournamentMatchUps({ tournamentRecord }).matchUps;
  if (!matchUps) return { error: MISSING_MATCHUPS };

  const completedMatchUps = matchUps.filter((m: any) => completedMatchUpStatuses.includes(m.matchUpStatus));

  const columns = [
    { key: 'roundName', title: 'Round', type: 'string' as const },
    { key: 'side1', title: 'Side 1', type: 'string' as const },
    { key: 'side2', title: 'Side 2', type: 'string' as const },
    { key: 'score', title: 'Score', type: 'string' as const },
    { key: 'matchUpStatus', title: 'Status', type: 'string' as const },
    { key: 'winnerName', title: 'Winner', type: 'string' as const },
  ];

  const rows = completedMatchUps
    .toSorted((a, b) => (a.roundNumber ?? 0) - (b.roundNumber ?? 0) || (a.roundPosition ?? 0) - (b.roundPosition ?? 0))
    .map((m) => {
      const side1Name = m.sides?.[0]?.participant?.participantName ?? '';
      const side2Name = m.sides?.[1]?.participant?.participantName ?? '';
      const winnerSide = m.winningSide ? m.sides?.[m.winningSide - 1] : undefined;
      const scoreString = m.score?.scoreStringSide1 ?? '';

      return {
        // Location ids (not displayed) so a consumer can navigate from a row to
        // the matchUp in its draw, as Call Timing Variance already does.
        structureId: m.structureId,
        matchUpId: m.matchUpId,
        eventId: m.eventId,
        drawId: m.drawId,
        ...sideIds(m),
        winningParticipantId: winnerSide?.participantId ?? winnerSide?.participant?.participantId ?? '',

        roundName: m.roundName ?? `R${m.roundNumber ?? ''}`,
        side1: side1Name,
        side2: side2Name,
        score: scoreString,
        matchUpStatus: m.matchUpStatus ?? '',
        winnerName: winnerSide?.participant?.participantName ?? '',
      };
    });

  return {
    reportId: MATCH_RESULTS_REPORT,
    generatedAt: nowIso(),
    columns,
    rows,
  };
}

/**
 * Side participant ids alongside the display names.
 *
 * Not displayed as columns — consumers hide them — but they are what lets a table
 * resolve the participant behind a name and open a participant card, and they
 * survive to CSV/JSON export. A doubles side yields its PAIR id; the consumer
 * hydrates individuals from that, so a partner can be opened individually.
 */
function sideIds(matchUp: HydratedMatchUp) {
  return {
    side1ParticipantId: matchUp?.sides?.[0]?.participantId ?? matchUp?.sides?.[0]?.participant?.participantId ?? '',
    side2ParticipantId: matchUp?.sides?.[1]?.participantId ?? matchUp?.sides?.[1]?.participant?.participantId ?? '',
  };
}

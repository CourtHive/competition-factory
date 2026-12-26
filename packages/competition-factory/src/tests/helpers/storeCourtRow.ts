import tournamentEngine from '@Engines/syncEngine';

type CourtRow = {
  scheduledDate: string;
  courtId: string;
  courtOrder: number;
  venueId?: string;
  scheduledTime?: string;
};

/**
 * Writes a matchUp's court row straight into the stored record, as an imported or hand-edited record can hold it, and
 * reloads the record. The engine never leaves two matchUps on one court row: a schedule write to a held row moves to
 * the first free row after it (settleCourtRows.ts), so a test of what detection reports for a record that already
 * shares a row builds the row this way.
 */
export function storeCourtRow(matchUpId: string, row: CourtRow) {
  const { tournamentRecord } = tournamentEngine.getTournament();
  let found = false;
  const visit = (matchUps: any[] = []) => {
    for (const matchUp of matchUps) {
      if (matchUp.matchUpId === matchUpId) {
        matchUp.schedule = { ...matchUp.schedule, ...row };
        found = true;
      }
      visit(matchUp.tieMatchUps);
    }
  };
  const walk = (structures: any[] = []) => {
    for (const structure of structures) {
      visit(structure.matchUps);
      walk(structure.structures);
    }
  };
  for (const event of tournamentRecord.events ?? []) {
    for (const drawDefinition of event.drawDefinitions ?? []) walk(drawDefinition.structures);
  }
  if (!found) throw new Error(`storeCourtRow: no matchUp ${matchUpId}`);
  const result: any = tournamentEngine.setState(tournamentRecord);
  if (!result.success) throw new Error('storeCourtRow: setState refused the record');
}

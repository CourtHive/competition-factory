import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { TEAM } from '@Constants/eventConstants';

const { COLLEGE_D3 } = tieFormatConstants;

function stripTieFormats(holder: any) {
  delete holder.tieFormat;
  delete holder.tieFormatId;
}

it('aggregates nothing for a TEAM matchUp when the record holds no tieFormat anywhere', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat(COLLEGE_D3) }],
  });

  // an imported record can arrive with its TEAM matchUps and every ancestor stripped of a tieFormat
  for (const event of tournamentRecord.events ?? []) {
    stripTieFormats(event);
    delete event.tieFormats;
    for (const drawDefinition of event.drawDefinitions ?? []) {
      stripTieFormats(drawDefinition);
      for (const structure of (drawDefinition.structures ?? []) as any[]) {
        stripTieFormats(structure);
        for (const matchUp of structure.matchUps ?? []) stripTieFormats(matchUp);
      }
    }
  }
  tournamentEngine.setState(tournamentRecord);

  let result: any = tournamentEngine.aggregateTieFormats({});
  expect(result.success).toEqual(true);
  expect(result.addedCount).toEqual(0);

  result = tournamentEngine.getEvent({ eventId: tournamentRecord.events?.[0].eventId });
  expect(result.event.tieFormats ?? []).toEqual([]);
});

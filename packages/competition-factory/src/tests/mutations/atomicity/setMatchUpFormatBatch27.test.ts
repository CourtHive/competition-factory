import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';

const ORIGINAL = 'SET3-S:6/TB7';
const CHANGED = 'SET1-S:8/TB7';

function draw() {
  const {
    drawIds: [drawId],
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, matchUpFormat: ORIGINAL }],
    setState: true,
  });
  let result: any = tournamentEngine.setMatchUpFormat({ matchUpFormat: ORIGINAL, eventId });
  expect(result.success).toEqual(true);
  return { drawId, eventId };
}

const formats = (eventId: string, drawId: string) => {
  const { event, drawDefinition } = tournamentEngine.getEvent({ drawId });
  expect(event.eventId).toEqual(eventId);
  return { event: event.matchUpFormat, draw: drawDefinition.matchUpFormat };
};

describe('setMatchUpFormat changes the draw or event format only for a whole-draw or whole-event selection', () => {
  it('refuses an unknown structureId and changes nothing', () => {
    const { drawId, eventId } = draw();
    const before = formats(eventId, drawId);
    const result: any = tournamentEngine.setMatchUpFormat({
      matchUpFormat: CHANGED,
      drawId,
      structureIds: ['unknown'],
    });
    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
    expect(formats(eventId, drawId)).toEqual(before);
  });

  it('leaves the draw format alone when a stage selection matches no structure', () => {
    const { drawId, eventId } = draw();
    const before = formats(eventId, drawId);
    const result: any = tournamentEngine.setMatchUpFormat({ matchUpFormat: CHANGED, drawId, stages: [QUALIFYING] });
    expect(result.error).toBeUndefined();
    expect(formats(eventId, drawId)).toEqual(before);
  });

  it('leaves the event and draw formats alone when a date selection matches no matchUp', () => {
    const { drawId, eventId } = draw();
    const before = formats(eventId, drawId);
    const result: any = tournamentEngine.setMatchUpFormat({
      matchUpFormat: CHANGED,
      scheduledDates: ['2099-01-01'],
      eventId,
    });
    expect(result.error).toBeUndefined();
    expect(formats(eventId, drawId)).toEqual(before);
  });
});

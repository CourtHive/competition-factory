import { drawsGovernor } from '@Assemblies/governors';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants and types
import { MAIN, QUALIFYING, WATERFALL } from '@Constants/drawDefinitionConstants';
import { INVALID_STAGE } from '@Constants/errorConditionConstants';
import type { Event } from '@Types/tournamentTypes';

function eventWithEntries(participantsCount: number): Event {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ participantsProfile: { participantsCount } }],
  });
  const event = tournamentRecord.events?.[0];
  if (!event) throw new Error('the profile generates an event');
  return event;
}

describe('generateDrawDefinition arguments', () => {
  it('generates and positions a draw from the event alone, with no tournament record', () => {
    const event = eventWithEntries(8);
    const result = drawsGovernor.generateDrawDefinition({ event, drawSize: 8, automated: true });
    expect(result.success).toEqual(true);
    const structure = result.drawDefinition?.structures?.[0];
    const positionAssignments = structure && 'positionAssignments' in structure ? structure.positionAssignments : [];
    const assigned = positionAssignments?.filter((assignment) => assignment.participantId);
    expect(assigned).toHaveLength(8);
  });

  it('accepts a seedingProfile as its bare positioning string, as the object form', () => {
    const event = eventWithEntries(16);
    const bare = drawsGovernor.generateDrawDefinition({
      event,
      drawSize: 16,
      seedsCount: 4,
      seedingProfile: WATERFALL,
    });
    expect(bare.success).toEqual(true);
    const object = drawsGovernor.generateDrawDefinition({
      seedingProfile: { positioning: WATERFALL },
      seedsCount: 4,
      drawSize: 16,
      event,
    });
    expect(object.success).toEqual(true);
  });

  it('accepts the MAIN stage and refuses any other with INVALID_STAGE', () => {
    const event = eventWithEntries(8);
    expect(drawsGovernor.generateDrawDefinition({ event, drawSize: 8, stage: MAIN }).success).toEqual(true);
    const refused = drawsGovernor.generateDrawDefinition({ event, drawSize: 8, stage: QUALIFYING });
    expect(refused.error).toEqual(INVALID_STAGE);
  });
});

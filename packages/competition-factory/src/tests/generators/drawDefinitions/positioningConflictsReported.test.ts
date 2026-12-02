import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_AVOIDANCE } from '@Constants/policyConstants';

const policyDefinitions = {
  [POLICY_TYPE_AVOIDANCE]: {
    policyName: 'Nationality Code',
    policyAttributes: [{ key: 'person.nationalityCode' }],
  },
};

// two nationalities among 32 entrants: positioning cannot keep every first-round pairing apart
function generateWithAvoidance() {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 48, nationalityCodesCount: 1 },
    eventProfiles: [{ participantsProfile: { participantsCount: 32 } }],
    setState: true,
  });
  return tournamentEngine.generateDrawDefinition({ policyDefinitions, drawSize: 32, eventId });
}

it('reports the MAIN positioning conflicts it could not repair, one entry per kind', () => {
  const result: any = generateWithAvoidance();
  expect(result.success).toEqual(true);
  const mainStructure = result.drawDefinition.structures.find(({ stage }) => stage === MAIN);

  expect(result.conflicts.length).toBeGreaterThan(0);
  for (const conflict of result.conflicts) {
    expect(conflict).toEqual({
      structureId: mainStructure.structureId,
      stage: MAIN,
      stageSequence: 1,
      conflictType: expect.stringMatching(/^(qualifierConflicts|unseededConflicts)$/),
      conflictsCount: expect.any(Number),
    });
    expect(conflict.conflictsCount).toBeGreaterThan(0);
  }
  expect(result.conflicts.map(({ conflictType }) => conflictType)).toContain('unseededConflicts');
  expect(result.qualifyingConflicts).toEqual([]);
});

it('reports the qualifying positioning conflicts in qualifyingConflicts', () => {
  const {
    eventIds: [eventId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 48, nationalityCodesCount: 1 },
    eventProfiles: [{ participantsProfile: { participantsCount: 28 } }],
    setState: true,
  });
  const { event } = tournamentEngine.getEvent({ eventId });
  const enteredIds = event.entries.map(({ participantId }) => participantId);
  const qualifyingIds = (tournamentRecord.participants ?? [])
    .map(({ participantId }) => participantId)
    .filter((participantId) => !enteredIds.includes(participantId))
    .slice(0, 16);
  expect(
    tournamentEngine.addEventEntries({ participantIds: qualifyingIds, entryStage: QUALIFYING, eventId }).success,
  ).toEqual(true);

  const result: any = tournamentEngine.generateDrawDefinition({
    qualifyingProfiles: [{ structureProfiles: [{ drawSize: 16, qualifyingPositions: 4 }] }],
    policyDefinitions,
    drawSize: 32,
    eventId,
  });
  expect(result.success).toEqual(true);
  const qualifyingStructure = result.drawDefinition.structures.find(({ stage }) => stage === QUALIFYING);
  expect(result.qualifyingConflicts.length).toBeGreaterThan(0);
  for (const conflict of result.qualifyingConflicts) {
    expect(conflict).toMatchObject({
      structureId: qualifyingStructure.structureId,
      stage: QUALIFYING,
      stageSequence: 1,
    });
    expect(conflict.conflictsCount).toBeGreaterThan(0);
  }
});

it('reports a draw positioned without conflicts as none', () => {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ participantsProfile: { participantsCount: 16 } }],
    setState: true,
  });
  const result: any = tournamentEngine.generateDrawDefinition({ drawSize: 16, eventId });
  expect(result.success).toEqual(true);
  expect(result.conflicts).toEqual([]);
  expect(result.qualifyingConflicts).toEqual([]);
});

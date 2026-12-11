import { makeDeepCopy } from '@Tools/makeDeepCopy';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { APPLIED_POLICIES } from '@Constants/extensionConstants';

const policyDefinitions = { seeding: { validSeedPositions: { ignore: true } } };

// a generated draw without the policies generation attached, so attaching one is a write the stored draw takes
function generatedDraw({ drawId }: { drawId: string }) {
  const { drawDefinition } = tournamentEngine.generateDrawDefinition({ eventId: 'e1', drawSize: 8, drawId });
  delete drawDefinition.appliedPolicies;
  drawDefinition.extensions = (drawDefinition.extensions ?? []).filter(({ name }) => name !== APPLIED_POLICIES);
  return drawDefinition;
}

it('addDrawDefinition stores a copy: later writes in the queue leave the caller drawDefinition untouched', () => {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 8 },
    eventProfiles: [{ eventId: 'e1', participantsProfile: { participantsCount: 8 } }],
    setState: true,
  });

  const drawDefinition = generatedDraw({ drawId: 'd1' });
  const snapshot = makeDeepCopy(drawDefinition, false, true);

  let result: any = tournamentEngine.executionQueue([
    { method: 'addDrawDefinition', params: { eventId: 'e1', drawDefinition } },
    { method: 'attachPolicies', params: { drawId: 'd1', eventId: 'e1', policyDefinitions } },
  ]);
  expect(result.success).toEqual(true);
  expect(drawDefinition).toEqual(snapshot);

  // the stored draw took the policy; a second client applying the same params is not refused
  const { drawDefinition: stored } = tournamentEngine.getEvent({ drawId: 'd1' });
  expect(stored.appliedPolicies?.seeding ?? stored.extensions?.find((e) => e.name === APPLIED_POLICIES)).toBeDefined();
  expect(stored).not.toBe(drawDefinition);
});

it('addDrawDefinition stores a copy when it replaces a draw', () => {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 8 },
    eventProfiles: [{ eventId: 'e1', participantsProfile: { participantsCount: 8 } }],
    setState: true,
  });

  let result: any = tournamentEngine.addDrawDefinition({
    eventId: 'e1',
    drawDefinition: generatedDraw({ drawId: 'd1' }),
  });
  expect(result.success).toEqual(true);

  // generated beside the stored draw, then given its drawId, as a regenerated draw replaces the draw it was built for
  const replacement = generatedDraw({ drawId: 'd2' });
  replacement.drawId = 'd1';
  const snapshot = makeDeepCopy(replacement, false, true);

  result = tournamentEngine.executionQueue([
    { method: 'addDrawDefinition', params: { eventId: 'e1', drawDefinition: replacement, allowReplacement: true } },
    { method: 'attachPolicies', params: { drawId: 'd1', eventId: 'e1', policyDefinitions } },
  ]);
  expect(result.success).toEqual(true);
  expect(replacement).toEqual(snapshot);
});

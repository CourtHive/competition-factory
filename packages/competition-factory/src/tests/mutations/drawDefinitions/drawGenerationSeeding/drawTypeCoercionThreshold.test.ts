import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { POLICY_TYPE_DRAWS } from '@Constants/policyConstants';
import { COMPASS, ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

function generate(drawType, drawSize, drawTypeCoercion?) {
  const result: any = mocksEngine.generateTournamentRecord({
    policyDefinitions: drawTypeCoercion === undefined ? undefined : { [POLICY_TYPE_DRAWS]: { drawTypeCoercion } },
    drawProfiles: [{ drawType, drawSize, drawId: 'drawId' }],
    setState: true,
  });
  if (result.error) return { error: result.error };
  const { drawDefinition } = tournamentEngine.getEvent({ drawId: 'drawId' });
  const { positionAssignments } = getPositionAssignments({ structure: drawDefinition.structures[0] });
  return {
    drawType: drawDefinition.drawType,
    positionsCount: positionAssignments?.length,
    byesCount: positionAssignments?.filter(({ bye }) => bye).length,
    structuresCount: drawDefinition.structures.length,
  };
}

it('coerces a draw type to SINGLE_ELIMINATION for every drawSize up to the policy number', () => {
  expect(generate(ROUND_ROBIN, 2, { [ROUND_ROBIN]: 2 }).drawType).toEqual(SINGLE_ELIMINATION);
  expect(generate(ROUND_ROBIN, 2, { [ROUND_ROBIN]: 3 }).drawType).toEqual(SINGLE_ELIMINATION);
  expect(generate(ROUND_ROBIN, 3, { [ROUND_ROBIN]: 3 }).drawType).toEqual(SINGLE_ELIMINATION);
  expect(generate(ROUND_ROBIN, 4, { [ROUND_ROBIN]: 3 }).drawType).toEqual(ROUND_ROBIN);
});

it('rounds a coerced drawSize up to a power of 2, the extra positions taken by BYEs', () => {
  for (const drawType of [ROUND_ROBIN_WITH_PLAYOFF, COMPASS]) {
    const result = generate(drawType, 3);
    expect(result.error).toBeUndefined();
    expect(result).toEqual({ drawType: SINGLE_ELIMINATION, positionsCount: 4, byesCount: 1, structuresCount: 1 });
  }
  expect(generate(ROUND_ROBIN, 3, { [ROUND_ROBIN]: 3 })).toEqual({
    drawType: SINGLE_ELIMINATION,
    positionsCount: 4,
    byesCount: 1,
    structuresCount: 1,
  });
  expect(generate(ROUND_ROBIN_WITH_PLAYOFF, 5, { [ROUND_ROBIN_WITH_PLAYOFF]: 5 })).toEqual({
    drawType: SINGLE_ELIMINATION,
    positionsCount: 8,
    byesCount: 3,
    structuresCount: 1,
  });
});

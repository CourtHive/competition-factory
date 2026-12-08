import * as tools from '@Assemblies/tools';
import { expect, it } from 'vitest';

// constants
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_DRAWS } from '@Constants/policyConstants';

const { getDrawTypeCoercion } = tools.draws;
const perDrawType = { [POLICY_TYPE_DRAWS]: { drawTypeCoercion: { [ROUND_ROBIN]: 5 } } };
const off = { [POLICY_TYPE_DRAWS]: { drawTypeCoercion: false } };

// The result is true, false or a draw type's minimum size. An empty draw type came back as the result ('').
it('reads an empty draw type as no draw type: the default, true', () => {
  expect(getDrawTypeCoercion({ drawType: '' })).toBe(true);
  expect(getDrawTypeCoercion({ drawType: '', policyDefinitions: perDrawType })).toBe(true);
  expect(getDrawTypeCoercion({ drawType: '', appliedPolicies: perDrawType })).toBe(true);
  expect(getDrawTypeCoercion({})).toBe(true);
});

it('falls through to the applied policy, then the default, for a draw type a policy does not name', () => {
  for (const drawType of ['', undefined, 'UNKNOWN_DRAW_TYPE']) {
    expect(getDrawTypeCoercion({ drawType, policyDefinitions: perDrawType, appliedPolicies: off })).toBe(false);
    expect(getDrawTypeCoercion({ drawType, policyDefinitions: perDrawType })).toBe(true);
    expect(getDrawTypeCoercion({ drawType, policyDefinitions: off, appliedPolicies: perDrawType })).toBe(false);
  }
});

it('still returns what a policy holds for a draw type it names', () => {
  expect(getDrawTypeCoercion({ drawType: ROUND_ROBIN, policyDefinitions: perDrawType, appliedPolicies: off })).toBe(5);
  expect(getDrawTypeCoercion({ drawType: ROUND_ROBIN, appliedPolicies: perDrawType })).toBe(5);
  const named = { [POLICY_TYPE_DRAWS]: { drawTypeCoercion: { [ROUND_ROBIN]: false } } };
  expect(getDrawTypeCoercion({ drawType: ROUND_ROBIN, policyDefinitions: named, appliedPolicies: perDrawType })).toBe(
    false,
  );
});

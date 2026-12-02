import { availability, BLOCK_TYPES } from '../../index';
import { describe, expect, it } from 'vitest';
import * as factory from '../../index';

/**
 * `availabilityGovernor` is retired in 8.0.0. It mounted no engine method by then: it held the built-in conflict
 * evaluators and the availability types, and each of them is on the standalone `availability` export.
 */
const evaluators = [
  'adjacentBlockEvaluator',
  'blockDurationEvaluator',
  'courtOverlapEvaluator',
  'dayBoundaryEvaluator',
  'lightingEvaluator',
  'maintenanceWindowEvaluator',
  'matchWindowEvaluator',
] as const;

// Every type the governor exported, named through the `availability` export: this compiles only if each is there.
type FormerGovernorTypes = [
  availability.Block,
  availability.BlockType,
  availability.CapacityCurve,
  availability.CapacityDiff,
  availability.CapacityStats,
  availability.ConflictEvaluator,
  availability.CourtRef,
  availability.DayPlan,
  availability.EngineConflict,
  availability.PlanItem,
  availability.FixAction,
  availability.IssueIndex,
  availability.RuleResult,
  availability.ValidationPhase,
  availability.ValidationPipelineParams,
  availability.ValidationPipelineResult,
  availability.ValidationSeverity,
  availability.AvailabilityCourt,
  availability.AvailabilityVenue,
  availability.BridgeConfig,
  availability.SchedulingProfile,
  availability.SchedulingProfileItem,
  availability.SchedulingProfileRound,
  availability.SchedulingSelection,
  availability.VenueDateAvailability,
];

describe('the retired availability governor', () => {
  it('is on neither the package root nor the governors namespace', () => {
    expect(factory).not.toHaveProperty('availabilityGovernor');
    expect(factory.governors).not.toHaveProperty('availabilityGovernor');
  });

  it('leaves its evaluator objects and constants on the availability export', () => {
    for (const name of evaluators) {
      expect(availability[name]).toMatchObject({ id: expect.any(String), evaluate: expect.any(Function) });
    }
    expect([...availability.defaultEvaluators].sort(byId)).toEqual(
      evaluators.map((name) => availability[name]).sort(byId),
    );
    expect(availability.BLOCK_TYPES).toBe(BLOCK_TYPES);
    const types: FormerGovernorTypes | undefined = undefined;
    expect(types).toBeUndefined();
  });
});

function byId(a: { id: string }, b: { id: string }) {
  return a.id.localeCompare(b.id);
}

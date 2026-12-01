/**
 * Availability Engine - Barrel Export
 *
 * Court availability as continuous time-based capacity streams.
 * UI-agnostic state machine for tournament scheduling.
 *
 * Renamed from TemporalEngine for factory 5.0.0 to free the "Temporal" name
 * for the TC39 Temporal API migration (targeted 5.1.0).
 */

// Core engine
export { AvailabilityEngine } from './AvailabilityEngine';

export * from '@Assemblies/governors/availabilityGovernor/types';
export * from '@Assemblies/governors/availabilityGovernor/railDerivation';
export * from '@Assemblies/governors/availabilityGovernor/capacityCurve';
export * from '@Assemblies/governors/availabilityGovernor/collisionDetection';
export * from '@Assemblies/governors/availabilityGovernor/conflictEvaluators';
export * from '@Assemblies/governors/availabilityGovernor/timeGranularity';
export * from '@Assemblies/governors/availabilityGovernor/planState';
export * from '@Assemblies/governors/availabilityGovernor/validationPipeline';
export * from '@Assemblies/governors/availabilityGovernor/bridge';

/**
 * Draw-type predicates over a drawType (or `{ drawType }`) the caller holds: stateless and positional.
 * Their home is `tools.draws`: the draws governor placements were removed in 8.0.0.
 *
 * Below them, draw queries that take one params object and read no state (confirmed stateless by the
 * statelessGovernorTools test): draw-type coercion, feed-in qualifying positions, seeding thresholds,
 * round robin group sizes and tallies, and playoff group validation. In 8.0.0 `drawsGovernor` still exports
 * `getValidGroupSizes`, `getFeedInQualifyingPositions`, `getSeedingThresholds` and `getTally`, and their engine routes
 * are unchanged; `getDrawTypeCoercion` and `validatePlayoffGroups` are here only, and an engine returns
 * `METHOD_REMOVED` for them.
 */
export { isAdHocType } from '@Query/drawDefinition/isAdHocType';
export { isLadder } from '@Query/drawDefinition/isLadder';

// params-object queries, also drawsGovernor
export { getValidGroupSizes } from '@Helpers/drawTopology/roundRobin/validGroupSizes';
export { getFeedInQualifyingPositions } from '@Generators/drawDefinitions/feedInQualifying';
export { getDrawTypeCoercion } from '@Generators/drawDefinitions/getDrawTypeCoercion';
export { getSeedingThresholds } from '@Query/drawDefinition/getSeedBlocks';
export { validatePlayoffGroups } from '@Validators/validatePlayoffGroups';
export { getTally } from '@Query/structure/getTally';

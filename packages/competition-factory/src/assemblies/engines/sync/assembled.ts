import * as governors from '@Assemblies/governors';
import syncEngine from '@Assemblies/engines/sync';

// types
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';

syncEngine.importMethods(governors, true, 1);

/**
 * Default exports — typed via `FactoryEngineTyped`. Method names autocomplete,
 * per-method params/returns are precise where `MethodSignatures` has lifted
 * them (~89% of the 600-method surface as of factory 5.0.x), and the facades
 * (`engine.q.*`, `engine.dryRun`, `engine.explain`, `engine.inspect`,
 * `engine.on/once/off/waitFor`, `engine.build.*`) carry their full generics.
 */
export const competitionEngine = syncEngine as unknown as FactoryEngineTyped;
export const tournamentEngine = syncEngine as unknown as FactoryEngineTyped;

export default syncEngine;

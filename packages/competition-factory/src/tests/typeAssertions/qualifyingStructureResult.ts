/**
 * Compiler assertion: the engine's generateQualifyingStructure result is one shape, as other generators' results are. A
 * caller reads `success`, `structure` and `link` from it directly and narrows on `error` for a refusal, including the
 * id-pool refusal (`info`, `context`). Imported by nothing; `check-types` compiles it.
 */
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';

type QualifyingResult = ReturnType<FactoryEngineTyped['generateQualifyingStructure']>;

export function readQualifyingResult(result: QualifyingResult) {
  if (result.error) return { error: result.error, info: result.info, context: result.context };
  return { success: result.success, structure: result.structure, link: result.link };
}

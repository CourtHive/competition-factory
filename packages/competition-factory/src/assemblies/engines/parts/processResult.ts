import type { FactoryEngine, ResultType } from '@Types/factoryTypes';

export function processResult(engine: FactoryEngine, result?: ResultType | void) {
  if (result?.error) {
    engine.error = result.error;
    engine.success = false;
  } else {
    engine.error = undefined;
    engine.success = true;
  }
  return engine;
}

// constants and types
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { ErrorType } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * A second implementation of engine methods, for testing: a call to a method it implements is handed to it, with the
 * method as this engine runs it (`runLocal`) to run as well or instead. The engine's own work around the method (the
 * captured clock, rollback, the factory stamp, notices) is done either way. Unset, the engine runs every call itself.
 *
 * INTERNAL. The sync engine reads it (engineInvoke.ts) and only the test harness sets it (`FACTORY_BACKEND`,
 * documentation/docs/testing/second-backend.md). No package entry point exports this module, so no consumer can
 * install a backend; engine source never reads the environment.
 */
export type FactoryBackendCall = {
  methodName: string;
  params: { [key: string]: unknown };
  /** the instant the call captured: every stamp the call writes shares it */
  timeStamp: number;
  /** the method as this engine runs it */
  runLocal: () => unknown;
};
export type FactoryBackend = {
  name: string;
  implements: (methodName: string) => boolean;
  invoke: (call: FactoryBackendCall) => unknown;
};

let factoryBackend: FactoryBackend | undefined;

export function setFactoryBackend(backend?: FactoryBackend): { success?: boolean; error?: ErrorType } {
  if (backend !== undefined && (typeof backend?.implements !== 'function' || typeof backend?.invoke !== 'function'))
    return { error: INVALID_VALUES };
  factoryBackend = backend;
  return { ...SUCCESS };
}

export function getFactoryBackend(): FactoryBackend | undefined {
  return factoryBackend;
}

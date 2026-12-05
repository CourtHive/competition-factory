import { registerStateMethods } from '@Global/state/registerStateMethods';
import { getDevContext, handleCaughtError, setGlobalMethods, setMethods } from '@Global/state/globalState';
import { registerEngineMethods } from '@Assemblies/engines/parts/engineMethodRegistry';
import { removedMethodRegistrations } from '@Tools/ownMethod';

// constants and types
import type { FactoryEngine, ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';

export function methodImporter(
  engine: FactoryEngine,
  engineInvoke: (engine: FactoryEngine, args: Record<string, unknown>) => unknown,
  submittedMethods: unknown,
  traverse?: boolean | string[],
  maxDepth?: number,
  global?: boolean,
): ResultType {
  const setResult = registerStateMethods(
    submittedMethods,
    traverse,
    maxDepth,
    global ? setGlobalMethods : setMethods,
    engine,
  );
  if (setResult.error) return setResult;
  const methods = setResult.methods ?? [];

  const methodNames = Object.keys(methods);
  registerEngineMethods(engine, methods, methodNames);
  methodNames.forEach((methodName) => {
    if (removedMethodRegistrations.has(methods[methodName])) return;
    engine[methodName] = (params?: Record<string, unknown>) => {
      const invoke = () =>
        // params nested, never spread beside the method: a function-valued param (a call's own
        // `random`) would otherwise count as a second method and be refused
        engineInvoke(engine, { [methodName]: methods[methodName], params: { ...params } });

      if (getDevContext()) {
        return invoke();
      } else {
        try {
          return invoke();
        } catch (err) {
          return handleCaughtError({
            engineName: 'engine',
            methodName,
            params,
            err,
          });
        }
      }
    };
  });

  return { ...SUCCESS, ...engine };
}

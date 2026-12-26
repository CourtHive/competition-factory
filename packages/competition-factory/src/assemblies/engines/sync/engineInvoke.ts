import { cannotPartlyCommit, captureRollback } from '@Assemblies/engines/parts/rollbackSnapshot';
import { executeFunction, isThrownResult } from '@Assemblies/engines/parts/executeMethod';
import { deleteNotices, getInvokeObserver, getMethods } from '@Global/state/globalState';
import { engineBoundaryObservers } from '@Assemblies/engines/parts/boundaryObservers';
import { getMutationStatus } from '@Assemblies/engines/parts/getMutationStatus';
import { logMethodNotFound } from '@Assemblies/engines/parts/logMethodNotFound';
import { restoreOperation } from '@Assemblies/engines/parts/operationState';
import { isPartialCommit } from '@Assemblies/engines/parts/partialCommit';
import { rolledBackResult } from '@Assemblies/engines/parts/rolledBack';
import { seedCall } from '@Assemblies/engines/parts/seedRandomParam';
import { notifySubscribers } from '@Global/state/notifySubscribers';
import { ownMethod, ownRegisteredMethod } from '@Tools/ownMethod';
import { getFactoryBackend } from '@Global/state/factoryBackend';
import { isFunction, isObject, isString } from '@Tools/objects';
import { withCallRandomSource } from '@Tools/prng';
import { withCapturedClock } from '@Tools/clock';
import {
  opensEngineCall,
  settleEngineCall,
  withCourtRowMoves,
} from '@Mutate/matchUps/schedule/courtRows/settleCourtRows';

// constants
import { INVALID_VALUES, METHOD_NOT_FOUND } from '@Constants/errorConditionConstants';

let invokeReentry = false;

export function engineInvoke(engine: { [key: string]: any }, args: any) {
  const observe = engineBoundaryObservers.invoke;
  if (observe) {
    // an installed observer (a test harness) is handed the call; it re-enters once, past this check
    if (!invokeReentry)
      return observe(args, (): unknown => {
        invokeReentry = true;
        return engineInvoke(engine, args);
      }) as never;
    invokeReentry = false;
  }
  if (!isObject(args)) return { error: INVALID_VALUES, message: 'args must be an object' };
  const methodsCount = Object.values(args).filter(isFunction).length;
  if (methodsCount > 1)
    return {
      message: 'there must be only one arg with typeof function',
      error: INVALID_VALUES,
    };

  const methodName = methodsCount
    ? Object.keys(args).find((key) => isFunction(args[key]))
    : isString(args.method) && args.method;
  if (!methodName) return { error: METHOD_NOT_FOUND };

  const { [methodName]: _passedMethod, ...remainingArgs } = args; // kept out of params; resolved below
  const params = args?.params ? { ...args.params } : { ...remainingArgs };

  // nonRandom: <seed> middleware, applied to `params` (not `args`) so it stays clear of the
  // function-count guard above, which is load-bearing for method dispatch. The seed also determines the
  // draws it does not reach through `random`: see seedCall and tools/prng.ts withCallRandomSource
  const unthreadedSource = seedCall(params);

  // a destructured passedMethod also reads inherited names (args.constructor is Object), so only an own one counts
  const method =
    ownMethod(args, methodName) ?? ownMethod(engine, methodName) ?? ownRegisteredMethod(getMethods(), methodName);
  if (!method) return logMethodNotFound({ methodName, params });

  const outermost = opensEngineCall();
  // one instant for the whole call, captured before anything is written; see tools/clock.ts
  return withCapturedClock((timeStamp) => {
    // a call that cannot partly commit takes no snapshot of the records (rollbackSnapshot.ts)
    const capture = params.rollbackOnError
      ? captureRollback(cannotPartlyCommit(methodName, method, params))
      : undefined;
    if (capture?.error) return { error: capture.error };
    const captured = capture?.captured;

    let result: ReturnType<typeof executeFunction>;
    try {
      // the method itself, or a second implementation of it when a test harness set one (the internal
      // factoryBackend.ts hook); either way this shell stamps, notifies and rolls back around it
      const runLocal = () => executeFunction(engine, method, params, methodName, 'sync');
      const backend = getFactoryBackend();
      result = withCallRandomSource(unthreadedSource, () =>
        backend?.implements(methodName)
          ? (backend.invoke({ methodName, params, timeStamp, runLocal }) as ReturnType<typeof runLocal>)
          : runLocal(),
      );
    } catch (err) {
      // thrown only under devContext (otherwise executeFunction catches): restore a snapshot, then surface it
      if (captured && !captured.atomic) restoreOperation(captured);
      throw err;
    }

    // without a snapshot, only a refusal is known to have written nothing: a method that threw may have
    if (result?.error && captured && !(captured.atomic && isThrownResult(result))) {
      // records, selection, notices and the mutation flag all return to what they were: the
      // record is not stamped, and nothing the refused write buffered is delivered
      restoreOperation(captured);
      getInvokeObserver()?.({ phase: 'after', methodName, engineType: 'sync', params, result });
      return rolledBackResult(result);
    }

    // a bulk call that committed some items before refusing one announces what it committed
    const committed = result?.success || isPartialCommit(result);
    // no two matchUps end the call on one court row; the moves are written before subscribers hear of the call
    const courtRowMoves = committed ? settleEngineCall(outermost) : [];
    const mutationStatus = getMutationStatus({ timeStamp }); // timeStamp reaches the record via the factory extension
    const notify = committed && params?.delayNotify !== true && params?.doNotNotify !== true;
    if (notify)
      notifySubscribers({
        directives: [{ method, params }],
        mutationStatus,
        timeStamp,
      });
    if (notify || !committed || params?.doNotNotify) deleteNotices();

    getInvokeObserver()?.({ phase: 'after', methodName, engineType: 'sync', params, result });

    // a requested rollback that restored nothing says so
    return withCourtRowMoves(captured && result?.error ? { ...result, rolledBack: false } : result, courtRowMoves);
  });
}

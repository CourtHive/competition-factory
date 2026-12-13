import { setDeepCopy, setDevContext, getDevContext, deleteNotices, handleCaughtError } from '@Global/state/globalState';
import { warnDeprecatedNotifyParams } from '@Assemblies/engines/parts/deprecatedNotifyParams';
import { getMatchUps, getMatchUp, setState, getState, reset } from './stateMethods';
import { ENGINE_ROUTE_REMOVED, methodRemoved, REMOVED_SCORE_METHODS } from '@Global/state/methodRemoved';
import { retiredScorePositionalMethods } from '@Assemblies/governors/scoreGovernor/retiredMethods';
import { isValidMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import * as scoreGovernor from '@Assemblies/governors/scoreGovernor';
import { notifySubscribers } from '@Global/state/notifySubscribers';
import { factoryVersion } from '@Functions/global/factoryVersion';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import type { DeepCopyAttributes } from '@Global/state/globalState';
import { SUCCESS } from '@Constants/resultConstants';
import { FactoryEngine } from '@Types/factoryTypes';

type MatchUpMethodParams = {
  [key: string]: unknown;
  rollbackOnError?: boolean;
  doNotNotify?: boolean;
  delayNotify?: boolean;
};
type MatchUpResultObject = { [key: string]: unknown; error?: unknown; success?: boolean };
// a governor method returns a result object, or a bare value (a boolean check, a score string)
type MatchUpMethodResult = MatchUpResultObject | boolean | number | string | undefined;
type MatchUpMethod = (params: MatchUpMethodParams) => MatchUpMethodResult;
type MatchUpGovernor = Record<string, unknown>;

export const matchUpEngine = (() => {
  const engine: FactoryEngine = {
    getState: (params?: Parameters<typeof getState>[0]) => getState(params),
    version: () => factoryVersion(),
    reset: () => {
      // the drawId belongs to the cleared matches
      reset();
      engine.drawId = undefined;
      return { ...SUCCESS };
    },
    validateTieFormat: () => methodRemoved('validateTieFormat', undefined, ENGINE_ROUTE_REMOVED),
    drawId: undefined,
    error: undefined,
    success: false,
    devContext: (contextCriteria?: Parameters<typeof setDevContext>[0]) => {
      setDevContext(contextCriteria);
      return engine;
    },
    setState: (
      definition: Parameters<typeof setState>[0],
      deepCopyOption?: boolean,
      deepCopyAttributes?: DeepCopyAttributes,
    ) => {
      setDeepCopy(deepCopyOption, deepCopyAttributes);
      const result = setState(definition);
      return processResult(result);
    },
  };

  function processResult(result: ReturnType<typeof setState>) {
    if ('error' in result && result.error) {
      engine.error = result.error;
      engine.success = false;
    } else {
      engine.error = undefined;
      engine.success = true;
      // the stored match: one given in context carries its drawId, a stored one has none
      engine.drawId = 'drawId' in result ? result.drawId : undefined;
    }
    return engine;
  }

  // scoreGovernor no longer carries the format validator; the standalone engine keeps the method.
  importGovernors(engine, [scoreGovernor, { isValidMatchUpFormat }]);
  // the raw namespace carries no scoped retirements, so the standalone engine mounts the removed score names itself
  for (const method of [...REMOVED_SCORE_METHODS, ...retiredScorePositionalMethods]) {
    engine[method] = () => methodRemoved(method, undefined, ENGINE_ROUTE_REMOVED);
  }

  return engine;
})();

function importGovernors(engine: FactoryEngine, governors: MatchUpGovernor[]) {
  governors.forEach((governor) => {
    Object.keys(governor).forEach((methodName) => {
      engine[methodName] = (params?: MatchUpMethodParams) => {
        if (getDevContext()) {
          return invoke(engine, { params, governor, methodName });
        } else {
          try {
            return invoke(engine, { params, governor, methodName });
          } catch (err) {
            // the caught error is the result, as in the other engines: a throw never returns undefined
            return handleCaughtError({
              engineName: 'matchUpEngine',
              methodName,
              params,
              err,
            });
          }
        }
      };
    });
  });
}

type InvokeArgs = {
  params?: MatchUpMethodParams;
  governor: MatchUpGovernor;
  methodName: string;
};

function invoke(engine: FactoryEngine, { params, governor, methodName }: InvokeArgs) {
  engine.error = undefined;
  engine.success = false;

  // a caller's matchUp stands in for the engine's own, unchecked, as every governor method reads it as a stored matchUp
  const matchUp = params?.matchUp ? (params.matchUp as ReturnType<typeof getMatchUp>) : getMatchUp();
  const matchUps = params?.matchUps || getMatchUps();

  const snapshot = params?.rollbackOnError && makeDeepCopy(matchUp, false, true);

  const methodParams: MatchUpMethodParams = {
    ...params,
    matchUpId: matchUp?.matchUpId,
    matchUps,
    matchUp,
  };

  // every score governor member, and the format validator, takes one params object; the caller supplies it unchecked
  const result = (governor[methodName] as MatchUpMethod)(methodParams);
  // a bare value has no error or success to read
  const resultObject: MatchUpResultObject | null | undefined = typeof result === 'object' ? result : undefined;

  if (resultObject?.error) {
    if (snapshot) setState(snapshot);
    return { ...resultObject, rolledBack: !!snapshot };
  }

  warnDeprecatedNotifyParams(methodParams);
  const notify = resultObject?.success && methodParams.delayNotify !== true && methodParams.doNotNotify !== true;
  if (notify) notifySubscribers();
  if (notify || !resultObject?.success || methodParams.doNotNotify) deleteNotices();

  return result;
}

export default matchUpEngine;

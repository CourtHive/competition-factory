import { setDeepCopy, setDevContext, getDevContext, deleteNotices, handleCaughtError } from '@Global/state/globalState';
import { getMatchUps, getMatchUp, setState, getState, reset } from './stateMethods';
import { ENGINE_ROUTE_REMOVED, methodRemoved, REMOVED_SCORE_METHODS } from '@Global/state/methodRemoved';
import { retiredScorePositionalMethods } from '@Assemblies/governors/scoreGovernor/retiredMethods';
import { isValidMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import * as scoreGovernor from '@Assemblies/governors/scoreGovernor';
import { notifySubscribers } from '@Global/state/notifySubscribers';
import { factoryVersion } from '@Functions/global/factoryVersion';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { SUCCESS } from '@Constants/resultConstants';
import { FactoryEngine } from '@Types/factoryTypes';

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
    setState: (definition, deepCopyOption, deepCopyAttributes) => {
      setDeepCopy(deepCopyOption, deepCopyAttributes);
      const result = setState(definition);
      return processResult(result);
    },
  };

  function processResult(result) {
    if (result?.error) {
      engine.error = result.error;
      engine.success = false;
    } else {
      engine.error = undefined;
      engine.success = true;
      engine.drawId = result.drawId;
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

function importGovernors(
  engine: FactoryEngine,
  governors: (typeof scoreGovernor | { isValidMatchUpFormat: typeof isValidMatchUpFormat })[],
) {
  governors.forEach((governor) => {
    Object.keys(governor).forEach((methodName) => {
      engine[methodName] = (params) => {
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

function invoke(engine: FactoryEngine, { params, governor, methodName }) {
  engine.error = undefined;
  engine.success = false;

  const matchUp = params?.matchUp || getMatchUp();
  const matchUps = params?.matchUps || getMatchUps();

  const snapshot = params?.rollbackOnError && makeDeepCopy(matchUp, false, true);

  params = {
    ...params,
    matchUpId: matchUp?.matchUpId,
    matchUps,
    matchUp,
  };

  const result = governor[methodName](params);

  if (result?.error) {
    if (snapshot) setState(snapshot);
    return { ...result, rolledBack: !!snapshot };
  }

  const notify = result?.success && params?.delayNotify !== true && params?.doNotNotify !== true;
  if (notify) notifySubscribers();
  if (notify || !result?.success || params?.doNotNotify) deleteNotices();

  return result;
}

export default matchUpEngine;

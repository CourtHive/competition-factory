import { finishingRoundRuntime } from '@Tools/finishingRoundRuntime';
import { getDevContext } from '@Global/state/globalState';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { installDevLog } from '@Tools/runtime';
import { isString } from '@Tools/objects';
import { logColors } from './logColors';

const globalLog: any[] = [];
installDevLog(pushGlobalLog);
finishingRoundRuntime.logger = () => (getDevContext({ finishingRound: true }) ? pushGlobalLog : undefined);

export function pushGlobalLog(value: any, devContextOverride?: boolean) {
  if (isString(value)) value = { method: value };
  if (devContextOverride || getDevContext()) globalLog.push(value);
}

export function popGlobalLog() {
  return globalLog.pop();
}

export function getGlobalLog(purge?: boolean) {
  // each entry is copied: a caller editing what it was given must not edit the retained log
  const globalLogCopy = globalLog.map((entry) => makeDeepCopy(entry, false, true));
  if (purge) {
    globalLog.length = 0;
  }
  return globalLogCopy;
}

export function printGlobalLog(purge?: boolean) {
  const globalLogCopy = getGlobalLog(purge);
  const modifiedText = globalLogCopy.map((line) => {
    const { color, keyColors, method, newline } = line;
    const methodColor = Object.keys(logColors).includes(color)
      ? logColors[color as keyof typeof logColors]
      : logColors.cyan;
    const bodyKeys = Object.keys(line).filter((key) => !['color', 'keyColors', 'method', 'newline'].includes(key));
    const body = bodyKeys
      .map((key) => {
        const keyColor =
          keyColors &&
          Object.keys(keyColors).includes(key) &&
          (logColors as Partial<Record<string, string>>)[keyColors[key]]
            ? (logColors as Partial<Record<string, string>>)[keyColors[key]]
            : logColors.brightwhite;
        return `${logColors.white}${key}: ${keyColor}${line[key]}`;
      })
      .join(', ');
    const tabs = method?.length < 15 ? `\t\t` : '\t';
    return [newline ? '\n' : '', methodColor, method, tabs, logColors.white, body, logColors.reset, '\n'].join('');
  });
  if (modifiedText?.length) console.log(...modifiedText);
}

export function purgeGlobalLog() {
  globalLog.length = 0;
}

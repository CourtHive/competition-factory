import { pushGlobalLog } from '@Functions/global/globalLog';
import { getDevContext } from '@Global/state/globalState';

/**
 * `delayNotify` and `doNotNotify` are deprecated call parameters, to be refused at 9.0.0. Neither is in a method's
 * typed params or in the documentation, so there is no declaration for a deprecation tag to sit on: a caller that
 * passes one is told here, once per parameter, in the global log, which records only while a dev context is set
 * (`getGlobalLog` / `printGlobalLog`). The library writes nothing to a consumer's console.
 *
 * Why they go: held notices are delivered by whatever call comes next and are dropped when that call is refused or
 * is a query that reports no success; a held call never appears in the MUTATIONS notice; a queue ignores both on a
 * directive. One executionQueue announces several changes together, and dryRun tries a change without committing it.
 */
const ADVICE: Record<string, string> = {
  delayNotify: 'Send changes that should be announced together as one executionQueue.',
  doNotNotify: 'To try a change without committing or announcing it, use dryRun.',
};

const warned = new Set<string>();

export function warnDeprecatedNotifyParams(params?: { [key: string]: unknown }): void {
  if (!params || !getDevContext()) return;
  for (const name of Object.keys(ADVICE)) {
    if (params[name] !== true || warned.has(name)) continue;
    warned.add(name);
    pushGlobalLog({
      method: 'deprecated',
      color: 'brightyellow',
      parameter: name,
      message: `\`${name}\` is deprecated and will be refused in 9.0.0. ${ADVICE[name]}`,
    });
  }
}

/** Forget what has been warned about, so a test can see the warning again. */
export function resetDeprecatedNotifyWarnings(): void {
  warned.clear();
}

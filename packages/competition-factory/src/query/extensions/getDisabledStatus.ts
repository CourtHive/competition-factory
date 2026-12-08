import { isObject } from '@Tools/objects';

type GetDisabledStatusArgs = {
  dates?: string[];
  // CODES: accept either the raw stored value (first-class) or the legacy
  // extension wrapper. Callers should pass `disabledValue` directly via
  // firstClassOrExtension; `extension` is retained for back-compat.
  disabledValue?: any;
  extension?: any;
};

export function getDisabledStatus({ dates = [], disabledValue, extension }: GetDisabledStatusArgs) {
  const value = disabledValue !== undefined ? disabledValue : extension?.value;
  if (value === undefined) return false;

  // boolean value true means court is entirely disabled
  if (typeof value === 'boolean' && value) return true;
  // a court disabled on specific dates is not disabled when no dates are given, and is disabled for the dates given
  // only when it is disabled on every one of them: a court open on any requested date stays available
  if (!dates.length) return false;

  const disabledDates = isObject(value) ? value?.dates : undefined;

  if (Array.isArray(disabledDates)) {
    if (!disabledDates.length) return false;
    return dates.every((date) => disabledDates.includes(date));
  }

  return undefined;
}

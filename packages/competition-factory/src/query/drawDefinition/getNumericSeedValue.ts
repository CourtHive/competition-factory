import { isConvertableInteger } from '@Tools/math';
import { ensureInt } from '@Tools/ensureInt';

export function getNumericSeedValue(seedValue) {
  if (!seedValue) return Infinity;
  if (isConvertableInteger(seedValue)) return ensureInt(seedValue);
  // TODO(B10): A fractional numeric seed value reaches the string split and throws.
  const firstValue = seedValue.split('-')[0];
  if (isConvertableInteger(firstValue)) return ensureInt(firstValue);
  return Infinity;
}

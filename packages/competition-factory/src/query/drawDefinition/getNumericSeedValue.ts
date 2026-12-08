import { isConvertableInteger } from '@Tools/math';
import { ensureInt } from '@Tools/ensureInt';

export function getNumericSeedValue(seedValue: unknown): number {
  if (!seedValue) return Infinity;
  if (isConvertableInteger(seedValue)) return ensureInt(seedValue);
  // a seed taken from a fractional scale value (a rating such as 12.5) is a number, not a '5-8' style range
  if (typeof seedValue === 'number') return Number.isFinite(seedValue) ? seedValue : Infinity;
  if (typeof seedValue !== 'string') return Infinity;
  const firstValue = seedValue.split('-')[0];
  if (isConvertableInteger(firstValue)) return ensureInt(firstValue);
  return Infinity;
}

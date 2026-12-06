import { isConvertableInteger, isNumeric } from './numeric';
import { randomSource } from '@Tools/prng';
import { ensureInt } from './ensureInt';
import { numericSort } from './sorting';

export function isPowerOf2(n?: unknown): boolean;
// eslint-disable-next-line no-redeclare -- overload implementation
export function isPowerOf2(n?) {
  if (Number.isNaN(Number(n))) return false;
  // TODO(B10): Bitwise truncation classifies fractional values such as 4.25 as powers of two.
  return n > 0 && (n & (n - 1)) === 0;
}

export function median(arr: number[]): number | undefined {
  if (!arr.length) return undefined;
  const s = [...arr].sort(numericSort);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function deriveExponent(n: number) {
  if (n === 1) return false; // Special case - infinite loop avoided
  if (Number.isNaN(Number(n))) return false;
  if (!isPowerOf2(n)) return false;
  let m = n;
  let i = 1;
  while (m !== 2) {
    i += 1;
    m = m / 2;
  }
  return i;
}

export function coerceEven(n: number | undefined): number {
  // TODO(B10): For -1 the computed even value is zero, so the fallback returns the original odd value.
  // An absent count takes the NaN branch.
  return Number.isNaN(Number(n)) ? 0 : (n! % 2 && n! + 1) || n!;
}

export function nearestPowerOf2(val: number): number {
  return Math.pow(2, Math.round(Math.log(val) / Math.log(2)));
}

export function isOdd(num: unknown): boolean | undefined {
  const numInt = ensureInt(num);
  if (Number.isNaN(numInt)) return undefined;
  if (numInt === 0) return false;
  return (numInt & -numInt) === 1;
}

/**
 * The smallest power of 2 at or above `n`; false when `n` is not a number. A numeric string that is already a power of
 * 2 is returned as given.
 */
export function nextPowerOf2(n: number): number | false;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function nextPowerOf2(n?: unknown): number | string | false;
// eslint-disable-next-line no-redeclare -- overload implementation
export function nextPowerOf2(n?) {
  if (Number.isNaN(Number(n))) return false;
  while (!isPowerOf2(n)) {
    n++;
  }
  return n;
}

export function randomInt(min: number, max, random?: () => number) {
  min = Math.ceil(min);
  max = Math.floor(max);

  return Math.floor((random ?? randomSource())() * (max - min + 1)) + min;
}

export { isConvertableInteger, isNumeric };

// produces an approximated normal distribution between 0 and max
export function weightedRandom(max = 1, weight = 3, round = true, random?: () => number) {
  const rng = random ?? randomSource();
  let num = 0;
  for (let i = 0; i < weight; i++) {
    num += rng() * (max / weight);
  }
  return round && max > 1 ? Math.round(num) : num;
}

// round to nearest step, e.g. 0.25
function stepRound(value: number, step: number) {
  step || (step = 1);
  const inv = 1 / step;
  return Math.round(value * inv) / inv;
}

export function skewedDistribution(
  min: number,
  max: number,
  skew: number,
  step?: number,
  significantDecimals = 2,
  random?: () => number,
) {
  const rng = random ?? randomSource();
  const u = 1 - rng();

  const v = 1 - rng();
  let num = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);

  num = num / 10 + 0.5;

  if (num > 1 || num < 0) {
    num = skewedDistribution(min, max, skew, undefined, 2, random);
  } else {
    num = Math.pow(num, skew);
    num *= max - min;
    num += min;
  }

  if (step) num = stepRound(num, step);

  return Number.parseFloat(num.toFixed(significantDecimals));
}

export function safePct(numerator: number, denominator: number, round = true) {
  // TODO(B10): A percentage that rounds to zero falls back to the unrounded ratio.
  return denominator && isNumeric(numerator) && isNumeric(denominator)
    ? (round && Math.round((numerator / denominator) * 100)) || numerator / denominator
    : 0;
}

export function fixedDecimals(value: number, to = 2) {
  // TODO(B10): Rounding to three places first can change the second decimal and discard the fourth.
  return Number.parseFloat(Number(Math.round(value * 1000) / 1000).toFixed(to));
}

/** Maps `value` linearly from `sourceRange` onto `targetRange`, each `[a, b]` in either order; 0 without a source range. */
export function convertRange({
  value,
  sourceRange,
  targetRange,
}: {
  value: number;
  sourceRange?: number[];
  targetRange;
}) {
  if (!Array.isArray(sourceRange) || sourceRange.length !== 2) {
    return 0;
  }
  const minSourceRange = Math.min(...sourceRange);
  const maxSourceRange = Math.max(...sourceRange);
  // TODO(B10): A missing target range throws, and a zero-width source range can produce NaN.
  const minTargetRange = Math.min(...targetRange);
  const maxTargetRange = Math.max(...targetRange);
  return (
    ((value - minSourceRange) * (maxTargetRange - minTargetRange)) / (maxSourceRange - minSourceRange) + minTargetRange
  );
}

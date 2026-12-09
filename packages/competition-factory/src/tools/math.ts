import { isConvertableInteger, isNumeric } from './numeric';
import { randomSource } from '@Tools/prng';
import { ensureInt } from './ensureInt';
import { numericSort } from './sorting';

export function isPowerOf2(n?: unknown): boolean;
// eslint-disable-next-line no-redeclare -- overload implementation
export function isPowerOf2(n?: unknown) {
  // only positive safe integers qualify; halved arithmetically, since bitwise operators truncate to 32 bits
  let value = Number(n);
  if (!Number.isSafeInteger(value) || value <= 0) return false;
  while (value % 2 === 0) value /= 2;
  return value === 1;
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
  // An absent count takes the NaN branch. An odd value moves up to the next even one, so -1 becomes 0.
  if (Number.isNaN(Number(n))) return 0;
  return n! % 2 ? n! + 1 : n!;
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
export function nextPowerOf2(n?: unknown) {
  // an infinite value has no power of 2 at or above it, and stepping up from it would never end
  if (!Number.isFinite(Number(n))) return false;
  const whole = Number.isInteger(Number(n));
  // already a power of 2: returned as given, and a value that reads as a finite number is a number or numeric string
  if (whole && isPowerOf2(n)) return n as number | string;
  // a fractional value starts from the next whole number, which is where its power of 2 is found
  let value = whole ? Number(n) : Math.ceil(Number(n));
  while (!isPowerOf2(value)) {
    value++;
  }
  return value;
}

export function randomInt(min: number, max: number, random?: () => number) {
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
  if (!denominator || !isNumeric(numerator) || !isNumeric(denominator)) return 0;
  // a rounded percentage of 0 is 0; only an unrounded request returns the plain ratio
  return round ? Math.round((numerator / denominator) * 100) : numerator / denominator;
}

export function fixedDecimals(value: number, to = 2) {
  // Rounded once, half away from zero, at the requested place. The scaled value is read at 15 significant digits
  // first so a decimal half that binary floating point stores just below .5 (1.005 * 100) still rounds up.
  const factor = Math.pow(10, to);
  const scaled = Number.parseFloat((Math.abs(value) * factor).toPrecision(15));
  const rounded = (Math.sign(value) * Math.round(scaled)) / factor;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Maps `value` linearly from `sourceRange` onto `targetRange`, each `[a, b]` in either order; 0 without a source or
 * target range. The result never falls below the target's floor, and a zero-width source range maps to that floor.
 */
export function convertRange({
  value,
  sourceRange,
  targetRange,
}: {
  value: number;
  sourceRange?: number[];
  targetRange?: number[];
}) {
  if (!Array.isArray(sourceRange) || sourceRange.length !== 2) {
    return 0;
  }
  if (!Array.isArray(targetRange) || targetRange.length !== 2) {
    return 0;
  }
  const minSourceRange = Math.min(...sourceRange);
  const maxSourceRange = Math.max(...sourceRange);
  const minTargetRange = Math.min(...targetRange);
  const maxTargetRange = Math.max(...targetRange);
  // a zero-width source has no scale to map along, so it takes the target's floor instead of dividing by zero
  if (maxSourceRange === minSourceRange) return minTargetRange;
  const converted =
    ((value - minSourceRange) * (maxTargetRange - minTargetRange)) / (maxSourceRange - minSourceRange) + minTargetRange;
  // a value below the source range is held at the target's floor: a rating scale does not extend below its floor
  return Math.max(converted, minTargetRange);
}

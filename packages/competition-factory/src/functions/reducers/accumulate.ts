import { isNumeric } from '@Tools/math';

export function accumulate(a: number[]): number {
  if (!Array.isArray(a)) return 0;
  // a numeric string is added as the number it reads as, never concatenated
  return a.reduce((sum, val) => sum + (isNumeric(val) ? Number(val) : 0), 0);
}

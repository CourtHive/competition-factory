/** Ascending by numeric value: a numeric string sorts by its value, and a missing value as 0. */
export function numericSort(a?: unknown, b?: unknown): number;
// eslint-disable-next-line no-redeclare -- overload implementation
export function numericSort(a?: unknown, b?: unknown) {
  // subtraction reads each value as a number, which is how a numeric string sorts by its value
  return ((a ?? 0) as number) - ((b ?? 0) as number);
}

/**
 * JS-`Date` plumbing shared by the calendar-intent modules.
 *
 * These are NOT calendar intents. They are the primitives the intent modules are
 * built out of — a type guard for a parseable `Date`, and numeric padding. They
 * live in their own module so `plainDate` and `plainTime` can share them without
 * importing each other, and so the intent modules stay about intent.
 */

/** Left-pad a single-character value to two characters. */
export function zeroPad(number: number | string): string {
  // always a string, including for a number that is already two digits wide
  const text = number.toString();
  return text[1] ? text : '0' + text;
}

/** True only for a value that is (or parses to) a valid `Date`; `new Date('xxx')` is false. */
export function isDate(dateArg: unknown): boolean;
// eslint-disable-next-line no-redeclare -- overload implementation
export function isDate(dateArg: unknown) {
  // null and booleans coerce to numbers but are not dates; epoch 0 itself is a date
  if (dateArg === null || typeof dateArg == 'boolean') return false;
  // ignore warnings here as Number.isNaN causes the function to behave differently
  // a value that reads as a number is given to Date as it stands: Date reads a numeric string as text, not as an epoch
  const t =
    (dateArg instanceof Date && dateArg) ||
    (!Number.isNaN(Number(dateArg)) && new Date(dateArg as number | string)) ||
    false;
  return t && !Number.isNaN(Number(t.valueOf()));
}

/** True only for an actual `Date` instance (not a parseable string or number). */
export function isDateObject(value: unknown) {
  if (typeof value !== 'object' || Array.isArray(value)) {
    return false;
  } else {
    const datePrototype = Object.prototype.toString.call(value);
    return datePrototype === '[object Date]';
  }
}

/**
 * The instant a date helper works from. A clock is an input: since 8.0.0 the exported date helpers have no
 * implicit "now", so a missing instant (`undefined`, `null`, `''`) or one the helper cannot read throws a
 * `RangeError` naming the helper. Inside an engine, pass the call's instant (`tools.competitionNow()`).
 */
export function requiredAsOf(helper: string, asOf: unknown, argument = 'asOf'): Date {
  if (asOf !== undefined && asOf !== null && asOf !== '' && typeof asOf !== 'boolean') {
    const date = asOf instanceof Date ? new Date(asOf.getTime()) : new Date(asOf as string | number);
    if (Number.isFinite(date.getTime())) return date;
  }
  throw asOfRequiredError(helper, argument);
}

/** The error every date helper throws for a missing or unreadable instant. */
export function asOfRequiredError(helper: string, argument = 'asOf'): RangeError {
  const which = argument === 'asOf' ? '' : ` (the \`${argument}\` argument)`;
  return new RangeError(`${helper}: asOf is required${which} and must be a readable date`);
}

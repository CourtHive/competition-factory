import { isString } from './objects';

// Each space-, hyphen- or apostrophe-separated segment gets a capital first letter. The rest of a segment
// is lowercased only when it is all one case (SMITH, smith); a mixed-case remainder such as the
// cDonald of McDonald was written deliberately and is kept, so stored names match the person record.
function capitalizeSegment(segment: string): string {
  const rest = segment.slice(1);
  const mixedCase = rest !== rest.toLowerCase() && rest !== rest.toUpperCase();
  return segment.charAt(0).toUpperCase() + (mixedCase ? rest : rest.toLowerCase());
}

export function capitalizeFirst<T>(str: T): T extends string ? string : T;
// eslint-disable-next-line no-redeclare -- overload implementation
export function capitalizeFirst(str: unknown): unknown {
  return !isString(str)
    ? str
    : str
        .split(' ')
        .map((name) =>
          name
            .split(/([-'’])/)
            .map(capitalizeSegment)
            .join(''),
        )
        .join(' ');
}

export function constantToString(str: unknown): string {
  return !isString(str) ? '' : capitalizeFirst(str.replace(/_/g, ' '));
}

/**
 * Collapse every run of whitespace to a single space and trim the ends.
 *
 * Names arrive from forms and spreadsheets carrying whitespace nobody typed on
 * purpose — a trailing space left in a first-name field, a double space pasted
 * out of a roster. HTML collapses the run when it renders, so the artifact is
 * invisible on screen and surfaces only where a string is compared: a search for
 * `'Michael Livson'` misses the stored `'Michael  Livson'`. Trimming alone never
 * reaches an interior run, which is why this collapses rather than trims.
 *
 * Non-strings pass through untouched, matching `capitalizeFirst`.
 */
export function collapseWhitespace<T>(str: T): T extends string ? string : T;
// eslint-disable-next-line no-redeclare -- overload implementation
export function collapseWhitespace(str: unknown): unknown {
  return !isString(str) ? str : str.replace(/\s+/g, ' ').trim();
}

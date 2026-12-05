/**
 * Publishing predicates over a publish detail the caller holds: stateless and positional. A clock is
 * an input: each takes `asOf`, the instant to judge an embargo against. `asOf` is required: a missing or unreadable
 * `asOf` withholds (every embargo in force, nothing visible); it never throws.
 * Their home is `tools.publishing`: the publishing governor placements were removed in 8.0.0.
 */
export { getRoundVisibilityState } from '@Query/publishing/getRoundVisibilityState';
export { isEmbargoed, isVisiblyPublished } from '@Query/publishing/isEmbargoed';

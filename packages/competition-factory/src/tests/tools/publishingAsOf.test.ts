import { setClock, setCompetitionClock } from '@Tools/clock';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as tools from '@Assemblies/tools';

/**
 * The 8.0.0 `asOf` contract for the three publishing checks: no implicit "now". A missing or unreadable `asOf`
 * withholds where an embargo exists (the embargo counts as still in force, whether its date has passed or not) and
 * never throws; a detail without an embargo is unaffected. An explicit `asOf` is used without reading the clock.
 */

const ISO = '2026-11-24T21:00:00.000Z';
const AS_OF = new Date(ISO);
const MISSING = [undefined, null, ''];
const UNREADABLE = [new Date(Number.NaN), 'not-a-date', Number.NaN];

const { publishing } = tools;

function failingClock() {
  const source = vi.fn((): string => {
    throw new Error('the clock was read');
  });
  setClock(source);
  setCompetitionClock({ nowMs: source as any });
  return source;
}

afterEach(() => {
  setCompetitionClock();
  setClock();
});

describe('the three publishing checks withhold where an embargo exists when asOf is missing or unreadable', () => {
  const lifted = { published: true, embargo: '2026-11-01T00:00:00.000Z' };
  const pending = { published: true, embargo: '2026-12-31T00:00:00.000Z' };
  const open = { published: true };
  const unpublished = { published: false };
  const matchUps = [{ roundNumber: 1 }, { roundNumber: 2 }, { roundNumber: 3 }];

  it.each([...MISSING, ...UNREADABLE, 1764018000000])(
    'judges every embargo in force for asOf %s, never throwing',
    (asOf: any) => {
      const source = failingClock();
      // an embargo, lifted or not, counts as still in force
      for (const detail of [lifted, pending]) {
        expect(publishing.isEmbargoed(detail, asOf)).toEqual(true);
        expect(publishing.isVisiblyPublished(detail, asOf)).toEqual(false);
      }
      // no embargo (or an unreadable one): nothing to withhold
      for (const detail of [open, { published: true, embargo: 'not-a-date' }]) {
        expect(publishing.isEmbargoed(detail, asOf)).toEqual(false);
        expect(publishing.isVisiblyPublished(detail, asOf)).toEqual(true);
      }
      expect(publishing.isEmbargoed(undefined, asOf)).toEqual(false);
      expect(publishing.isVisiblyPublished(undefined, asOf)).toEqual(false);
      expect(publishing.isVisiblyPublished(unpublished, asOf)).toEqual(false);

      // only rounds with an embargo are marked; roundLimit is applied as usual
      expect(
        publishing.getRoundVisibilityState(
          { roundLimit: 2, scheduledRounds: { 1: lifted, 2: pending } },
          matchUps,
          asOf,
        ),
      ).toEqual({ 1: { embargoed: true }, 2: { embargoed: true }, 3: { hidden: true } });
      expect(publishing.getRoundVisibilityState(open, matchUps, asOf)).toBeUndefined();
      expect(publishing.getRoundVisibilityState(undefined, matchUps, asOf)).toBeUndefined();
      expect(publishing.getRoundVisibilityState(open, [], asOf)).toBeUndefined();
      expect(source).not.toHaveBeenCalled();
    },
  );

  it('answers from an explicit asOf without reading the clock', () => {
    const source = failingClock();
    for (const asOf of [AS_OF, ISO]) {
      expect(publishing.isEmbargoed(lifted, asOf)).toEqual(false);
      expect(publishing.isEmbargoed(pending, asOf)).toEqual(true);
      expect(publishing.isEmbargoed(open, asOf)).toEqual(false);
      expect(publishing.isEmbargoed(undefined, asOf)).toEqual(false);
      expect(publishing.isVisiblyPublished(lifted, asOf)).toEqual(true);
      expect(publishing.isVisiblyPublished(pending, asOf)).toEqual(false);
      expect(publishing.isVisiblyPublished(open, asOf)).toEqual(true);
      expect(
        publishing.getRoundVisibilityState({ roundLimit: 2, scheduledRounds: { 1: pending } }, matchUps, asOf),
      ).toEqual({ 1: { embargoed: true }, 3: { hidden: true } });
      expect(publishing.getRoundVisibilityState(open, matchUps, asOf)).toBeUndefined();
    }
    expect(source).not.toHaveBeenCalled();
  });
});

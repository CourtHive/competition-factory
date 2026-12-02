import { canonicalHash } from '@Tests/testHarness/corpus/hash';
import { expect, it } from 'vitest';

/**
 * A corpus hash does not move with the factory's version. The checkpoint merging `dev` (7.1.0) into
 * `master` (7.4.0) failed `verify:corpus-manifest` on twelve scenarios for that alone, and every
 * release-please PR would have. The stamp's `version` is left out; anything else still moves the hash.
 */
const firstClass = (version: string, extra = {}) => ({
  tournamentId: 't',
  factory: { version, timeStamp: 1 },
  ...extra,
});
const legacy = (version: string) => ({
  tournamentId: 't',
  extensions: [
    { name: 'factory', value: { version, timeStamp: 1 } },
    { name: 'other', value: { version } },
  ],
});

it('ignores the factory stamp version, first-class or as an extension', () => {
  expect(canonicalHash(firstClass('7.1.0'))).toEqual(canonicalHash(firstClass('7.4.0')));
  expect(canonicalHash(legacy('7.1.0'))).not.toEqual(canonicalHash(legacy('7.4.0'))); // `other` still counts
  const legacyFactoryOnly = (version: string) => ({
    tournamentId: 't',
    extensions: [{ name: 'factory', value: { version, timeStamp: 1 } }],
  });
  expect(canonicalHash(legacyFactoryOnly('7.1.0'))).toEqual(canonicalHash(legacyFactoryOnly('7.4.0')));
});

it('still moves with everything else, the stamp timeStamp included', () => {
  expect(canonicalHash(firstClass('7.1.0'))).not.toEqual(canonicalHash(firstClass('7.1.0', { tournamentName: 'x' })));
  expect(canonicalHash({ ...firstClass('7.1.0'), factory: { version: '7.1.0', timeStamp: 2 } })).not.toEqual(
    canonicalHash(firstClass('7.1.0')),
  );
  // a version anywhere else in the record is data, not the stamp
  expect(canonicalHash({ tournamentId: 't', notes: { version: '1' } })).not.toEqual(
    canonicalHash({ tournamentId: 't', notes: { version: '2' } }),
  );
});

it('ignores the creating version too, first-class or as an extension', () => {
  const created = (createdVersion: string) => ({
    tournamentId: 't',
    factory: { createdVersion, version: createdVersion, timeStamp: 1 },
  });
  expect(canonicalHash(created('7.6.0'))).toEqual(canonicalHash(created('7.7.0')));
  const legacyCreated = (createdVersion: string) => ({
    tournamentId: 't',
    extensions: [{ name: 'factory', value: { createdVersion, timeStamp: 1 } }],
  });
  expect(canonicalHash(legacyCreated('7.6.0'))).toEqual(canonicalHash(legacyCreated('7.7.0')));
  // CONTROL: the timeStamp beside it still counts
  expect(canonicalHash({ tournamentId: 't', factory: { createdVersion: '7.6.0', timeStamp: 2 } })).not.toEqual(
    canonicalHash(created('7.6.0')),
  );
});

it("ignores the version of a draw's stamp, written under the default stampScope ('modified'), and nothing else there", () => {
  const drawStamped = (version: string, timeStamp = 1, drawName = 'D') => ({
    tournamentId: 't',
    events: [{ eventId: 'e', drawDefinitions: [{ drawId: 'd', drawName, factory: { version, timeStamp } }] }],
  });
  expect(canonicalHash(drawStamped('7.51.0'))).toEqual(canonicalHash(drawStamped('8.0.0')));
  // CONTROL: the draw stamp's timeStamp, and the draw itself, still count
  expect(canonicalHash(drawStamped('8.0.0', 2))).not.toEqual(canonicalHash(drawStamped('8.0.0')));
  expect(canonicalHash(drawStamped('8.0.0', 1, 'E'))).not.toEqual(canonicalHash(drawStamped('8.0.0')));
});

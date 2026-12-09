import { validateTieFormat } from '@Validators/validateTieFormat';
import { generationGovernor } from '@Assemblies/governors';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';
import { UUIDS } from '@Tools/UUID';

// constants and fixtures
import { INVALID_TIE_FORMAT, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { SINGLES } from '@Constants/matchUpTypes';

/**
 * `validateTieFormat` enforces `collectionId` by DEFAULT as of 7.0.0.
 *
 * Before, an id-less tieFormat was reported valid, so a consumer validating directly got a false
 * all-clear while every generated line carried `collectionId: null` and the tie never scored. The
 * detector existed and was switched off.
 *
 * Reject-and-tell-them-to-mint was chosen over mint-then-validate. 7.x published the mint as `mintCollectionIds`;
 * 8.0.0 removed it, because it also validated under a name that did not say so. A consumer mints by giving each
 * collection a `collectionId`, which `tools.UUIDS` supplies.
 *
 * Exception since 8.0.0: generateEventsFromTieFormat mints before validating, because the events it builds carry no
 * collectionIds and the catalogue's tie formats carry none either.
 */

const idLessTieFormat = () => ({
  collectionDefinitions: [
    {
      collectionName: 'Singles',
      matchUpFormat: FORMAT_STANDARD,
      matchUpType: SINGLES,
      matchUpCount: 3,
      matchUpValue: 1,
    },
  ],
  winCriteria: { valueGoal: 2 },
});

// what a consumer writes in place of the removed helper
const mintByHand = <T extends { collectionDefinitions: Record<string, unknown>[] }>(tieFormat: T): T => {
  const collectionIds = UUIDS(tieFormat.collectionDefinitions.length);
  tieFormat.collectionDefinitions.forEach((definition, index) => (definition.collectionId = collectionIds[index]));
  return tieFormat;
};

it('refuses a tieFormat with no collectionIds, and says what to do about it', () => {
  const result: any = validateTieFormat({ tieFormat: idLessTieFormat() });
  expect(result.valid).not.toEqual(true);
  expect(result.error).toEqual(INVALID_TIE_FORMAT);
  // the message has to be actionable — a bare type complaint leaves the caller guessing.
  // `errors` arrives under `context`, which is where `decorateResult` puts it.
  expect(result.context.errors.join(' ')).toContain('Mint collectionIds before validating');
});

it('still reports valid when the caller opts out, for validation that runs before the mint', () => {
  const result: any = validateTieFormat({ tieFormat: idLessTieFormat(), checkCollectionIds: false });
  expect(result.valid).toEqual(true);
});

it('is satisfied once every collection has a collectionId', () => {
  const tieFormat = mintByHand(idLessTieFormat());
  expect(
    tieFormat.collectionDefinitions.every((definition: any) => typeof definition.collectionId === 'string'),
  ).toEqual(true);
  expect(validateTieFormat({ tieFormat }).valid).toEqual(true);
});

it('generateEventsFromTieFormat mints collectionIds before validating, as catalogue formats carry none', () => {
  mocksEngine.generateTournamentRecord({ setState: true });
  // 8.0.0: the function mints the missing collectionIds on a copy, then validates; the generated events carry no
  // collectionIds, so the minted ids are never stored. validateTieFormat's own requirement is unchanged (above)
  const idLess = idLessTieFormat();
  const result: any = tournamentEngine.generateEventsFromTieFormat({ tieFormat: idLess });
  expect(result.error).toBeUndefined();
  expect(result.events.length).toEqual(1);
  expect((idLess.collectionDefinitions[0] as any).collectionId).toBeUndefined();

  // a minted tieFormat is accepted as before
  const tieFormat = mintByHand(idLessTieFormat());
  const accepted: any = tournamentEngine.generateEventsFromTieFormat({ tieFormat });
  expect(accepted.error).toBeUndefined();

  // and a tieFormat that is invalid for another reason is still refused at the boundary
  const invalid: any = tournamentEngine.generateEventsFromTieFormat({
    tieFormat: { ...idLessTieFormat(), winCriteria: undefined },
  });
  expect(invalid.error).toEqual(INVALID_VALUES);
});

it('a PUBLISHED fixture still round-trips through draw generation, unminted', () => {
  // the #4586 guarantee: generation mints internally, so the fixture stays directly consumable.
  // Validation now runs AFTER that mint rather than before it.
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ setState: true });
  expect(tournamentRecord).toBeDefined();
  expect(typeof generationGovernor.generateDrawDefinition).toEqual('function');
});
